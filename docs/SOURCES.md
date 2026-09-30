# Provider and implementation references

Verified during implementation on 29 September 2026. These establish API contracts; they are not proof of a successful deployment into a customer account.

- [Azure resource inventory REST API](https://learn.microsoft.com/en-us/rest/api/resources/resources/list?view=rest-resources-2021-04-01): management-plane resource discovery, API version 2021-04-01.
- [Azure ClientSecretCredential](https://learn.microsoft.com/en-us/javascript/api/@azure/identity/clientsecretcredential?view=azure-node-latest): official Azure Identity SDK client-credential authentication.
- [Azure Monitor metrics](https://learn.microsoft.com/en-us/rest/api/monitor/metrics/list?view=rest-monitor-2023-10-01): HTTP 5xx measurements in complete, timestamp-validated windows.
- [App Service restart](https://learn.microsoft.com/en-us/rest/api/appservice/web-apps/restart?view=rest-appservice-2024-11-01): scoped management-plane restart operation.
- [Saved Terraform plans](https://developer.hashicorp.com/terraform/cli/commands/plan): save an actual plan, review, then apply that exact artifact.
- [Sensitive Terraform data](https://developer.hashicorp.com/terraform/language/manage-sensitive-data): state and binary plans can contain secrets even when output is redacted. The complete persistent volume needs disk encryption and protected backups.
- [OpenTofu v1.12.6](https://github.com/opentofu/opentofu/releases/tag/v1.12.6): pinned Terraform-compatible execution engine; native binary verified against the published SHA-256 checksum.
- [AzureRM v4.50.0 storage resource](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.50.0/website/docs/r/storage_account.html.markdown): pinned provider configuration validated locally with the real provider schema.

## Mission increment, 30 September 2026

- [Brainboard product positioning](https://www.brainboard.co/): reviewed to distinguish mission-led onboarding from a visual Terraform canvas; no competitor claims determine implementation correctness.
- [AzureRM 4.50.0 Linux web app](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.50.0/website/docs/r/linux_web_app.html.markdown) and [service plan](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.50.0/website/docs/r/service_plan.html.markdown): actual pinned provider validation passed both supported runtimes without Azure credentials.
- [App Service permission operations](https://learn.microsoft.com/en-us/azure/role-based-access-control/permissions/web-and-mobile): scoped management/configuration permissions; configuration listing can expose secrets and must remain scoped.
- [Node native TypeScript support](https://nodejs.org/api/typescript.html): Node 24 review kit executes typed sources without package installation; type-only imports are explicitly marked.
