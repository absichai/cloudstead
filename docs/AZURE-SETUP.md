# Azure connection setup

Use a dedicated Microsoft Entra application/service principal for each customer installation. Azure public cloud only. Do not connect an Owner or Contributor credential and assume the application alone provides least privilege.

## Existing resource group: recommended pilot

1. The customer's Azure administrator chooses or creates a dedicated resource group and registers `Microsoft.Storage`, `Microsoft.Network` and `Microsoft.Web` at subscription scope. Cloudstead does not register providers automatically.
2. Create a single-tenant application registration and service principal in the customer's tenant. Generate a client secret through the customer's approved process; record its expiration and store it in their secret manager. Do not paste it into shell history or support tickets.
3. Replace the two placeholders in `scripts/azure-role.json`. Create that custom role and assign it to the service principal **at the selected resource group only**. The role grants specific management reads, resource-group/storage/network writes and App Service restart; no deletes, key listing, role assignment or data-plane permissions.
4. Grant subscription metadata reads separately if required by AzureRM initialization: `Microsoft.Resources/subscriptions/read`, `Microsoft.Resources/subscriptions/providers/read` and `Microsoft.Resources/subscriptions/locations/read`. Define a separate metadata-only custom role assigned at subscription scope. Do not assign the resource-writing role at subscription scope.
5. Sign in as Cloudstead owner, open Connections and enter tenant ID, subscription ID, application/client ID, client secret and the exact resource-group name. Discovery validates access before saving the connection.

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

## Customer acceptance before live release

Use a disposable scoped group and an approved cost budget. Validate connection discovery; create a small private storage account and virtual network via reviewed plans; review a harmless tag update; confirm out-of-scope and destructive requests fail; exercise monitoring and an explicitly approved restart on a disposable App Service; test secret expiry and restore from backup. Azure resource charges are the customer's responsibility. Cloudstead's plan review does not provide a cost estimate.

References: [Service-principal authentication](https://learn.microsoft.com/en-us/azure/developer/terraform/authenticate/authenticate-to-azure-with-service-principle), [custom roles](https://learn.microsoft.com/en-us/azure/role-based-access-control/custom-roles), [Azure resource permissions](https://learn.microsoft.com/en-us/azure/role-based-access-control/permissions/management-and-governance), [AzureRM 4.50.0 storage](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.50.0/website/docs/r/storage_account.html.markdown).
