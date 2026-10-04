import type { Connection } from "../server/contracts";
import { isSimulated, providerName } from "../server/providers";

export const cloud = {
  connect: "Connect a cloud",
  chooseProvider: "Choose your cloud",
  provider: "Cloud provider",
  providers: { azure: "Azure", aws: "AWS", gcp: "Google Cloud" },
  readOnly: "Read-only",
  lastObserved: "Inventory observed",
  retainedInventory:
    "Shown resources may be incomplete or retained from an earlier read. Review assessment coverage before drawing conclusions.",
  azureOnly: "Azure only",
  azureOnlyHint: "Available with an Azure connection.",
  readOnlyHint:
    "This connection supports inventory and scoped audits. Provisioning, Terraform and monitoring require an Azure connection.",
  scope: "Scope",
  accountId: "AWS account ID",
  region: "AWS region",
  accessKeyId: "Access key ID",
  secretAccessKey: "Secret access key",
  sessionToken: "Session token (optional)",
  projectId: "Google Cloud project ID",
  clientEmail: "Service account email",
  privateKey: "Service account private key (PEM)",
  connectAws: "Connect AWS",
  connectGcp: "Connect Google Cloud",
  awsScope: "EC2 instances and security groups in one account and region.",
  gcpScope: "Compute Engine instances and VPC firewall rules in one project.",
  azureScope: "Resource-group inventory, audits and approved operations.",
  credentialsHint:
    "Use a dedicated read-only identity. Credentials are encrypted in your private installation and are not saved in browser storage.",
  demoBlocked:
    "Real cloud credentials are disabled in this demo. Add a simulated sandbox to explore this provider.",
  simulated: "Simulated sandbox",
  sampleHint:
    "Sample resources and findings only. No cloud account is contacted and no resources are created.",
  reportSample: "Sandbox assessment · simulated configuration evidence",
  auditScope: "Connected scope only",
  reportBoundary:
    "This assessment covers accessible resources in the provider services and scope shown here. It does not establish complete cloud coverage, effective access, compliance or cost savings.",
  rotateHint:
    "Replace this connection’s read-only credentials. The same account or project is verified before saving.",
  setup: "Read-only setup guides",
  setupHint:
    "Prepare a dedicated identity and review the exact services and permissions covered before connecting.",
  auditBody: "Find configuration risks and gaps in your connected cloud scope.",
};
export function connectionLabel(connection: Connection) {
  return `${providerName(connection)}${isSimulated(connection) ? ` · ${cloud.simulated}` : ""}${connection.mode === "aws" || connection.mode === "gcp" ? ` · ${cloud.readOnly}` : ""}`;
}
