import { randomUUID } from "node:crypto";
import type {
  ComputeAPI,
  ComputeConnection,
  ComputeCredentials,
  ComputeSnapshot,
  CloudResource,
} from "./contracts.js";
import type { DiscoveryFinding, DiscoveryReport } from "./discovery.js";
import { Aws } from "./aws.js";
import { Gcp } from "./gcp.js";
import {
  finding,
  ingressFinding,
  metadataFinding,
  publicIpFinding,
} from "./compute-http.js";
import { providerName, scopeLabel } from "./providers.js";
import { AppError } from "./security.js";

export class ComputeCloud implements ComputeAPI {
  constructor(
    private readonly aws = new Aws(),
    private readonly gcp = new Gcp(),
  ) {}
  scan(
    connection: ComputeConnection,
    credentials: ComputeCredentials,
  ): Promise<ComputeSnapshot> {
    if (connection.simulated)
      throw new AppError(
        400,
        "Simulated connections do not accept cloud credentials.",
      );
    if (connection.mode !== credentials.provider)
      throw new AppError(
        400,
        "Credentials do not match the connection provider.",
      );
    return connection.mode === "aws"
      ? this.aws.scan(connection, credentials)
      : this.gcp.scan(connection, credentials);
  }
}

export function sandboxSnapshot(
  connection: ComputeConnection,
): ComputeSnapshot {
  if (!connection.simulated)
    throw new AppError(
      400,
      "Sample inventory is available only for simulated connections.",
    );
  const aws = connection.mode === "aws";
  const resources: CloudResource[] = aws
    ? [
        {
          id: `arn:aws:ec2:${connection.region}:${connection.accountId}:instance/i-0123456789abcdef0`,
          name: "sample-api",
          type: "AWS.EC2/Instance",
          location: connection.region,
          resourceGroup: connection.accountId,
          tags: { environment: "dev" },
        },
        {
          id: `arn:aws:ec2:${connection.region}:${connection.accountId}:security-group/sg-0123456789abcdef0`,
          name: "sample-web-ingress",
          type: "AWS.EC2/SecurityGroup",
          location: connection.region,
          resourceGroup: connection.accountId,
          tags: { owner: "platform", environment: "dev" },
        },
      ]
    : [
        {
          id: `//compute.googleapis.com/projects/${connection.projectId}/zones/europe-west1-b/instances/sample-api`,
          name: "sample-api",
          type: "GCP.Compute/Instance",
          location: "europe-west1-b",
          resourceGroup: connection.projectId,
          tags: { environment: "dev" },
        },
        {
          id: `//compute.googleapis.com/projects/${connection.projectId}/global/firewalls/sample-web-ingress`,
          name: "sample-web-ingress",
          type: "GCP.Compute/Firewall",
          location: "global",
          resourceGroup: connection.projectId,
          tags: {},
        },
      ];
  return {
    resources,
    findings: [
      ...metadataFinding(resources[0], true),
      publicIpFinding(resources[0]),
      ingressFinding(resources[1]),
    ],
    checkedAt: new Date().toISOString(),
    coverage: {
      status: "complete",
      services: [
        {
          name: aws ? "EC2 instances" : "Compute Engine instances",
          status: "complete",
          count: 1,
        },
        {
          name: aws ? "EC2 security groups" : "VPC firewall rules",
          status: "complete",
          count: 1,
        },
      ],
      warnings: [],
      truncated: false,
    },
  };
}

export function computeReport(
  connection: ComputeConnection,
  snapshot: ComputeSnapshot,
): DiscoveryReport {
  const findings: DiscoveryFinding[] = [...snapshot.findings];
  for (const service of snapshot.coverage.services)
    if (service.status !== "complete")
      findings.push(
        finding(connection.id, `coverage:${service.name}`, {
          severity: "info",
          category: "coverage",
          status: "unknown",
          title: `${service.name} coverage is ${service.status}`,
          explanation:
            "Denied reads, incomplete pages and safety limits cannot establish that missing resources are absent or safe.",
          evidence: `${service.count} resources retained from this service.`,
          recommendation:
            "Check read permissions and connectivity, then synchronize and audit again.",
        }),
      );
  const checked = Date.parse(snapshot.checkedAt);
  if (!Number.isFinite(checked) || Date.now() - checked > 15 * 60_000)
    findings.push(
      finding(connection.id, "stale", {
        severity: "info",
        category: "coverage",
        status: "unknown",
        title: "Inventory freshness is unconfirmed",
        explanation: "This snapshot is older than the audit freshness window.",
        evidence: "A current inventory read is needed.",
        recommendation: "Synchronize this connection and run a fresh audit.",
      }),
    );
  const types = new Map<string, number>();
  for (const resource of snapshot.resources)
    types.set(resource.type, (types.get(resource.type) || 0) + 1);
  const limitations = [
    `${providerName(connection)} read-only compute configuration in ${scopeLabel(connection)} only; this is not a complete cloud estate, IAM, billing or compliance assessment.`,
    connection.mode === "aws"
      ? "EC2 instances and security groups only, including instances without tags. Other AWS services and regions were not read."
      : "Compute Engine instances and VPC firewall rules only. Hierarchical/network firewall policies and other Google Cloud services were not read. Firewall rules do not supply ownership labels.",
    "Public IP assignment and broad ingress are configuration observations, not proof of effective internet exposure. Routing, attachment, rule priority, application behavior and data contents were not tested.",
    "Only owner and environment metadata is retained. Missing fields are unknown; omitted public addresses, IPv6 variants and implicit firewall defaults are not treated as passed security checks.",
    "Each service is bounded to 20 pages and 2,000 resources; each response to 8 MB and the complete scan to 120 seconds. Partial or unavailable evidence stays explicit.",
    ...snapshot.coverage.warnings,
  ];
  if (connection.simulated)
    limitations.unshift(
      "SIMULATED SANDBOX: deterministic sample configuration, not observations from a customer cloud account.",
    );
  return {
    id: randomUUID(),
    version: 1,
    connectionId: connection.id,
    checkedAt: snapshot.checkedAt,
    mode: connection.mode,
    simulated: connection.simulated,
    findings,
    summary: {
      resourceCount: snapshot.resources.length,
      resourceTypes: [...types]
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => a.type.localeCompare(b.type)),
      regions: [
        ...new Set(snapshot.resources.map((resource) => resource.location)),
      ].sort(),
      high: findings.filter(
        (f) => f.status === "finding" && f.severity === "high",
      ).length,
      medium: findings.filter(
        (f) => f.status === "finding" && f.severity === "medium",
      ).length,
      low: findings.filter(
        (f) => f.status === "finding" && f.severity === "low",
      ).length,
      info: findings.filter(
        (f) => f.status === "finding" && f.severity === "info",
      ).length,
      unknown: findings.filter((f) => f.status === "unknown").length,
    },
    coverage: {
      scope: scopeLabel(connection),
      inventoryCheckedAt: snapshot.checkedAt,
      inventoryExamined: snapshot.resources.length,
      detailsAttempted: snapshot.resources.length,
      detailsAvailable: snapshot.resources.length,
      detailsUnknown: findings.filter((f) => f.status === "unknown").length,
      unsupportedResources: 0,
      truncated: snapshot.coverage.truncated,
      limitations,
    },
  };
}
