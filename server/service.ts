import { join } from "node:path";
import { z } from "zod";
import type { AzureAPI } from "./azure.js";
import { assertResourceScope } from "./azure.js";
import type { Settings } from "./config.js";
import type {
  AzureConnection,
  ComputeAPI,
  ComputeConnection,
  ComputeCredentials,
  ComputeSnapshot,
  Change,
  CloudResource,
  Connection,
  Incident,
  Monitor,
  Run,
  TerraformConfig,
  User,
} from "./contracts.js";
import { Store, id, now } from "./store.js";
import { AppError, digest } from "./security.js";
import { blueprint, validateConfig } from "./policy.js";
import * as terraform from "./terraform.js";
import { interpret } from "./agents.js";
import { isAzureConnection, scopeLabel } from "./providers.js";
import { assertAzureCapability } from "./capabilities.js";
import { ComputeCloud, sandboxSnapshot } from "./compute.js";
import {
  awsConnectionSchema,
  gcpConnectionSchema,
  awsCredentialsSchema,
  gcpCredentialsSchema,
} from "./cloud-input.js";
export const connectionSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    tenantId: z.string().uuid(),
    subscriptionId: z.string().uuid(),
    clientId: z.string().uuid(),
    clientSecret: z.string().min(8).max(2048),
    resourceGroup: z
      .string()
      .regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.()-]{0,88}[a-zA-Z0-9_-]$/),
  })
  .strict();
export const monitorSchema = z
  .object({
    connectionId: z.string().uuid(),
    name: z.string().trim().min(2).max(100),
    resourceId: z.string().max(1000),
    threshold: z.number().int().min(1).max(1_000_000),
    consecutive: z.number().int().min(2).max(10),
  })
  .strict();
