import { randomUUID } from "node:crypto";
import type { AzureAPI } from "./azure.js";
import { assertResourceScope, scopePath } from "./azure.js";
import type {
  CloudResource,
  AzureConnection,
  Credentials,
  Monitor,
} from "./contracts.js";
import { AppError, digest } from "./security.js";

export type AzureIdentity = Pick<
  Credentials,
  "tenantId" | "clientId" | "clientSecret"
>;
export type AccessStatus = "complete" | "partial" | "unavailable";
export type AccessDiscovery = {
  capturedAt: string;
  subscriptions: Array<{
    id: string;
    name: string;
    state: string;
    resourceGroups: Array<{ name: string; location: string }>;
    resourceGroupsStatus: AccessStatus;
  }>;
  warnings: string[];
  coverage: {
    scope: "accessible-only";
    subscriptions: AccessStatus;
    resourceGroups: AccessStatus;
    subscriptionsReturned: number;
    resourceGroupsReturned: number;
  };
};
export type ResourceEvidence = {
  status: "available" | "partial" | "denied" | "unavailable" | "unsupported";
  source: "azure-arm" | "sandbox";
  observedAt: string;
  properties: Record<string, boolean | string | number | null>;
  warnings: string[];
};
export type DiscoveryFinding = {
  id: string;
  severity: "high" | "medium" | "low" | "info";
  category: "security" | "governance" | "monitoring" | "cost" | "coverage";
  status: "finding" | "unknown" | "passed";
  title: string;
  explanation: string;
  evidence: string;
  resourceId?: string;
  recommendation: string;
};
export type DiscoveryReport = {
  id: string;
  version: 1;
  connectionId: string;
  checkedAt: string;
  mode: "azure" | "sandbox" | "aws" | "gcp";
  simulated?: boolean;
  summary: {
    resourceCount: number;
    resourceTypes: Array<{ type: string; count: number }>;
    regions: string[];
    high: number;
    medium: number;
    low: number;
    info: number;
    unknown: number;
  };
  findings: DiscoveryFinding[];
  coverage: {
    scope: string;
    inventoryCheckedAt: string | null;
    inventoryExamined: number;
    detailsAttempted: number;
    detailsAvailable: number;
    detailsUnknown: number;
    unsupportedResources: number;
    truncated: boolean;
    limitations: string[];
  };
};
const supported = new Set([
  "microsoft.web/sites",
  "microsoft.storage/storageaccounts",
  "microsoft.keyvault/vaults",
]);

