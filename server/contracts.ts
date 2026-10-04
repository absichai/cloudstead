export type Role = "owner" | "operator" | "viewer";
export type User = { id: string; email: string; role: Role };
export type AzureConnection = {
  id: string;
  name: string;
  mode: "sandbox" | "azure";
  tenantId: string;
  subscriptionId: string;
  clientId: string;
  resourceGroup: string;
  createdAt: string;
  lastSync: string | null;
  error: string | null;
};
export type ComputeConnectionBase = {
  id: string;
  name: string;
  simulated: boolean;
  createdAt: string;
  lastSync: string | null;
  error: string | null;
};
export type AwsConnection = ComputeConnectionBase & {
  mode: "aws";
  accountId: string;
  region: string;
};
export type GcpConnection = ComputeConnectionBase & {
  mode: "gcp";
  projectId: string;
};
export type ComputeConnection = AwsConnection | GcpConnection;
export type Connection = AzureConnection | ComputeConnection;
export type ComputeCredentials =
  | {
      provider: "aws";
      accessKeyId: string;
      secretAccessKey: string;
      sessionToken?: string;
    }
  | { provider: "gcp"; clientEmail: string; privateKey: string };
export type ComputeSnapshot = {
  resources: CloudResource[];
  findings: import("./discovery.js").DiscoveryFinding[];
  checkedAt: string;
  coverage: {
    status: "complete" | "partial";
    services: Array<{
      name: string;
      status: "complete" | "partial" | "unavailable";
      count: number;
    }>;
    warnings: string[];
    truncated: boolean;
  };
};
export interface ComputeAPI {
  scan(
    connection: ComputeConnection,
    credentials: ComputeCredentials,
  ): Promise<ComputeSnapshot>;
}
export type Credentials = {
  tenantId: string;
  subscriptionId: string;
  clientId: string;
  clientSecret: string;
  resourceGroup: string;
};
export type CloudResource = {
  id: string;
  name: string;
  type: string;
  location: string;
  resourceGroup: string;
  tags: Record<string, string>;
};
export type RunStatus =
  | "queued"
  | "planning"
  | "awaiting_approval"
  | "applying"
  | "succeeded"
  | "failed"
  | "rejected"
  | "blocked"
  | "uncertain";
export type Change = {
  address: string;
  actions: string[];
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};
export type TerraformConfig = {
  resource: Record<string, Record<string, Record<string, unknown>>>;
};
export type Run = {
  missionId?: string;
  id: string;
  connectionId: string;
  title: string;
  kind: "terraform" | "restart";
  agent: string;
  status: RunStatus;
  config: TerraformConfig | null;
  changes: Change[];
  summary: string;
  planHash: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  requestedBy: string;
  approvedBy: string | null;
  resourceId: string | null;
  incidentId: string | null;
  error: string | null;
};
export type Monitor = {
  id: string;
  connectionId: string;
  name: string;
  resourceId: string;
  metric: "Http5xx";
  threshold: number;
  consecutive: number;
  breaches: number;
  status: "unknown" | "healthy" | "alerting";
  lastChecked: string | null;
  lastValue: number | null;
  error: string | null;
  enabled: boolean;
};
export type Incident = {
  id: string;
  monitorId: string;
  connectionId: string;
  title: string;
  status: "open" | "resolved";
  evidence: string;
  createdAt: string;
  resolvedAt: string | null;
  runId: string | null;
};
export type AuditEvent = {
  id: number;
  actor: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
};
