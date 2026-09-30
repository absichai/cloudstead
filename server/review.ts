import { validateConfig } from "./policy.js";
import type { MissionReview, ReviewCheck } from "./mission-contracts.js";
import type { TerraformConfig } from "./contracts.js";

export function reviewConfig(
  input: unknown,
  resourceGroup: string,
): { review: MissionReview; config: TerraformConfig | null } {
  const checks: ReviewCheck[] = [];
  let config: TerraformConfig;
  try {
    config = validateConfig(input, { resourceGroup });
  } catch (error) {
    return {
      config: null,
      review: {
        verdict: "blocked",
        policyVersion: "2026-09-30",
        resourceCount: 0,
        checks: [
          {
            id: "policy",
            category: "security",
            status: "blocked",
            title: "Configuration is outside the supported policy",
            detail:
              error instanceof Error &&
              error.message.startsWith("Terraform policy:")
                ? error.message
                : "Use the supported resource-only Terraform JSON. No modules, providers, executable expressions or secrets.",
          },
        ],
      },
    };
  }
  const resources = Object.entries(config.resource).flatMap(
    ([type, instances]) =>
      Object.entries(instances).map(([name, properties]) => ({
        address: `${type}.${name}`,
        type,
        properties,
      })),
  );
  checks.push({
    id: "policy",
    category: "security",
    status: "passed",
    title: "Scoped configuration policy passed",
    detail:
      "Supported resource types and fields only. Group scope, transport security and executable constructs were checked. This is a configuration review; an actual saved plan is still required.",
  });
  const untagged = resources.filter(({ properties }) => {
    const tags = properties.tags as Record<string, string> | undefined;
    return !tags?.owner || !tags?.environment;
  });
  checks.push({
    id: "ownership",
    category: "governance",
    status: untagged.length ? "warning" : "passed",
    title: "Ownership and environment tags",
    detail: untagged.length
      ? `${untagged.length} of ${resources.length} resources are missing owner or environment tags. Add these before handing the environment to a team.`
      : "Every declared resource identifies its owner and environment.",
  });
  if (resources.some((item) => item.type === "azurerm_linux_web_app")) {
    checks.push({
      id: "web-baseline",
      category: "security",
      status: "passed",
      title: "Web hosting baseline",
      detail:
        "HTTPS-only, TLS 1.2, disabled FTP/basic publishing authentication, and a system-assigned identity are enforced. The web endpoint is intentionally public; application authentication is a separate responsibility.",
    });
    checks.push({
      id: "capacity",
      category: "cost",
      status: "warning",
      title: "B1 hosting has a running cost",
      detail:
        "The plan is a single-worker Linux B1 pilot configuration. Actual prices vary by region, currency and contract; no bill estimate or high-availability claim is made. Check Azure pricing before approval.",
    });
    checks.push({
      id: "application",
      category: "architecture",
      status: "warning",
      title: "Infrastructure is not an application release",
      detail:
        "Deploy application code through your team's pipeline. Configure application authentication, DNS, backups and database access where required before serving users.",
    });
    if (
      resources.some(
        ({ properties }) =>
          (properties.app_settings as Record<string, unknown> | undefined)
            ?.DATABASE_HOST,
      )
    )
      checks.push({
        id: "database",
        category: "architecture",
        status: "warning",
        title: "Database connection requires a handoff",
        detail:
          "The existing PostgreSQL host/name are metadata only. An administrator must authorize the new managed identity and configure network access; application code must acquire tokens. No database, role grant or connectivity test is included.",
      });
  }
  checks.push({
    id: "live-plan",
    category: "architecture",
    status: "warning",
    title: "Cloud validation happens at plan time",
    detail:
      "Permissions, provider registration, quotas, global name availability, drift and replacement risks are not proven by this static review. The saved-plan policy blocks deletion and replacement before approval.",
  });
  return {
    config,
    review: {
      verdict: "ready",
      policyVersion: "2026-09-30",
      checks,
      resourceCount: resources.length,
    },
  };
}
