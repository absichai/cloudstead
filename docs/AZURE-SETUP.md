# Azure connection setup

Use a dedicated Microsoft Entra application/service principal for each customer installation. Azure public cloud only. Do not connect an Owner or Contributor credential and assume the application alone provides least privilege.

## First value: start with read access

Prepare a dedicated Entra identity through the customer's approved process. Cloudstead does not grant itself Azure permissions. An identity with Azure's Reader role at the scopes the customer wants assessed can discover visible subscriptions/groups and inspect supported configuration flags. A resource-group-only identity may be unable to enumerate subscriptions/groups; use **Enter a known scope manually** instead. Missing evidence remains unknown rather than passing an audit.

In Connections, enter tenant ID, application/client ID and secret, or paste the existing Azure CLI credential JSON locally into the form. Choose a returned subscription and group. Verification reads the selected scope before saving the encrypted credentials, then the first audit starts. Discovery credentials are not retained when the scope selection is cancelled. Azure administration/consent and permission propagation can exceed five minutes; the five-minute experience is an onboarding target, not an SLA.

Use Reader for initial assessment. Do not expand permissions merely to inspect a demo. An administrator can later grant the dedicated group's deployment role before an owner approves live execution. Read-only discovery does not prove write permission.

## Existing resource group: provisioning pilot

1. The customer's Azure administrator chooses or creates a dedicated resource group and registers `Microsoft.Storage`, `Microsoft.Network` and `Microsoft.Web` at subscription scope. Cloudstead does not register providers automatically.
2. Create a single-tenant application registration and service principal in the customer's tenant. Generate a client secret through the customer's approved process; record its expiration and store it in their secret manager. Do not paste it into shell history or support tickets.
3. Replace the two placeholders in `scripts/azure-role.json`. Create that custom role and assign it to the service principal **at the selected resource group only**. The role grants specific management reads, resource-group/storage/network/App Service writes and restart; no deletes, storage-key listing, role assignment or data-plane permissions. **AzureRM reads App Service configuration and publishing credentials via `Microsoft.Web/sites/config/list/action`, even with basic publishing disabled. This permission can expose existing application secrets: assign it only to a dedicated group and protect the full state/plan volume.**
4. Grant subscription metadata reads separately if required by AzureRM initialization: `Microsoft.Resources/subscriptions/read`, `Microsoft.Resources/subscriptions/providers/read` and `Microsoft.Resources/subscriptions/locations/read`. Define a separate metadata-only custom role assigned at subscription scope. Do not assign the resource-writing role at subscription scope.
5. Sign in as Cloudstead owner, open Connections and discover accessible scopes from tenant ID, application/client ID and secret, then select a subscription/group; the manual fallback accepts an exact known scope. Verification validates inventory access before saving the connection.

An Azure administrator can register the custom role after replacing placeholders:

```sh
az role definition create --role-definition scripts/azure-role.json
az role assignment create \
  --assignee-object-id SERVICE_PRINCIPAL_OBJECT_ID \
  --assignee-principal-type ServicePrincipal \
  --role "Cloudstead Scoped Operator" \
  --scope /subscriptions/SUBSCRIPTION_ID/resourceGroups/RESOURCE_GROUP
```

These are customer setup operations, not commands executed during development. Use the service-principal object ID for the role assignment, and the application/client ID in Cloudstead. Azure permissions may take time to propagate. The provided role is a deliberately narrow starting policy and requires sandbox acceptance against the customer's Azure policies and provider behavior.

## Creating a resource group through the agent

Creating a new group requires permission before that group exists. The default scoped assignment above cannot create a different group. The simplest onboarding is for the Azure administrator to create the group first and start with storage/network blueprints.

If testing the resource-group blueprint, use a dedicated test subscription and a temporary separate identity with subscription metadata reads and `Microsoft.Resources/subscriptions/resourceGroups/write` at subscription scope. That permission can create any group in the subscription; the app narrows requests to the configured name but does not change Azure's permission scope. After the named group exists, remove that broad assignment and grant the normal group-scoped role. Never use this bootstrap identity for production operations without the customer's explicit decision.

Existing unmanaged resource groups are not automatically imported into Terraform state. Do not submit a resource-group creation blueprint for an existing group; provision storage/network into it instead. Imports and state migration require a separate operator-led workflow.

## Provisioning and network limits

Supported storage uses Standard StorageV2, HTTPS, TLS 1.2, disabled anonymous blob access, disabled shared keys and disabled public networking. The provider's storage data-plane probes are disabled; Cloudstead provisions the management resource only. This release does not create private endpoints, subnet integrations or DNS. The customer's network team must provide private connectivity before application data can be accessed. No blob/queue/file data permissions are granted.

Virtual-network blueprints create a network with address space, not subnets, gateways, peerings or connectivity. Choose ranges consistent with the customer's network plan; the default blueprint uses `10.40.0.0/16`. Export and adjust supported JSON to change address space before approval.

## Guided web-app mission

The Architect generates `azurerm_service_plan` (Linux B1, one worker) and `azurerm_linux_web_app` (Node 22 or Python 3.12) in the existing connected group. HTTPS, TLS 1.2, disabled FTP/basic publishing and system-assigned identity are enforced by the Reviewer and saved-plan validation. The endpoint is intentionally public. This is a dev/test hosting baseline, not a production landing zone, high-availability topology or application-authentication system.

The optional existing PostgreSQL choice only sets non-secret host/name/auth metadata. An administrator must authorize the new managed identity in the database, supply network connectivity and ensure application code requests tokens. No database is created or connectivity claimed. No password, connection string or application secret belongs in the guided input.

The pinned provider also checks global app-name availability through a subscription-scoped ARM endpoint. Verify provider initialization/name-check access in the live pilot; do not grant subscription-wide Contributor or invent an RBAC action to bypass a failure. Microsoft.Web must already be registered. Cloudstead refuses provider auto-registration.

## Customer acceptance before live release

Use a disposable scoped group and an approved cost budget. Validate access discovery, partial-scope behavior and the evidence audit; create a small dev/test web-app mission with both runtime choices, test state retention and provider reads, then validate the team’s application deployment handoff; create a small private storage account and virtual network via reviewed plans; review a harmless tag update; confirm out-of-scope and destructive requests fail; exercise monitoring and an explicitly approved restart on a disposable App Service; test secret expiry and restore from backup. Azure resource charges are the customer's responsibility. Cloudstead's plan review does not provide a cost estimate.

References: [Service-principal authentication](https://learn.microsoft.com/en-us/azure/developer/terraform/authenticate/authenticate-to-azure-with-service-principle), [custom roles](https://learn.microsoft.com/en-us/azure/role-based-access-control/custom-roles), [Azure resource permissions](https://learn.microsoft.com/en-us/azure/role-based-access-control/permissions/management-and-governance), [AzureRM 4.50.0 storage](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.50.0/website/docs/r/storage_account.html.markdown).

Web-app references: [AzureRM Linux web app](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.50.0/website/docs/r/linux_web_app.html.markdown), [App Service RBAC operations](https://learn.microsoft.com/en-us/azure/role-based-access-control/permissions/web-and-mobile), [name availability](https://learn.microsoft.com/en-us/rest/api/appservice/check-name-availability/check-name-availability).