export async function auditConnection(
  azure: AzureAPI,
  credentials: Credentials | null,
  connection: AzureConnection,
  inventory: CloudResource[],
  monitors: Monitor[],
): Promise<DiscoveryReport> {
  if (
    connection.mode === "azure" &&
    (!credentials ||
      credentials.tenantId.toLowerCase() !==
        connection.tenantId.toLowerCase() ||
      credentials.clientId.toLowerCase() !==
        connection.clientId.toLowerCase() ||
      credentials.subscriptionId.toLowerCase() !==
        connection.subscriptionId.toLowerCase() ||
      credentials.resourceGroup.toLowerCase() !==
        connection.resourceGroup.toLowerCase())
  )
    throw new AppError(
      400,
      "Audit credentials do not match the connection scope.",
    );
  if (inventory.length > 10_000)
    throw new AppError(400, "Audit inventory exceeds the supported size.");
  for (const resource of inventory)
    assertResourceScope(resource.id, connection);
  const checkedAt = new Date().toISOString();
  const report: DiscoveryReport = {
    id: randomUUID(),
    version: 1,
    connectionId: connection.id,
    checkedAt,
    mode: connection.mode,
    summary: {
      resourceCount: inventory.length,
      resourceTypes: [
        ...inventory.reduce(
          (counts, resource) =>
            counts.set(resource.type, (counts.get(resource.type) || 0) + 1),
          new Map<string, number>(),
        ),
      ]
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => a.type.localeCompare(b.type)),
      regions: [
        ...new Set(
          inventory.map((resource) => resource.location).filter(Boolean),
        ),
      ].sort(),
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
      unknown: 0,
    },
    findings: [],
    coverage: {
      scope: scopePath(connection),
      inventoryCheckedAt: connection.lastSync,
      inventoryExamined: Math.min(inventory.length, 200),
      detailsAttempted: 0,
      detailsAvailable: 0,
      detailsUnknown: 0,
      unsupportedResources: inventory.filter(
        (r) => !supported.has(r.type.toLowerCase()),
      ).length,
      truncated: inventory.length > 200,
      limitations: [
        "Only the selected resource group and resources visible to this identity are covered; this is not a subscription-wide or compliance assessment.",
        "Security checks cover selected management properties only, not application behavior, data contents, effective IAM, private endpoint routing or exploitation.",
        "Billing, prices, utilization and reservation data were not read; no cost savings are estimated.",
      ],
    },
  };
  if (connection.mode === "sandbox")
    report.coverage.limitations.unshift(
      "SIMULATED SANDBOX: resource configuration evidence is a deterministic demonstration, not an Azure observation.",
    );
  const add = (code: string, finding: Omit<DiscoveryFinding, "id">) =>
    report.findings.push({
      id: digest(`${code}:${finding.resourceId || connection.id}`).slice(0, 24),
      ...finding,
    });
  if (
    !connection.lastSync ||
    !Number.isFinite(Date.parse(connection.lastSync)) ||
    Date.now() - Date.parse(connection.lastSync) > 15 * 60_000
  )
    add("stale-inventory", {
      severity: "info",
      category: "coverage",
      status: "unknown",
      title: "Inventory freshness is unconfirmed",
      explanation:
        "Configuration detail reads cannot establish that the cached inventory includes every currently visible resource.",
      evidence: `Inventory last synchronized: ${connection.lastSync || "never"}.`,
      recommendation: "Synchronize this connection, then run a fresh audit.",
    });
  const resources = inventory.slice(0, 200);
  for (const resource of resources) {
    const tags = Object.entries(resource.tags || {});
    const missing = ["owner", "environment"].filter(
      (key) =>
        !tags.some(
          ([tag, value]) =>
            tag.toLowerCase() === key &&
            typeof value === "string" &&
            value.trim().length > 0,
        ),
    );
    if (missing.length)
      add("tags", {
        severity: "low",
        category: "governance",
        status: "finding",
        resourceId: resource.id,
        title: "Resource ownership metadata is incomplete",
        explanation:
          "Missing ownership or environment tags make incident routing and resource review harder.",
        evidence: `Cached inventory lacks nonempty tags: ${missing.join(", ")}. Tag values are not included in this report.`,
        recommendation:
          "Agree an owner and environment label, then add the missing tags through the customer's normal change process.",
      });
    if (resource.type.toLowerCase() === "microsoft.web/sites") {
      const monitor = monitors.find(
        (m) =>
          m.connectionId === connection.id &&
          m.resourceId.toLowerCase() === resource.id.toLowerCase() &&
          m.enabled,
      );
      if (!monitor)
        add("monitor-missing", {
          severity: "medium",
          category: "monitoring",
          status: "finding",
          resourceId: resource.id,
          title: "No enabled Cloudstead monitor",
          explanation:
            "This application is outside Cloudstead's HTTP 5xx watch coverage. Other Azure or third-party monitoring was not inspected.",
          evidence:
            "No enabled monitor for this resource exists in this installation.",
          recommendation:
            "Configure a monitor or record the external monitoring owner before relying on automated incident detection.",
        });
      else if (
        !monitor.lastChecked ||
        !Number.isFinite(Date.parse(monitor.lastChecked)) ||
        Date.now() - Date.parse(monitor.lastChecked) > 10 * 60_000 ||
        monitor.status === "unknown" ||
        typeof monitor.lastValue !== "number" ||
        !Number.isFinite(monitor.lastValue)
      )
        add("monitor-unknown", {
          severity: "info",
          category: "monitoring",
          status: "unknown",
          resourceId: resource.id,
          title: "Monitor health evidence is unavailable or stale",
          explanation:
            "An enabled monitor alone is not evidence that the application is healthy.",
          evidence: `Monitor status: ${monitor.status}; last checked: ${monitor.lastChecked || "never"}.`,
          recommendation:
            "Run a monitor check and resolve missing metrics or access errors.",
        });
      else if (monitor.status === "alerting")
        add("monitor-alerting", {
          severity: "high",
          category: "monitoring",
          status: "finding",
          resourceId: resource.id,
          title: "HTTP 5xx monitor is alerting",
          explanation:
            "The persisted monitor reports consecutive threshold breaches.",
          evidence: `Last value: ${monitor.lastValue}; threshold: ${monitor.threshold}; checked: ${monitor.lastChecked}.`,
          recommendation:
            "Review the incident evidence before proposing any restart.",
        });
      else if (monitor.lastValue >= monitor.threshold)
        add("monitor-pending-breach", {
          severity: "medium",
          category: "monitoring",
          status: "finding",
          resourceId: resource.id,
          title: "Latest HTTP 5xx sample meets the alert threshold",
          explanation:
            "A threshold breach is observed, but this stored monitor has not yet been classified as alerting. This is not a healthy result.",
          evidence: `Last value: ${monitor.lastValue}; threshold: ${monitor.threshold}; consecutive breaches: ${monitor.breaches}/${monitor.consecutive}; checked: ${monitor.lastChecked}.`,
          recommendation:
            "Inspect the application and the next distinct monitoring window; wait for current evidence before proposing remediation.",
        });
      else if (monitor.breaches !== 0)
        add("monitor-inconsistent", {
          severity: "info",
          category: "monitoring",
          status: "unknown",
          resourceId: resource.id,
          title: "Monitor recovery evidence is inconsistent",
          explanation:
            "The latest value is below the threshold but a breach count remains; a fresh evaluation is required.",
          evidence: `Last value: ${monitor.lastValue}; threshold: ${monitor.threshold}; breach count: ${monitor.breaches}.`,
          recommendation:
            "Run a fresh monitor evaluation before treating the application as recovered.",
        });
      else
        add("monitor-current", {
          severity: "info",
          category: "monitoring",
          status: "passed",
          resourceId: resource.id,
          title: "Recent HTTP 5xx monitor is below its threshold",
          explanation:
            "This verifies only the stored monitor's latest evaluation, not overall availability.",
          evidence: `Last value: ${monitor.lastValue}; threshold: ${monitor.threshold}; checked: ${monitor.lastChecked}.`,
          recommendation:
            "Keep the monitor enabled and review its threshold for this workload.",
        });
    }
  }
  const candidates = resources.filter((r) =>
    supported.has(r.type.toLowerCase()),
  );
  const selected = candidates.slice(0, 40);
  if (candidates.length > selected.length) {
    report.coverage.truncated = true;
    report.coverage.limitations.push(
      "Configuration detail reads are capped at 40 resources per audit; remaining resources were not checked.",
    );
  }
  const deadline = AbortSignal.timeout(120_000);
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length) {
      const resource = selected[cursor++]!;
      report.coverage.detailsAttempted++;
      let evidence: ResourceEvidence;
      if (connection.mode === "sandbox") evidence = sandboxEvidence(resource);
      else if (deadline.aborted || !azure.resourceEvidence)
        evidence = {
          status: "unavailable",
          source: "azure-arm",
          observedAt: checkedAt,
          properties: {},
          warnings: [
            deadline.aborted
              ? "Audit time limit reached."
              : "Configuration detail reader is unavailable.",
          ],
        };
      else {
        try {
          evidence = await azure.resourceEvidence(
            credentials!,
            resource,
            deadline,
          );
        } catch {
          evidence = {
            status: "unavailable",
            source: "azure-arm",
            observedAt: checkedAt,
            properties: {},
            warnings: [
              "Configuration detail read failed; no safety conclusion is possible.",
            ],
          };
        }
      }
      if (evidence.status === "available") report.coverage.detailsAvailable++;
      else {
        report.coverage.detailsUnknown++;
        add("detail-unknown", {
          severity: "info",
          category: "coverage",
          status: "unknown",
          resourceId: resource.id,
          title:
            evidence.status === "denied"
              ? "Configuration read denied"
              : "Configuration evidence is incomplete",
          explanation:
            "An unreadable property is not a passed check. Inventory visibility does not guarantee configuration-read permission.",
          evidence: `Read status: ${evidence.status}.`,
          recommendation:
            "Review the customer's read permissions or connectivity, then rerun this audit. Do not grant broad write access for an audit.",
        });
      }
      const source =
        connection.mode === "sandbox"
          ? "SIMULATED sandbox configuration"
          : `Azure ARM management response at ${evidence.observedAt}`;
      function bool(
        key: string,
        safe: boolean,
        title: string,
        severity: DiscoveryFinding["severity"],
        explanation: string,
        recommendation: string,
      ) {
        const value = evidence.properties[key];
        const known = typeof value === "boolean";
        add(key, {
          severity: known && value !== safe ? severity : "info",
          category: "security",
          status: !known ? "unknown" : value === safe ? "passed" : "finding",
          resourceId: resource.id,
          title: !known ? `${title}: unknown` : title,
          explanation,
          evidence: `${source}; ${key}=${known ? value : "not returned"}.`,
          recommendation,
        });
      }
      function tls(key: string) {
        const value = evidence.properties[key];
        const safe =
          value === "1.2" ||
          value === "1.3" ||
          value === "TLS1_2" ||
          value === "TLS1_3";
        const legacy =
          value === "1.0" ||
          value === "1.1" ||
          value === "TLS1_0" ||
          value === "TLS1_1";
        add(key, {
          severity: legacy ? "high" : "info",
          category: "security",
          status: safe ? "passed" : legacy ? "finding" : "unknown",
          resourceId: resource.id,
          title: legacy
            ? "Legacy minimum TLS version is allowed"
            : safe
              ? "Minimum TLS version is at least 1.2"
              : "Minimum TLS version is unknown",
          explanation:
            "The configured protocol floor is checked; this does not test every endpoint or client connection.",
          evidence: `${source}; ${key}=${safe || legacy ? value : "not returned or unsupported"}.`,
          recommendation:
            "Require TLS 1.2 or newer after checking client compatibility.",
        });
      }
      switch (resource.type.toLowerCase()) {
        case "microsoft.web/sites":
          bool(
            "httpsOnly",
            true,
            "HTTPS-only App Service traffic",
            "high",
            "When HTTPS-only is disabled, the App Service setting does not require HTTPS for incoming application traffic.",
            "Enable HTTPS-only after reviewing application redirects and health probes.",
          );
          tls("minTlsVersion");
          break;
        case "microsoft.storage/storageaccounts": {
          bool(
            "supportsHttpsTrafficOnly",
            true,
            "Secure transfer required",
            "high",
            "This checks the storage account's secure-transfer requirement.",
            "Require secure transfer after validating existing clients.",
          );
          tls("minimumTlsVersion");
          bool(
            "allowBlobPublicAccess",
            false,
            "Anonymous blob access permission disabled",
            "medium",
            "Allowing anonymous blob access makes public container configuration possible; it does not prove any container is currently public.",
            "Review consumers and disable anonymous blob access at account scope if it is not required.",
          );
          bool(
            "allowSharedKeyAccess",
            false,
            "Shared-key authorization disabled",
            "medium",
            "Shared-key access bypasses the narrower identity-based data authorization model; this check does not enumerate keys or data.",
            "Plan migration to Microsoft Entra authorization before disabling keys.",
          );
          const network = evidence.properties.publicNetworkAccess;
          const action = evidence.properties.networkDefaultAction;
          const restricted =
            network === "Disabled" ||
            (network === "Enabled" && action === "Deny");
          const open = network === "Enabled" && action === "Allow";
          add("storage-network", {
            severity: open ? "medium" : "info",
            category: "security",
            status: restricted ? "passed" : open ? "finding" : "unknown",
            resourceId: resource.id,
            title: open
              ? "Storage allows public-network connectivity"
              : restricted
                ? "Storage network access has an explicit restriction"
                : "Storage network access is unknown",
            explanation:
              "Network reachability and anonymous authorization are separate. An allowed public network does not establish public data exposure; firewall exceptions and private routing are not audited.",
            evidence: `${source}; publicNetworkAccess=${network === "Enabled" || network === "Disabled" ? network : "unknown"}; networkAcls.defaultAction=${action === "Allow" || action === "Deny" ? action : "unknown"}.`,
            recommendation:
              "Review intended client networks and plan private endpoints or firewall restrictions before disabling public connectivity.",
          });
          break;
        }
        case "microsoft.keyvault/vaults":
          bool(
            "enableSoftDelete",
            true,
            "Key Vault soft-delete protection",
            "high",
            "Soft-delete preserves deleted vault objects for recovery. Secret values and data-plane permissions were not queried.",
            "Verify soft-delete is enabled and document the recovery process.",
          );
          bool(
            "enablePurgeProtection",
            true,
            "Key Vault purge protection",
            "high",
            "Without purge protection, deleted objects may be permanently removed before the retention period expires.",
            "Review retention requirements before enabling purge protection; it cannot be disabled once enabled.",
          );
          break;
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(4, selected.length) }, worker),
  );
  add("cost-unassessed", {
    severity: "info",
    category: "cost",
    status: "unknown",
    title: "Cost optimization requires billing and usage evidence",
    explanation:
      "Resource presence alone cannot establish waste, utilization or achievable savings.",
    evidence: `${inventory.length} visible resources; no billing, price or utilization data was queried.`,
    recommendation:
      "Review Azure Cost Management and workload utilization with the owner before choosing a cost-reduction experiment.",
  });
  const statusOrder = { finding: 0, unknown: 1, passed: 2 };
  const severityOrder = { high: 0, medium: 1, low: 2, info: 3 };
  report.findings.sort(
    (a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      severityOrder[a.severity] - severityOrder[b.severity] ||
      a.id.localeCompare(b.id),
  );
  for (const finding of report.findings) {
    if (finding.status === "unknown") report.summary.unknown++;
    if (finding.status === "finding") report.summary[finding.severity]++;
  }
  return report;
}
function sandboxEvidence(resource: CloudResource): ResourceEvidence {
  const properties: ResourceEvidence["properties"] =
    resource.type.toLowerCase() === "microsoft.web/sites"
      ? { httpsOnly: true, minTlsVersion: "1.2" }
      : resource.type.toLowerCase() === "microsoft.storage/storageaccounts"
        ? {
            supportsHttpsTrafficOnly: true,
            minimumTlsVersion: "TLS1_2",
            allowBlobPublicAccess: false,
            allowSharedKeyAccess: false,
            publicNetworkAccess: "Disabled",
            networkDefaultAction: "Deny",
          }
        : { enableSoftDelete: true, enablePurgeProtection: false };
  return {
    status: "available",
    source: "sandbox",
    observedAt: new Date().toISOString(),
    properties,
    warnings: ["Simulated configuration; no Azure API call."],
  };
}
