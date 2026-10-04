# Cloudstead 0.1.0 release candidate

Delivered 29 September 2026; mission increment verified 30 September 2026; multi-cloud discovery increment verified 4 October 2026. Intended for supervised customer-hosted pilots. The source is in the private `absichai/cloudstead` repository; changes are integrated through reviewed pull requests targeting `dev`. No production branch or external cloud infrastructure was modified.

## Delivered

- Azure public-cloud connection scoped to a named resource group, read-only inventory validation, encrypted credentials and verified secret rotation.
- Three constrained agents: provisioning from supported blueprints, saved Terraform-compatible plan execution, and App Service monitoring/restart proposals.
- Native Terraform JSON resource configurations for resource groups, private storage accounts and virtual networks. OpenTofu 1.12.6 and AzureRM 4.50.0 are pinned.
- Owner approval bound to saved artifacts, expiry and one-time consumption. No deletion/replacement, shell/provisioners, arbitrary HCL or model-controlled execution.
- Durable state, uncertain-run lockout and offline reconciliation; incident deduplication, fresh metric evidence and restart cooldown.
- Owner/operator/viewer access, session revocation, audit export, optional BYO intent model, responsive UI and an isolated demonstration mode.
- Containerized customer deployment, onboarding guide/role downloads, bootstrap secrets, backup/restore instructions and a proposed pilot offer.

## Verified

61 backend, API, security, provider-contract and native-CLI tests pass without skips in the local environment. Lint, TypeScript, production build and dependency audit pass; npm audit reports no known vulnerabilities in the locked packages at verification time.

A real OpenTofu executable initialized the signed pinned AzureRM provider and validated all three blueprint resource types without creating cloud resources. The native saved-plan/apply test used the built-in local-only terraform_data resource. Azure REST tests use controlled responses; they do not prove a live customer connection.

Four automated browser scenarios cover Azure workflows, AWS/GCP sample audits, read-only controls, persistent partial-inventory warnings and resource requests, plan review/approval, simulated execution, inventory, incident/restart, JSON import/rejection, audit export, user creation/revocation and mobile navigation. Desktop 1505×1045 and mobile 390×844 were checked. The [visual verification ledger](design/verification.md) records concept comparison and intentional functional differences. The real app was also exercised in the Codex in-app browser.

The final Docker image built locally and started as UID1000 with a read-only root filesystem, dropped capabilities and a persistent mode-0700 data volume. Container restart preserved workspace and session data. The packaged onboarding downloads were verified. The local demo binds only `127.0.0.1:4310` and runs under Docker Compose with restart enabled.

Independent security review identified and resolved duplicate-scope connection races, stale queued restart approval, monitor-disable races and stale/incomplete metric samples. Regression tests exercise all four. A final review found no additional actionable blocker within the stated pilot scope; this is not a third-party security certification.

CI is defined in `.github/workflows/ci.yml`: Node24 checks, native OpenTofu test, Chromium browser workflow, dependency audit, container build and hardened runtime smoke. Current run results are available from the repository's Actions tab and attached pull request.

## Mission increment — 30 September 2026

- Mission-first Home, illustrated agents and persisted specialist handoffs; desktop/mobile acceptance covers audit, guided web-app draft, static review, saved plan and explicit simulated apply.
- Azure identity discovery lists accessible subscriptions/resource groups, labels incomplete enumeration and offers manual scope entry. Discovery credentials are not persisted; connecting a scope uses the existing encrypted credential store.
- Read-only, persisted audits cover selected security settings, governance tags, monitoring evidence and cost investigation limits. Observed risks appear before unknowns and passed checks. No compliance certification or invented savings.
- Linux B1 App Service plans and web apps support Node 22 and Python 3.12 for dev/test. Both generated configurations passed native validation against the pinned AzureRM provider. Existing PostgreSQL means metadata and an explicit authentication/network handoff; application code deployment remains separate.
- A downloadable GitHub/Azure DevOps static review kit checks supported Terraform JSON with policy sourced from the protected base branch. Its native Node 24 reviewer is exercised against accepted and rejected configuration. No external repository integration was activated.
- Independent review identified an audit false-pass during a first metric breach; corrected with a regression for pending, missing and non-finite readings. The existing owner approval, immutable plan and uncertain-run controls remain in force.
- Azure operator role template includes App Service operations. Its configuration-list permission can expose secrets on pre-existing apps; use a dedicated resource group. The template was not applied to Azure. Live acceptance must verify provider permissions, resource-name availability, real plan/apply and application/database handoffs.
- No database schema migration: missions and audit reports reuse the existing versioned JSON-record store. No new dependency was added.

## Multi-cloud discovery — 4 October 2026

- Scoped AWS EC2 instances/security groups and GCP Compute Engine instances/VPC firewall rules, with explicit read-only capability labels and encrypted owner-managed credentials.
- Reused connection, inventory, audit and illustrated team screens. Added provider-specific setup guides, sample sandboxes and credential replacement. Unsupported mission/run history is hidden on read-only Home views.
- Existing Azure/sandbox records and endpoints remain compatible. New connection variants and compute snapshots reuse the existing JSON records table; no SQL migration. Restore the pre-upgrade backup when rolling back to older binaries that do not understand these connection variants.
- Provider reads use explicit credentials and fixed destinations, bounded time/pages/resources/response sizes, account/project checks and minimal retained evidence. Partial refreshes stay visible; complete failures retain older data with an error and original observation time.
- All foreign mutation paths, including forged saved runs, monitors, incidents and mission exports, are rejected server-side. No AWS/GCP Terraform, deployment, restart, monitoring or autonomous remediation is implemented.
- Official AWS SDK signing/XML parsing and Google JWT/token/Compute handling are exercised with local transport doubles. These tests do not establish live IAM/API acceptance.
- ECC architecture, implementation and independent review were used. Review fixes include explicit partial-inventory warnings, avoiding green sync indicators after failures, and support for multi-digit GCP zones. The Home illustration remains unchanged.

## Remaining release gates

| Gate | Required evidence | Owner |
| --- | --- | --- |
| Live Azure acceptance | Customer-approved disposable subscription/group, scoped service principal, allowed spend; real discovery, create/plan/apply, monitoring and approved App Service restart | Customer Azure administrator + implementation operator |
| Live AWS/GCP read acceptance | Customer-approved dedicated read identity and account/region or project; real scope, permissions, inventory, partial denial and credential replacement | Customer cloud administrator + implementation operator |
| Production installation | Customer host/domain, HTTPS ingress, encrypted disk/backups, access policy, tested restore and deployment approval | Customer + implementation operator |
| Optional model provider | Customer endpoint/key/model and a live intent request if model interpretation is enabled | Customer |
| Commercial launch | Validate pilot price, agree support and contract; billing is manual | Product owner |

No customer account, domain, spending limit or production deployment authorization was supplied. These gates are not represented as passed. The running sandbox never makes cloud-provider calls; it cannot store live cloud credentials. No automated remediation or uptime SLA is claimed.
