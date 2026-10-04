import { assertAzureCapability } from "./capabilities.js";
import { z } from "zod";
import type {
  AzureConnection,
  Connection,
  Run,
  TerraformConfig,
  User,
} from "./contracts.js";
import type { Mission, WebAppRequest } from "./mission-contracts.js";
import { Store, id, now } from "./store.js";
import { Service } from "./service.js";
import { AppError, digest } from "./security.js";
import { reviewConfig } from "./review.js";

export const webAppSchema = z
  .object({
    connectionId: z.string().uuid(),
    name: z.string().regex(/^[a-z][a-z0-9-]{2,35}[a-z0-9]$/),
    environment: z.enum(["dev", "test"]),
    location: z.string().regex(/^[a-z][a-z0-9]{1,39}$/),
    runtime: z.enum(["node22", "python312"]),
    owner: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[a-zA-Z0-9@_.+ -]+$/),
    database: z.enum(["none", "existing-postgres"]),
    databaseHost: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]{1,220}[a-z0-9]$/)
      .optional(),
    databaseName: z
      .string()
      .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,62}$/)
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.database === "existing-postgres" &&
      (!value.databaseHost || !value.databaseName)
    )
      ctx.addIssue({
        code: "custom",
        message: "Provide the existing database host and name.",
        path: ["databaseHost"],
      });
    if (value.database === "none" && (value.databaseHost || value.databaseName))
      ctx.addIssue({
        code: "custom",
        message: "Database fields require the existing PostgreSQL option.",
        path: ["database"],
      });
  });

export function webAppConfig(
  request: WebAppRequest,
  scope: string,
): TerraformConfig {
  const name = `${request.name}-${request.environment}`;
  const label = name.replace(/-/g, "_");
  const tags = {
    managed_by: "cloudstead",
    environment: request.environment,
    owner: request.owner,
  };
  const common = {
    location: request.location,
    resource_group_name: scope,
    tags,
  };
  return {
    resource: {
      azurerm_service_plan: {
        [`plan_${label}`]: {
          ...common,
          name: `asp-${name}`,
          os_type: "Linux",
          sku_name: "B1",
          worker_count: 1,
        },
      },
      azurerm_linux_web_app: {
        [`web_${label}`]: {
          ...common,
          name,
          service_plan_id: `\${azurerm_service_plan.plan_${label}.id}`,
          https_only: true,
          public_network_access_enabled: true,
          ftp_publish_basic_authentication_enabled: false,
          webdeploy_publish_basic_authentication_enabled: false,
          identity: { type: "SystemAssigned" },
          site_config: {
            always_on: true,
            ftps_state: "Disabled",
            minimum_tls_version: "1.2",
            scm_minimum_tls_version: "1.2",
            application_stack:
              request.runtime === "node22"
                ? { node_version: "22-lts" }
                : { python_version: "3.12" },
          },
          ...(request.database === "existing-postgres"
            ? {
                app_settings: {
                  DATABASE_HOST: request.databaseHost!,
                  DATABASE_NAME: request.databaseName!,
                  DATABASE_AUTH: "managed_identity",
                },
              }
            : {}),
        },
      },
    },
  };
}

