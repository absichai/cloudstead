# Read-only cloud discovery and audit

Onboarding discovery authenticates the supplied service principal and lists subscriptions and resource groups returned to that identity. Credentials are not persisted by discovery, and the in-memory credential cache entry is released when it ends. Saving a selected group uses the existing connection flow.

A completed API enumeration means the list Azure returned was consumed. It does **not** establish subscription-wide visibility or permission to operate every listed resource. Each subscription records `resourceGroupsStatus`; a denied group list is `unavailable`, not a successful empty list. Counts are explicitly returned/observed counts. Known resource groups can still be connected manually when parent-scope enumeration is unavailable.

Lists are capped at 25 subscriptions, 200 groups per subscription, 500 groups total, 10 pages per list, 40 requests overall and 120 seconds. Every nextLink must retain the ARM origin, exact list path and pinned API version. Foreign hosts/providers/subscriptions, credentials in URLs, unexpected query fields and repeated pages stop enumeration with partial coverage. Responses are bounded to 8 MB. No Azure writes, IAM grants or provider registration occur.

## Audit evidence

Audits cover the selected connection's cached visible inventory, its local monitors and selected current ARM management properties. They examine at most 200 inventory resources and configuration details for at most 40 supported resources, using four read workers and a 120-second deadline. Reports preserve the inventory timestamp, checked timestamp, observed types/regions, individual evidence and explicit incomplete coverage.

| Check | Evidence | Limit |
| --- | --- | --- |
| Owner/environment tags | Cached inventory tag presence | Does not validate the named owner; tag values omitted |
| App Service transport | `httpsOnly` and configuration `minTlsVersion` | Does not probe the application endpoint |
| Storage transport/auth/network | HTTPS requirement, minimum TLS, blob-public-access permission, shared-key permission, public-network mode, firewall default | Does not read keys/data or prove a container is publicly readable |
| Key Vault recovery protection | `enableSoftDelete`, `enablePurgeProtection` | No secret/key/certificate data-plane access |
| Cloudstead monitoring | Local monitor enabled state, timestamp and last classification | External monitoring is not inspected |
| Cost | Explicitly unassessed | No billing/utilization reads, invented savings or compliance score |

Only exact scoped resource GETs are allowed. Returned ARM resource IDs must match the request. Only named boolean/enum fields enter audit evidence; app settings, connection strings, identities and arbitrary provider payloads are omitted. Denied, absent, malformed and unsupported properties remain unknown. A passed setting check is a narrow observation, not a security guarantee.

App Service configuration reads additionally require `Microsoft.Web/sites/config/read`; Key Vault protection reads require `Microsoft.KeyVault/vaults/read`. Missing read permissions do not cause automatic permission changes. The existing provisioning role intentionally does not grant every possible audit read. Review additions with the customer's administrator; no key-listing, vault secret or data-plane rights are needed.

Sandbox reports contain deterministic simulated configuration evidence, clearly labeled at report and finding level. They make no cloud-provider requests.

## Microsoft API references

- [Subscription enumeration, API 2022-12-01](https://learn.microsoft.com/en-us/rest/api/resources/subscriptions/list?view=rest-resources-2022-12-01).
- [Resource-group enumeration, API 2021-04-01](https://learn.microsoft.com/en-us/rest/api/resources/resource-groups/list?view=rest-resources-2021-04-01).
- [App Service configuration, API 2024-11-01](https://learn.microsoft.com/en-us/rest/api/appservice/web-apps/get-configuration?view=rest-appservice-2024-11-01).
- [Storage account GET](https://learn.microsoft.com/en-us/rest/api/storagerp/storage-accounts/get-properties) and [the pinned 2023-05-01 property contract](https://learn.microsoft.com/en-us/azure/templates/microsoft.storage/2023-05-01/storageaccounts).
- [Key Vault management GET, API 2024-11-01](https://learn.microsoft.com/en-us/rest/api/keyvault/keyvault/vaults/get?view=rest-keyvault-keyvault-2024-11-01) and [soft-delete/purge-protection behavior](https://learn.microsoft.com/en-us/azure/key-vault/general/soft-delete-overview).

These contracts were checked against Microsoft documentation. Live customer Azure permission and API acceptance remain a separate release check.

## AWS and Google Cloud compute audits

Foreign connections reuse the same inventory and assessment screens, but use dedicated read adapters. AWS is scoped to one verified account and public-cloud region, with EC2 instances and security groups. Google Cloud is scoped to one project, with Compute Engine instances and VPC firewall rules. A completed result means only that these supported lists were consumed; it is not proof of full estate access.

Assessments inspect owner/environment tags or labels, observed VM public-address assignment and broad ingress configuration. Recommendations require the customer's existing change process. No findings create changes, deployments or monitors on these providers. A public address or permissive rule does not establish effective end-to-end exposure: routing, attachment, priorities, firewall policies, application behavior and IAM are not comprehensively evaluated.

Scans are bounded to 120 seconds, 20 pages and 2,000 resources per service. Partial list results, denied services and truncation are recorded explicitly. Completely failed refreshes retain previous saved evidence and report an error. Successful credential replacement is serialized against refreshes so older reads cannot overwrite replacement results. Native SDK errors and raw response payloads are not returned or persisted as evidence.

Credentials are explicit and provider-specific. AWS supports session credentials; an expired session requires owner replacement. Google Cloud accepts only selected service-account email/private-key fields, with fixed authentication and API destinations. No arbitrary credential file, host command, endpoint, token URI or default-host identity fallback is accepted. See [AWS setup](AWS-SETUP.md) and [Google Cloud setup](GCP-SETUP.md).
