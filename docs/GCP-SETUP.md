# Google Cloud read-only compute connection

Cloudstead reads **Compute Engine instances and VPC firewall rules in one project**. Instances without labels are included. It cannot provision, restart, monitor or modify Google Cloud resources. Other services, billing, effective IAM and hierarchical/network firewall policies are outside coverage.

## Dedicated read identity

A Google Cloud administrator enables the Compute Engine API for the project and creates a dedicated service account. Grant a project custom role containing only:

```yaml
title: Cloudstead Compute Inventory
description: Read instances and VPC firewall rules for Cloudstead
stage: GA
includedPermissions:
  - compute.instances.list
  - compute.firewalls.list
```

Grant the role on the selected project to the dedicated service account. Creating the role/account and enabling APIs are administrator setup actions; Cloudstead performs none of them. Organization policies and permission restrictions still apply. Owner, Editor, Compute Admin, service-account key administration, and VM/data-plane access are not required by the running application.

Google recommends attached identities or Workload Identity Federation over user-managed keys where feasible. **This release supports only an explicit service-account email and RSA PKCS#8 private key**, supplied to the official Google JWT library with the Compute read-only OAuth scope. It does not accept arbitrary credential JSON, token URLs, local file paths, executable credential sources, delegated users or the host's Application Default Credentials. Keyless federation is not implemented. If your organization forbids service-account keys, this connection method is unavailable; do not weaken the organization policy solely for this release.

## Connect and rotate

1. In a **private live installation**, choose Connections → Google Cloud.
2. Enter one project ID, the dedicated service-account email and its private key. Supply only the `client_email` and `private_key` fields through the intended form, never through chat or a source file.
3. Cloudstead exchanges a signed JWT at Google's fixed token endpoint and reads the chosen project's compute lists. Returned resource links must match that project. Successful access to an empty list is valid; the service account may belong to another project when explicitly granted the target role.
4. Only a verified read stores the encrypted connection. Both services unreadable causes failure; one readable service produces an explicitly partial inventory.
5. For key rotation, create the replacement through your normal administrator procedure and use credential replacement in Connections. Cloudstead verifies it before replacing stored material. Then revoke the old key in Google Cloud after confirming the new connection works. Cloudstead does not create or delete keys.

RSA keys must be at least 2048 bits. Credentials are encrypted with AES-GCM and bound to the connection ID in the customer installation. JWT clients and access tokens exist only for the current scan; there is no application token/credential cache. Preserve the installation encryption key separately from backups. Public demos reject credentials and show simulated inventory.

## Evidence and limits

Compute reads request only selected resource fields, excluding VM custom metadata. Only owner/environment labels are retained. VPC firewall resources do not provide these ownership labels, so Cloudstead does not invent missing-label findings for them.

Reports flag observed external address assignment and explicit active ingress allow rules whose sources contain `0.0.0.0/0` or `::/0`. These are configuration observations: effective rule priority, target attachment, hierarchical policies, routing and reachability are not evaluated. Implicit/default source ranges, missing properties and unsupported configurations are not reported as passing security checks.

Each service is limited to 20 pages/2,000 resources, responses to 8 MB, and scans to 120 seconds. Aggregated instance reads request partial success; unreachable zones, denied services, malformed records and pagination limits remain explicit. A complete refresh failure preserves the prior snapshot and timestamp. Other projects are never enumerated.

## References and validation

- [instances.aggregatedList](https://docs.cloud.google.com/compute/docs/reference/rest/v1/instances/aggregatedList)
- [firewalls.list](https://docs.cloud.google.com/compute/docs/reference/rest/v1/firewalls/list)
- [Service-account key best practices](https://docs.cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys)
- [Credential configuration security](https://docs.cloud.google.com/docs/authentication/client-libraries)
- [Regions and zones](https://docs.cloud.google.com/compute/docs/regions-zones)

Automated tests exercise the official JWT exchange with local HTTP doubles, field selection, scope rejection, partial reads and limits. These tests are not live Google Cloud project acceptance.