export class Missions {
  constructor(
    private store: Store,
    private service: Service,
  ) {}
  private baseline(connectionId: string) {
    return (
      this.store.get<TerraformConfig>("configs", connectionId) || {
        resource: {},
      }
    );
  }
  list(connectionId?: string) {
    return this.store
      .all<Mission>("missions")
      .filter((item) => !connectionId || item.connectionId === connectionId)
      .slice(0, 100)
      .map((item) => this.get(item.id));
  }
  get(missionId: string): Mission {
    const mission = this.store.require<Mission>("missions", missionId);
    const run = mission.runId
      ? this.store.get<Run>("runs", mission.runId)
      : this.store.all<Run>("runs").find((run) => run.missionId === mission.id);
    if (!run) return mission;
    return {
      ...mission,
      runId: run.id,
      status: "planned",
      steps: mission.steps.map((step) =>
        step.agent !== "Terraform operator"
          ? step
          : {
              ...step,
              status:
                run.status === "succeeded"
                  ? "done"
                  : ["failed", "blocked", "uncertain", "rejected"].includes(
                        run.status,
                      )
                    ? "blocked"
                    : "waiting",
              detail: run.summary,
            },
      ),
    };
  }
  createWebApp(input: unknown, actor: User) {
    const { connectionId, ...request } = webAppSchema.parse(input);
    const connection = this.store.require<Connection>(
      "connections",
      connectionId,
    );
    assertAzureCapability(connection);
    const config = structuredClone(this.baseline(connectionId));
    const proposed = webAppConfig(request, connection.resourceGroup);
    for (const [type, instances] of Object.entries(proposed.resource)) {
      config.resource[type] ||= {};
      for (const [label, properties] of Object.entries(instances)) {
        if (Object.hasOwn(config.resource[type], label))
          throw new AppError(
            409,
            "This environment is already managed. Review its Terraform configuration instead of creating it again.",
          );
        config.resource[type][label] = properties;
      }
    }
    return this.save(
      connection,
      "webapp",
      `Web app: ${request.name}-${request.environment}`,
      config,
      request,
      actor,
    );
  }
  createReview(input: unknown, actor: User) {
    const value = z
      .object({
        connectionId: z.string().uuid(),
        title: z.string().trim().min(3).max(120),
        config: z.unknown(),
      })
      .strict()
      .parse(input);
    const connection = this.store.require<Connection>(
      "connections",
      value.connectionId,
    );
    assertAzureCapability(connection);
    return this.save(
      connection,
      "terraform-review",
      value.title,
      value.config,
      null,
      actor,
    );
  }
  private save(
    connection: AzureConnection,
    kind: Mission["kind"],
    title: string,
    input: unknown,
    request: WebAppRequest | null,
    actor: User,
  ) {
    const { config, review } = reviewConfig(input, connection.resourceGroup);
    const timestamp = now();
    const mission: Mission = {
      id: id(),
      connectionId: connection.id,
      kind,
      title,
      status: review.verdict,
      createdAt: timestamp,
      updatedAt: timestamp,
      requestedBy: actor.email,
      mode: connection.mode,
      request,
      config,
      review,
      baselineHash: digest(JSON.stringify(this.baseline(connection.id))),
      runId: null,
      steps: [
        {
          agent: "Architect",
          title:
            kind === "webapp"
              ? "Environment designed"
              : "Configuration received",
          detail:
            kind === "webapp"
              ? "A scoped Linux App Service, B1 plan and managed identity were prepared from your choices. Previously managed resources are retained."
              : "The supplied configuration was handed to the reviewer without running Terraform or any cloud command.",
          status: "done",
        },
        {
          agent: "Reviewer",
          title:
            review.verdict === "ready"
              ? "Policy review complete"
              : "Policy review blocked",
          detail: `${review.checks.filter((check) => check.status === "warning").length} advisory checks. ${review.verdict === "ready" ? "Review these before requesting a saved plan." : "Correct the blocked configuration before proceeding."}`,
          status: review.verdict === "ready" ? "done" : "blocked",
        },
        {
          agent: "Terraform operator",
          title: "Saved plan and owner approval",
          detail:
            "No resources have been created. Request a plan, then an owner reviews the exact changes before apply.",
          status: "waiting",
        },
      ],
      handoff:
        kind === "webapp"
          ? [
              "Confirm Azure pricing, B1 suitability and global app-name availability.",
              "Ensure the selected resource group exists and Microsoft.Web is registered; scoped deployment rights are required only when executing changes.",
              "Deploy application code using your existing DevOps pipeline; this mission creates hosting, not application code.",
              "Configure application authentication, DNS, backups and monitoring before customer traffic.",
              ...(request?.database === "existing-postgres"
                ? [
                    "Authorize the app's managed identity in the existing PostgreSQL server, configure network access and token-based authentication in application code. Connectivity is not yet verified.",
                  ]
                : []),
            ]
          : [
              "This is a static review of the supported Terraform JSON subset, not a full Terraform/HCL scanner.",
              "Retain previously managed resources; the saved plan will reject deletion and replacement.",
              "Commit the exported policy tools to a protected base branch before enabling PR checks.",
            ],
    };
    this.store.transaction(() => {
      this.store.put("missions", mission.id, mission);
      this.store.audit(
        "Architect",
        "mission.designed",
        mission.id,
        `${kind}; requested by ${actor.email}`,
      );
      this.store.audit(
        "Reviewer",
        "mission.reviewed",
        mission.id,
        `${review.verdict}; policy ${review.policyVersion}`,
      );
    });
    return mission;
  }
  plan(missionId: string, actor: User) {
    const mission = this.get(missionId);
    assertAzureCapability(
      this.store.require<Connection>("connections", mission.connectionId),
    );
    if (mission.runId) return this.store.require<Run>("runs", mission.runId);
    if (mission.status === "blocked" || !mission.config)
      throw new AppError(409, "Resolve the review blockers before planning.");
    if (
      mission.baselineHash !==
      digest(JSON.stringify(this.baseline(mission.connectionId)))
    )
      throw new AppError(
        409,
        "Managed infrastructure changed since this review. Create a new mission against the current configuration.",
      );
    const run = this.service.newRun(
      mission.connectionId,
      mission.title,
      mission.config,
      actor,
      "Architect",
      mission.id,
    );
    this.store.put("missions", mission.id, {
      ...mission,
      status: "planned",
      runId: run.id,
      updatedAt: now(),
    });
    this.store.audit(actor.email, "mission.plan_requested", mission.id, run.id);
    return run;
  }
}
