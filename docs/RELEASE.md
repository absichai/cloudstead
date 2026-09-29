# Cloudstead 0.1.0 release candidate

Delivered 29 September 2026. Intended for supervised customer-hosted pilots. The source is in the private `absichai/cloudstead` repository; pull request #1 targets `dev`. No production branch or external cloud infrastructure was modified.

## Delivered

- Azure public-cloud connection scoped to a named resource group, read-only inventory validation, encrypted credentials and verified secret rotation.
- Three constrained agents: provisioning from supported blueprints, saved Terraform-compatible plan execution, and App Service monitoring/restart proposals.
- Native Terraform JSON resource configurations for resource groups, private storage accounts and virtual networks. OpenTofu 1.12.6 and AzureRM 4.50.0 are pinned.
- Owner approval bound to saved artifacts, expiry and one-time consumption. No deletion/replacement, shell/provisioners, arbitrary HCL or model-controlled execution.
- Durable state, uncertain-run lockout and offline reconciliation; incident deduplication, fresh metric evidence and restart cooldown.
- Owner/operator/viewer access, session revocation, audit export, optional BYO intent model, responsive UI and an isolated demonstration mode.
- Containerized customer deployment, onboarding guide/role downloads, bootstrap secrets, backup/restore instructions and a proposed pilot offer.

## Verified

24 backend, API, security, provider-contract and native-CLI tests pass without skips in the local environment. Lint, TypeScript, production build and dependency audit pass; npm audit reports no known vulnerabilities in the locked packages at verification time.

A real OpenTofu executable initialized the signed pinned AzureRM provider and validated all three blueprint resource types without creating cloud resources. The native saved-plan/apply test used the built-in local-only terraform_data resource. Azure REST tests use controlled responses; they do not prove a live customer connection.

The automated browser flow covers resource requests, plan review/approval, simulated execution, inventory, incident/restart, JSON import/rejection, audit export, user creation/revocation and mobile navigation. Desktop 1505×1045 and mobile 390×844 were checked. The [visual verification ledger](design/verification.md) records concept comparison and intentional functional differences. The real app was also exercised in the Codex in-app browser.

The final Docker image built locally and started as UID1000 with a read-only root filesystem, dropped capabilities and a persistent mode-0700 data volume. Container restart preserved workspace and session data. The packaged onboarding downloads were verified. The local demo binds only `127.0.0.1:4310` and runs under Docker Compose with restart enabled.

Independent security review identified and resolved duplicate-scope connection races, stale queued restart approval, monitor-disable races and stale/incomplete metric samples. Regression tests exercise all four. A final review found no additional actionable blocker within the stated pilot scope; this is not a third-party security certification.

CI is defined in `.github/workflows/ci.yml`: Node24 checks, native OpenTofu test, Chromium browser workflow, dependency audit, container build and hardened runtime smoke. Current run results are available from the repository's Actions tab and attached pull request.

## Remaining release gates

| Gate | Required evidence | Owner |
| --- | --- | --- |
| Live Azure acceptance | Customer-approved disposable subscription/group, scoped service principal, allowed spend; real discovery, create/plan/apply, monitoring and approved App Service restart | Customer Azure administrator + implementation operator |
| Production installation | Customer host/domain, HTTPS ingress, encrypted disk/backups, access policy, tested restore and deployment approval | Customer + implementation operator |
| Optional model provider | Customer endpoint/key/model and a live intent request if model interpretation is enabled | Customer |
| Commercial launch | Validate pilot price, agree support and contract; billing is manual | Product owner |

No customer account, domain, spending limit or production deployment authorization was supplied. These gates are not represented as passed. The running sandbox never makes Azure calls; it cannot store live Azure credentials. No automated remediation or uptime SLA is claimed.