export class Service {
  private queue: Array<() => Promise<void>> = [];
  private processing: Promise<void> | null = null;
  private checking = new Set<string>();
  private monitorGenerations = new Map<string, number>();
  private stopping = false;
  private cloudReads = new Set<string>();
  constructor(
    public store: Store,
    public settings: Settings,
    private azure: AzureAPI,
    private compute: ComputeAPI = new ComputeCloud(),
  ) {}
  private enqueue(fn: () => Promise<void>) {
    if (this.stopping) throw new AppError(503, "The worker is shutting down.");
    this.queue.push(fn);
    if (!this.processing) this.processing = this.drain();
  }
  private async drain() {
    // ponytail: one worker per installation; introduce a durable external queue when parallel throughput is required.
    try {
      while (this.queue.length) {
        const fn = this.queue.shift()!;
        try {
          await fn();
        } catch {
          this.store.audit(
            "system",
            "worker.error",
            "worker",
            "Unexpected job error; inspect persisted runs.",
          );
        }
      }
    } finally {
      this.processing = null;
    }
  }
  async stop() {
    this.stopping = true;
    await this.processing;
  }
  private connection(id: string) {
    return this.store.require<Connection>("connections", id);
  }
  async connect(input: unknown, actor: User) {
    if (this.settings.demo)
      throw new AppError(
        403,
        "This demonstration cannot store Azure credentials. Use a private installation to connect Azure.",
      );
    const data = connectionSchema.parse(input);
    if (
      this.store
        .all<Connection>("connections")
        .some(
          (c) =>
            c.mode === "azure" &&
            c.subscriptionId.toLowerCase() ===
              data.subscriptionId.toLowerCase() &&
            c.resourceGroup.toLowerCase() === data.resourceGroup.toLowerCase(),
        )
    )
      throw new AppError(
        409,
        "This subscription and resource group are already connected. Use the existing connection.",
      );
    const resources = await this.azure.inventory(data);
    const connection: AzureConnection = {
      id: id(),
      name: data.name,
      mode: "azure",
      tenantId: data.tenantId,
      subscriptionId: data.subscriptionId,
      clientId: data.clientId,
      resourceGroup: data.resourceGroup,
      createdAt: now(),
      lastSync: now(),
      error: null,
    };
    this.store.transaction(() => {
      if (
        this.store
          .all<Connection>("connections")
          .some(
            (c) =>
              c.mode === "azure" &&
              c.subscriptionId.toLowerCase() ===
                data.subscriptionId.toLowerCase() &&
              c.resourceGroup.toLowerCase() ===
                data.resourceGroup.toLowerCase(),
          )
      )
        throw new AppError(
          409,
          "This subscription and resource group are already connected.",
        );
      this.store.credentials(connection.id, data);
      this.store.put("connections", connection.id, connection);
      this.store.put("inventory", connection.id, resources);
      this.store.audit(
        actor.email,
        "connection.created",
        connection.id,
        "Azure scope validated.",
      );
    });
    return connection;
  }
  private assertCloudAvailable(connectionId: string) {
    if (this.cloudReads.has(connectionId))
      throw new AppError(
        409,
        "A connection read or credential replacement is already running. Try again when it finishes.",
      );
    if (
      this.store.db
        .prepare("SELECT run_id FROM locks WHERE connection_id=?")
        .get(connectionId)
    )
      throw new AppError(
        409,
        "Finish or reconcile the active run before refreshing this connection.",
      );
  }
  private duplicateCloud(connection: ComputeConnection) {
    return this.store
      .all<Connection>("connections")
      .some(
        (c) =>
          !isAzureConnection(c) &&
          !c.simulated &&
          c.mode === connection.mode &&
          (c.mode === "aws" && connection.mode === "aws"
            ? c.accountId === connection.accountId &&
              c.region === connection.region
            : c.mode === "gcp" &&
              connection.mode === "gcp" &&
              c.projectId === connection.projectId),
      );
  }
  async connectCloud(provider: "aws" | "gcp", input: unknown, actor: User) {
    if (this.settings.demo)
      throw new AppError(
        403,
        "This demonstration cannot store cloud credentials. Use a private installation.",
      );
    const base = {
      id: id(),
      simulated: false,
      createdAt: now(),
      lastSync: null,
      error: null,
    };
    let connection: ComputeConnection;
    let credentials: ComputeCredentials;
    if (provider === "aws") {
      const data = awsConnectionSchema.parse(input);
      connection = {
        ...base,
        mode: "aws",
        name: data.name,
        accountId: data.accountId,
        region: data.region,
      };
      credentials = {
        provider: "aws",
        accessKeyId: data.accessKeyId,
        secretAccessKey: data.secretAccessKey,
        ...(data.sessionToken ? { sessionToken: data.sessionToken } : {}),
      };
    } else {
      const data = gcpConnectionSchema.parse(input);
      connection = {
        ...base,
        mode: "gcp",
        name: data.name,
        projectId: data.projectId,
      };
      credentials = {
        provider: "gcp",
        clientEmail: data.clientEmail,
        privateKey: data.privateKey,
      };
    }
    if (this.duplicateCloud(connection))
      throw new AppError(409, "This cloud scope is already connected.");
    const snapshot = await this.compute.scan(connection, credentials);
    return this.store.transaction(() => {
      if (this.duplicateCloud(connection))
        throw new AppError(409, "This cloud scope is already connected.");
      this.store.computeCredentials(connection.id, credentials);
      return this.saveCloudSnapshot(
        connection,
        snapshot,
        actor.email,
        "connection.created",
      );
    });
  }
  private saveCloudSnapshot(
    connection: ComputeConnection,
    snapshot: ComputeSnapshot,
    actor: string,
    action: string,
  ) {
    const next = {
      ...connection,
      lastSync: snapshot.checkedAt,
      error:
        snapshot.coverage.status === "partial"
          ? "Inventory coverage is partial. Review the audit coverage details."
          : null,
    };
    this.store.put("cloudSnapshots", connection.id, snapshot);
    this.store.put("inventory", connection.id, snapshot.resources);
    this.store.put("connections", connection.id, next);
    this.store.audit(
      actor,
      action,
      connection.id,
      `${snapshot.resources.length} compute resources observed; ${snapshot.coverage.status} coverage${connection.simulated ? " (simulated)" : ""}.`,
    );
    return next;
  }
  cloudSandbox(actor: User, provider: "aws" | "gcp", name?: string) {
    const base = {
      id: id(),
      name: name || `${provider.toUpperCase()} sandbox`,
      simulated: true,
      createdAt: now(),
      lastSync: null,
      error: null,
    };
    const connection: ComputeConnection =
      provider === "aws"
        ? {
            ...base,
            mode: "aws",
            accountId: "123456789012",
            region: "us-east-1",
          }
        : { ...base, mode: "gcp", projectId: "cloudstead-sandbox" };
    return this.store.transaction(() =>
      this.saveCloudSnapshot(
        connection,
        sandboxSnapshot(connection),
        actor.email,
        "sandbox.created",
      ),
    );
  }
  async rotateCloudCredentials(
    connectionId: string,
    input: unknown,
    actor: User,
  ) {
    const connection = this.connection(connectionId);
    if (
      this.settings.demo ||
      isAzureConnection(connection) ||
      connection.simulated
    )
      throw new AppError(
        400,
        "Only live AWS and Google Cloud connections use these credentials.",
      );
    this.assertCloudAvailable(connectionId);
    const credentials: ComputeCredentials =
      connection.mode === "aws"
        ? { provider: "aws", ...awsCredentialsSchema.parse(input) }
        : { provider: "gcp", ...gcpCredentialsSchema.parse(input) };
    this.cloudReads.add(connectionId);
    try {
      const snapshot = await this.compute.scan(connection, credentials);
      return this.store.transaction(() => {
        this.store.computeCredentials(connectionId, credentials);
        return this.saveCloudSnapshot(
          connection,
          snapshot,
          actor.email,
          "connection.credentials_rotated",
        );
      });
    } finally {
      this.cloudReads.delete(connectionId);
    }
  }
  private async syncCloud(connection: ComputeConnection, actor: string) {
    this.assertCloudAvailable(connection.id);
    this.cloudReads.add(connection.id);
    try {
      const snapshot = connection.simulated
        ? sandboxSnapshot(connection)
        : await this.compute.scan(
            connection,
            this.store.computeCredentials(connection.id),
          );
      this.store.transaction(() =>
        this.saveCloudSnapshot(connection, snapshot, actor, "inventory.synced"),
      );
      return snapshot.resources;
    } catch (error) {
      this.store.put("connections", connection.id, {
        ...connection,
        error:
          error instanceof AppError
            ? error.message
            : "Cloud inventory refresh failed. Check read access and connectivity, then retry.",
      });
      throw error;
    } finally {
      this.cloudReads.delete(connection.id);
    }
  }
  async rotateCredentials(
    connectionId: string,
    clientSecret: string,
    actor: User,
  ) {
    const connection = this.connection(connectionId);
    if (this.settings.demo || connection.mode !== "azure")
      throw new AppError(400, "Only live Azure connections use credentials.");
    const credentials = {
      ...this.store.credentials(connectionId),
      clientSecret,
    };
    const resources = await this.azure.inventory(credentials);
    return this.store.transaction(() => {
      if (
        this.store.db
          .prepare("SELECT run_id FROM locks WHERE connection_id=?")
          .get(connectionId)
      )
        throw new AppError(
          409,
          "Finish or reconcile the active run before rotating credentials.",
        );
      this.store.credentials(connectionId, credentials);
      const next = { ...connection, lastSync: now(), error: null };
      this.store.put("connections", connectionId, next);
      this.store.put("inventory", connectionId, resources);
      this.store.audit(
        actor.email,
        "connection.credentials_rotated",
        connectionId,
        "New application credential verified with a scoped inventory read.",
      );
      return next;
    });
  }
  sandbox(actor: User, name = "Northstar sandbox") {
    const connection: AzureConnection = {
      id: id(),
      name,
      mode: "sandbox",
      tenantId: "00000000-0000-4000-8000-000000000001",
      subscriptionId: "00000000-0000-4000-8000-000000000002",
      clientId: "00000000-0000-4000-8000-000000000003",
      resourceGroup: "rg-northstar-sandbox",
      createdAt: now(),
      lastSync: now(),
      error: null,
    };
    const scope = `/subscriptions/${connection.subscriptionId}/resourceGroups/${connection.resourceGroup}`;
    const resources: CloudResource[] = [
      ["api-northstar", "Microsoft.Web/sites"],
      ["web-northstar", "Microsoft.Web/sites"],
      ["asp-northstar", "Microsoft.Web/serverfarms"],
      ["stnorthstarassets", "Microsoft.Storage/storageAccounts"],
      ["vnet-northstar", "Microsoft.Network/virtualNetworks"],
      ["kv-northstar", "Microsoft.KeyVault/vaults"],
    ].map(([name, type]) => ({
      id: `${scope}/providers/${type}/${name}`,
      name,
      type,
      location: "westeurope",
      resourceGroup: connection.resourceGroup,
      tags: { environment: "sandbox", "cloudstead:sample": "true" },
    }));
    this.store.transaction(() => {
      this.store.put("connections", connection.id, connection);
      this.store.put("inventory", connection.id, resources);
      this.store.audit(
        actor.email,
        "sandbox.created",
        connection.id,
        "Sample infrastructure only. No cloud changes.",
      );
    });
    for (const resource of resources.filter(
      (r) => r.type === "Microsoft.Web/sites",
    ))
      this.addMonitor(
        {
          connectionId: connection.id,
          name: `${resource.name} HTTP errors`,
          resourceId: resource.id,
          threshold: 10,
          consecutive: 2,
        },
        actor,
      );
    return connection;
  }
  async sync(connectionId: string, actor: string) {
    const c = this.connection(connectionId);
    if (!isAzureConnection(c)) return this.syncCloud(c, actor);
    try {
      const resources =
        c.mode === "sandbox"
          ? this.store.get<CloudResource[]>("inventory", c.id) || []
          : await this.azure.inventory(this.store.credentials(c.id));
      this.store.put("inventory", c.id, resources);
      this.store.put("connections", c.id, {
        ...c,
        lastSync: now(),
        error: null,
      });
      this.store.audit(
        actor,
        "inventory.synced",
        c.id,
        `${resources.length} resources discovered${c.mode === "sandbox" ? " (sample)" : ""}.`,
      );
      return resources;
    } catch (e) {
      this.store.put("connections", c.id, { ...c, error: safeError(e) });
      throw e;
    }
  }
  newRun(
    connectionId: string,
    title: string,
    input: unknown,
    actor: User,
    agent = "Terraform operator",
    missionId?: string,
  ) {
    const c = this.connection(connectionId);
    assertAzureCapability(c);
    const config = validateConfig(input, { resourceGroup: c.resourceGroup });
    const run: Run = {
      id: id(),
      connectionId,
      title,
      ...(missionId ? { missionId } : {}),
      kind: "terraform",
      agent,
      status: "queued",
      config,
      changes: [],
      summary: "Queued for validation and planning.",
      planHash: null,
      createdAt: now(),
      updatedAt: now(),
      expiresAt: null,
      requestedBy: actor.email,
      approvedBy: null,
      resourceId: null,
      incidentId: null,
      error: null,
    };
    this.store.transaction(() => {
      this.store.lock(c.id, run.id);
      this.store.put("runs", run.id, run);
      this.store.audit(actor.email, "run.requested", run.id, title);
    });
    this.enqueue(() => this.planRun(run.id));
    return run;
  }
  private async planRun(runId: string) {
    let run = this.store.require<Run>("runs", runId);
    const c = this.connection(run.connectionId);
    run = this.store.updateRun(run, {
      status: "planning",
      summary: "Validating configuration and creating a saved plan.",
    });
    try {
      assertAzureCapability(c);
      let result: { changes: Change[]; planHash: string; summary: string };
      if (c.mode === "sandbox") {
        const previous = this.store.get<TerraformConfig>("configs", c.id) || {
          resource: {},
        };
        const changes: Change[] = [];
        for (const [type, items] of Object.entries(run.config!.resource))
          for (const [name, value] of Object.entries(items)) {
            const before = previous.resource[type]?.[name];
            if (JSON.stringify(before) !== JSON.stringify(value))
              changes.push({
                address: `${type}.${name}`,
                actions: [before ? "update" : "create"],
                before: before || null,
                after: value,
              });
          }
        for (const [type, items] of Object.entries(previous.resource))
          for (const name of Object.keys(items))
            if (!run.config!.resource[type]?.[name])
              throw new AppError(
                400,
                "Destroy changes are blocked. Retain all managed resources in your configuration.",
              );
        result = {
          changes,
          planHash: digest(
            JSON.stringify({ id: run.id, config: run.config, previous }),
          ),
          summary: `Sandbox plan: ${changes.length} resource change(s). No Azure calls will be made.`,
        };
      } else
        result = await terraform.plan({
          directory: join(this.settings.dataDir, "workspaces", c.id),
          runId: run.id,
          config: run.config!,
          credentials: this.store.credentials(c.id),
        });
      this.store.transaction(() => {
        this.store.updateRun(run, {
          ...result,
          status: result.changes.length ? "awaiting_approval" : "succeeded",
          expiresAt: result.changes.length
            ? new Date(Date.now() + 60 * 60_000).toISOString()
            : null,
        });
        if (!result.changes.length) {
          this.store.put("configs", c.id, run.config!);
          this.store.unlock(run.id);
        }
        this.store.audit(
          "Terraform operator",
          "run.planned",
          run.id,
          result.summary,
        );
      });
    } catch (e) {
      this.store.transaction(() => {
        this.store.updateRun(run, {
          status: "failed",
          error: safeError(e),
          summary: "Planning failed. No apply was attempted.",
        });
        this.store.unlock(run.id);
        this.store.audit(
          "Terraform operator",
          "run.failed",
          run.id,
          "Planning failed; no apply attempted.",
        );
      });
    }
  }
  async agent(
    input: {
      connectionId: string;
      prompt: string;
      blueprint?: "resource-group" | "storage" | "network";
      name?: string;
      location?: string;
    },
    actor: User,
  ) {
    const c = this.connection(input.connectionId);
    if (
      !input.blueprint &&
      /^(review|inspect|list|sync)(\s+(my|azure|the))?\s+resources[.!]?$/i.test(
        input.prompt.trim(),
      )
    ) {
      const resources = await this.sync(c.id, actor.email);
      return {
        run: null,
        message: `Found ${resources.length} ${c.mode === "sandbox" ? "sample " : ""}resources in ${scopeLabel(c)}.`,
      };
    }
    assertAzureCapability(c);
    const started = Date.now();
    const intent = input.blueprint
      ? {
          blueprint: input.blueprint,
          name: input.name || "",
          location: input.location || "",
        }
      : await interpret(input.prompt, this.settings);
    this.store.audit(
      actor.email,
      "agent.intent_interpreted",
      c.id,
      JSON.stringify({
        schema: "intent-v1",
        source: input.blueprint
          ? "guided"
          : this.settings.model
            ? "model"
            : "rules",
        model: input.blueprint ? undefined : this.settings.model || undefined,
        latencyMs: Date.now() - started,
        usage: "usage" in intent ? intent.usage : undefined,
      }),
    );
    const proposed = blueprint(
      intent.blueprint,
      intent.name,
      intent.location,
      c.resourceGroup,
    );
    const existing = this.store.get<TerraformConfig>("configs", c.id) || {
      resource: {},
    };
    const merged = structuredClone(existing);
    for (const [type, items] of Object.entries(proposed.resource)) {
      merged.resource[type] ||= {};
      for (const [key, value] of Object.entries(items)) {
        if (
          merged.resource[type][key] &&
          JSON.stringify(merged.resource[type][key]) !== JSON.stringify(value)
        )
          throw new AppError(
            409,
            "This blueprint would modify an existing managed resource. Use the Terraform editor to review an explicit update.",
          );
        merged.resource[type][key] = value;
      }
    }
    const run = this.newRun(
      c.id,
      `Provision ${intent.blueprint}: ${intent.name}`,
      merged,
      actor,
      "Provisioner",
    );
    return {
      run,
      message:
        "Request accepted. Review the actual plan before approving any change.",
    };
  }
  approve(runId: string, planHash: string, actor: User) {
    const next = this.store.transaction(() => {
      const run = this.store.require<Run>("runs", runId);
      assertAzureCapability(this.connection(run.connectionId));
      if (run.status !== "awaiting_approval")
        throw new AppError(409, "This run is not awaiting approval.");
      if (!run.expiresAt || new Date(run.expiresAt).getTime() <= Date.now())
        throw new AppError(
          409,
          "Approval expired. Reject this run and generate a fresh plan.",
        );
      if (!run.planHash || run.planHash !== planHash)
        throw new AppError(
          409,
          "Plan digest does not match. Reload and review the current run.",
        );
      if (run.kind === "restart") {
        const incident = this.store.require<Incident>(
          "incidents",
          run.incidentId!,
        );
        if (incident.status !== "open")
          throw new AppError(
            409,
            "Incident already resolved. Reject this restart.",
          );
        const monitor = this.store.require<Monitor>(
          "monitors",
          incident.monitorId,
        );
        if (
          !monitor.enabled ||
          monitor.status !== "alerting" ||
          !monitor.lastChecked ||
          Date.now() - Date.parse(monitor.lastChecked) > 10 * 60_000
        )
          throw new AppError(
            409,
            "Monitor evidence is stale, unknown or disabled. Check the monitor before approving.",
          );
      }
      const updated = this.store.updateRun(run, {
        status: "applying",
        approvedBy: actor.email,
        summary: "Approval consumed. Executing the reviewed action.",
      });
      this.store.audit(
        actor.email,
        "run.approved",
        run.id,
        `Plan digest: ${planHash}`,
      );
      return updated;
    });
    this.enqueue(() => this.applyRun(next.id));
    return next;
  }
  reject(runId: string, actor: User) {
    return this.store.transaction(() => {
      const run = this.store.require<Run>("runs", runId);
      if (run.status !== "awaiting_approval")
        throw new AppError(409, "Only a pending approval can be rejected.");
      const next = this.store.updateRun(run, {
        status: "rejected",
        summary: "Change rejected. Nothing applied.",
      });
      this.store.unlock(run.id);
      this.store.audit(actor.email, "run.rejected", run.id);
      return next;
    });
  }
  private async applyRun(runId: string) {
    let run = this.store.require<Run>("runs", runId);
    const c = this.connection(run.connectionId);
    let mutationStarted = false;
    try {
      assertAzureCapability(c);
      if (run.kind === "terraform") {
        mutationStarted = true;
        if (c.mode === "azure")
          await terraform.apply({
            directory: join(this.settings.dataDir, "workspaces", c.id),
            runId: run.id,
            planHash: run.planHash!,
            credentials: this.store.credentials(c.id),
          });
        this.store.put("configs", c.id, run.config!);
        if (c.mode === "sandbox") this.sandboxResources(c, run.config!);
      } else {
        assertResourceScope(run.resourceId!, c, true);
        const incident = this.store.require<Incident>(
          "incidents",
          run.incidentId!,
        );
        const monitor = this.store.require<Monitor>(
          "monitors",
          incident.monitorId,
        );
        if (
          incident.status !== "open" ||
          !monitor.enabled ||
          monitor.status !== "alerting" ||
          !monitor.lastChecked ||
          Date.now() - Date.parse(monitor.lastChecked) > 10 * 60_000 ||
          !run.expiresAt ||
          Date.parse(run.expiresAt) <= Date.now()
        )
          throw new AppError(
            409,
            "Restart blocked before execution: approval or monitoring evidence is no longer current.",
          );
        const recent = this.store
          .all<Run>("runs")
          .some(
            (r) =>
              r.id !== run.id &&
              r.kind === "restart" &&
              r.connectionId === c.id &&
              r.resourceId === run.resourceId &&
              ["applying", "succeeded", "uncertain"].includes(r.status) &&
              Date.parse(r.updatedAt) > Date.now() - 60 * 60_000,
          );
        if (recent)
          throw new AppError(409, "Restart blocked by the one-hour cooldown.");
        mutationStarted = true;
        if (c.mode === "azure") {
          await this.azure.restart(
            this.store.credentials(c.id),
            run.resourceId!,
          );
          if (
            !(await this.azure.running(
              this.store.credentials(c.id),
              run.resourceId!,
            ))
          )
            throw new AppError(
              502,
              "Restart was sent, but Running state was not confirmed. Inspect Azure before retrying.",
            );
        }
      }
      this.store.transaction(() => {
        run = this.store.updateRun(run, {
          status: "succeeded",
          summary:
            c.mode === "sandbox"
              ? "Sandbox action completed. No cloud changes."
              : run.kind === "restart"
                ? "Restart completed; App Service reports Running. The monitor will verify metric recovery."
                : "Saved Terraform plan applied successfully.",
        });
        this.store.unlock(run.id);
        this.store.audit("worker", "run.succeeded", run.id, run.summary);
      });
      if (run.kind === "terraform") {
        try {
          await this.sync(c.id, "worker");
        } catch {
          /* Run success remains distinct from inventory refresh failure. */
        }
      }
    } catch (e) {
      this.store.transaction(() => {
        this.store.updateRun(run, {
          status: mutationStarted ? "uncertain" : "blocked",
          error: safeError(e),
          summary: mutationStarted
            ? "Execution did not complete cleanly. Inspect cloud and state before reconciliation. This connection is locked against retries."
            : "Execution blocked before sending a cloud change.",
        });
        if (!mutationStarted) this.store.unlock(run.id);
        this.store.audit(
          "worker",
          mutationStarted ? "run.uncertain" : "run.blocked",
          run.id,
          mutationStarted
            ? "Mutation requires manual reconciliation."
            : "No cloud action sent.",
        );
      });
    }
  }
  private sandboxResources(c: AzureConnection, config: TerraformConfig) {
    const resources = this.store.get<CloudResource[]>("inventory", c.id) || [];
    for (const [type, items] of Object.entries(config.resource))
      for (const [key, value] of Object.entries(items)) {
        if (type === "azurerm_resource_group") continue;
        const azureTypes: Record<string, string> = {
          azurerm_storage_account: "Microsoft.Storage/storageAccounts",
          azurerm_virtual_network: "Microsoft.Network/virtualNetworks",
          azurerm_service_plan: "Microsoft.Web/serverfarms",
          azurerm_linux_web_app: "Microsoft.Web/sites",
        };
        const azureType = azureTypes[type];
        if (!azureType)
          throw new AppError(400, "Unsupported sandbox resource type.");
        const name = String(value.name || key);
        const rid = `/subscriptions/${c.subscriptionId}/resourceGroups/${c.resourceGroup}/providers/${azureType}/${name}`;
        const resource = {
          id: rid,
          name,
          type: azureType,
          location: String(value.location || "westeurope"),
          resourceGroup: c.resourceGroup,
          tags: {
            ...((value.tags as Record<string, string>) || {}),
            "cloudstead:sample": "true",
          },
        };
        const i = resources.findIndex((r) => r.id === rid);
        if (i < 0) resources.push(resource);
        else resources[i] = resource;
      }
    this.store.put("inventory", c.id, resources);
  }
  addMonitor(input: unknown, actor: User) {
    const data = monitorSchema.parse(input);
    const c = this.connection(data.connectionId);
    assertAzureCapability(c);
    assertResourceScope(data.resourceId, c, true);
    const resources = this.store.get<CloudResource[]>("inventory", c.id) || [];
    if (
      !resources.some(
        (r) =>
          r.id.toLowerCase() === data.resourceId.toLowerCase() &&
          r.type.toLowerCase() === "microsoft.web/sites",
      )
    )
      throw new AppError(
        400,
        "Sync inventory and select an App Service from this connection.",
      );
    if (
      this.store
        .all<Monitor>("monitors")
        .some(
          (m) =>
            m.resourceId.toLowerCase() === data.resourceId.toLowerCase() &&
            m.connectionId === c.id,
        )
    )
      throw new AppError(409, "This App Service already has a monitor.");
    const monitor: Monitor = {
      ...data,
      id: id(),
      metric: "Http5xx",
      breaches: 0,
      status: "unknown",
      lastChecked: null,
      lastValue: null,
      error: null,
      enabled: true,
    };
    this.store.put("monitors", monitor.id, monitor);
    this.store.audit(actor.email, "monitor.created", monitor.id, data.name);
    return monitor;
  }
  async checkMonitor(monitorId: string, simulate = false) {
    if (this.checking.has(monitorId))
      throw new AppError(409, "A check is already running.");
    let monitor = this.store.require<Monitor & { lastWindow?: string }>(
      "monitors",
      monitorId,
    );
    const c = this.connection(monitor.connectionId);
    assertAzureCapability(c);
    const generation = this.monitorGenerations.get(monitorId) || 0;
    if (!monitor.enabled)
      throw new AppError(409, "Enable the monitor before checking.");
    if (simulate && c.mode !== "sandbox")
      throw new AppError(400, "Simulation is available only in a sandbox.");
    this.checking.add(monitorId);
    try {
      const sample =
        c.mode === "sandbox"
          ? {
              value: simulate ? monitor.threshold + 4 : 0,
              window: simulate
                ? now()
                : new Date(
                    Math.floor(Date.now() / 60_000) * 60_000,
                  ).toISOString(),
            }
          : await this.azure.metric(
              this.store.credentials(c.id),
              monitor.resourceId,
            );
      if ((this.monitorGenerations.get(monitorId) || 0) !== generation)
        return this.store.require<Monitor>("monitors", monitorId);
      // A repeated read of the same Azure window cannot manufacture consecutive breaches.
      if (monitor.lastWindow === sample.window) return monitor;
      const breaches =
        sample.value !== null && sample.value >= monitor.threshold
          ? simulate
            ? monitor.consecutive
            : monitor.breaches + 1
          : 0;
      const status =
        sample.value === null
          ? "unknown"
          : breaches >= monitor.consecutive
            ? "alerting"
            : breaches > 0
              ? "unknown"
              : "healthy";
      monitor = {
        ...monitor,
        breaches,
        status,
        lastChecked: now(),
        lastValue: sample.value,
        error:
          sample.value === null
            ? "Azure returned incomplete or missing metric samples. Health is unknown."
            : breaches > 0 && status === "unknown"
              ? `Threshold exceeded. Waiting for ${monitor.consecutive} consecutive evaluations.`
              : null,
        lastWindow: sample.window,
      };
      this.store.transaction(() => {
        this.store.put("monitors", monitor.id, monitor);
        const open = this.store
          .all<Incident>("incidents")
          .find((i) => i.monitorId === monitor.id && i.status === "open");
        if (status === "alerting" && !open) {
          const incident: Incident = {
            id: id(),
            monitorId: monitor.id,
            connectionId: c.id,
            title: `HTTP 5xx threshold exceeded: ${monitor.name}`,
            status: "open",
            evidence: `${sample.value} HTTP 5xx responses in the last complete five-minute window; threshold ${monitor.threshold}, ${breaches} consecutive evaluations.${simulate ? " Simulated sample." : ""}`,
            createdAt: now(),
            resolvedAt: null,
            runId: null,
          };
          this.store.put("incidents", incident.id, incident);
          this.store.audit(
            "Watch agent",
            "incident.opened",
            incident.id,
            incident.evidence,
          );
        }
        if (
          status === "healthy" &&
          sample.value !== null &&
          sample.value < monitor.threshold &&
          open
        ) {
          this.store.put("incidents", open.id, {
            ...open,
            status: "resolved",
            resolvedAt: now(),
          });
          this.store.audit(
            "Watch agent",
            "incident.resolved",
            open.id,
            "Metric returned below the threshold.",
          );
        }
      });
      return monitor;
    } catch (e) {
      if ((this.monitorGenerations.get(monitorId) || 0) !== generation)
        return this.store.require<Monitor>("monitors", monitorId);
      monitor = {
        ...monitor,
        status: "unknown",
        breaches: 0,
        lastChecked: now(),
        lastValue: null,
        error: safeError(e),
      };
      this.store.put("monitors", monitor.id, monitor);
      return monitor;
    } finally {
      this.checking.delete(monitorId);
    }
  }
  toggleMonitor(monitorId: string, enabled: boolean, actor: User) {
    this.monitorGenerations.set(
      monitorId,
      (this.monitorGenerations.get(monitorId) || 0) + 1,
    );
    const monitor = this.store.require<Monitor>("monitors", monitorId);
    assertAzureCapability(this.connection(monitor.connectionId));
    const next = {
      ...monitor,
      enabled,
      status: "unknown" as const,
      breaches: 0,
      lastValue: null,
      lastWindow: undefined,
    };
    this.store.put("monitors", monitor.id, next);
    this.store.audit(
      actor.email,
      enabled ? "monitor.enabled" : "monitor.disabled",
      monitor.id,
    );
    return next;
  }
  proposeRestart(incidentId: string, actor: User) {
    return this.store.transaction(() => {
      const incident = this.store.require<Incident>("incidents", incidentId);
      if (incident.status !== "open")
        throw new AppError(409, "This incident is already resolved.");
      const monitor = this.store.require<Monitor>(
        "monitors",
        incident.monitorId,
      );
      const c = this.connection(incident.connectionId);
      assertAzureCapability(c);
      assertResourceScope(monitor.resourceId, c, true);
      if (incident.runId)
        throw new AppError(
          409,
          "A restart was already proposed for this incident. Review its existing run.",
        );
      if (!monitor.enabled || monitor.status !== "alerting")
        throw new AppError(
          409,
          "Only an enabled, alerting monitor can propose a restart.",
        );
      const recent = this.store
        .all<Run>("runs")
        .filter(
          (r) =>
            r.kind === "restart" &&
            r.connectionId === c.id &&
            r.resourceId === monitor.resourceId &&
            ["applying", "succeeded", "uncertain"].includes(r.status) &&
            Date.parse(r.updatedAt) > Date.now() - 60 * 60_000,
        );
      if (recent.length)
        throw new AppError(
          409,
          "Restart cooldown is one hour per resource. Inspect the previous restart first.",
        );
      const run: Run = {
        id: id(),
        connectionId: c.id,
        title: `Restart ${monitor.resourceId.split("/").at(-1)}`,
        kind: "restart",
        agent: "Watch agent",
        status: "awaiting_approval",
        config: null,
        changes: [{ address: monitor.resourceId, actions: ["restart"] }],
        summary: `Restart this App Service after operator review. A restart interrupts active requests. Evidence: ${incident.evidence}`,
        planHash: null,
        createdAt: now(),
        updatedAt: now(),
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        requestedBy: actor.email,
        approvedBy: null,
        resourceId: monitor.resourceId,
        incidentId: incident.id,
        error: null,
      };
      run.planHash = digest(JSON.stringify(run));
      this.store.lock(c.id, run.id);
      this.store.put("runs", run.id, run);
      this.store.put("incidents", incident.id, { ...incident, runId: run.id });
      this.store.audit(
        actor.email,
        "restart.proposed",
        run.id,
        monitor.resourceId,
      );
      return run;
    });
  }
  async tick() {
    if (this.stopping) return;
    for (const run of this.store.all<Run>("runs"))
      if (
        run.status === "awaiting_approval" &&
        run.expiresAt &&
        Date.parse(run.expiresAt) < Date.now()
      )
        this.store.transaction(() => {
          this.store.updateRun(run, {
            status: "blocked",
            summary: "Approval expired. Submit a fresh plan.",
          });
          this.store.unlock(run.id);
          this.store.audit("system", "run.expired", run.id);
        });
    for (const monitor of this.store.all<Monitor>("monitors"))
      if (
        monitor.enabled &&
        !this.checking.has(monitor.id) &&
        (!monitor.lastChecked ||
          Date.parse(monitor.lastChecked) <
            Date.now() - this.settings.monitorIntervalMs)
      ) {
        try {
          await this.checkMonitor(monitor.id);
        } catch {
          /* Errors are recorded per monitor. */
        }
      }
  }
  overview(user: User) {
    return {
      connections: this.store.all<Connection>("connections"),
      resources: this.store.all<CloudResource[]>("inventory").flat(),
      runs: this.store.all<Run>("runs").slice(0, 200),
      monitors: this.store.all<Monitor>("monitors"),
      incidents: this.store.all<Incident>("incidents").slice(0, 200),
      audit: this.store.events(),
      user,
      modelConfigured: !!(this.settings.modelUrl && this.settings.model),
      workspaceName: this.settings.workspaceName,
    };
  }
}
export function safeError(e: unknown) {
  return e instanceof AppError
    ? e.message
    : e instanceof Error &&
        /^(Terraform|OpenTofu|Configuration|Plan|Unsupported|Invalid|Scope|Resource|Saved|Provider|State|Destroy)/.test(
          e.message,
        )
      ? e.message.slice(0, 500)
      : "The operation failed. Check connectivity, configuration and worker logs; credentials are not included in this response.";
}
