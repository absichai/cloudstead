# Cloudstead release specification

Customer-hosted Azure infrastructure control plane for small platform teams and managed service providers. One installation per customer; no shared cross-customer trust boundary. Sell onboarding and a software/support subscription; payment collection is manual for the first pilots. Name is a working product name, no trademark claim.

## Decisions and scope
- React + Vite + TypeScript, Fastify API, SQLite on durable local storage, one API process. Node 24 LTS container. English strings centralized for future locales.
- Owner bootstrap from environment, password login with scrypt, signed opaque HttpOnly sessions, CSRF origin checks, roles owner/operator/viewer. Owner manages users and credentials; operator proposes and runs plans; owner approves changes; viewer reads.
- Customer Azure application credentials encrypted at rest using AES-256-GCM and a deployment key. No server-side use of workstation Azure CLI credentials. Validate subscription and resource-group scope with read-only discovery. Grant Reader for discovery; tightly scoped custom role for changes.
- Three typed agents: provisioner (resource-group, private storage, virtual network blueprints), Terraform operator (restricted Azure Terraform JSON upload/plan/approve/apply), watch agent (App Service Azure Monitor metrics, incidents, propose restart). No arbitrary shell or unrestricted model execution.
- Optional BYO OpenAI-compatible intent model configured by deployment env. Model receives the user's request only, never credentials or inventory by default. Typed output is validated, then enters the same policy and approval path. Rule-guided agent actions work without paid AI.
- Terraform JSON is native .tf.json syntax. The first release accepts resource definitions only for supported Azure resource types with no provisioners, modules, data sources, functions, provider overrides, backend overrides, or arbitrary executable HCL. Export the complete JSON config for use with normal Terraform. Explain the supported subset in UI and docs.
- Real Terraform binary init/validate/plan/show/apply. Never shell interpolation. Saved binary plan digest, state revision, immutable request, expiring approval, per-connection durable lock, no destroy or replacement changes. Plans/states are sensitive local artifacts, never served as raw JSON or committed.
- Monitoring polls Azure management APIs only. Consecutive threshold breaches create a deduplicated incident. Restart proposals require owner approval; one action per incident, cooldown, rate limits, result verification, no blind retries on uncertain outcomes.
- Durable jobs persisted in SQLite; startup marks interrupted mutations as uncertain and requires inspection, never retries an apply automatically. Audit log is append-only through application APIs (not claimed tamper-proof).
- A clearly labeled isolated sandbox connection enables full sales-demo flow with simulated resources/plans/monitoring; never disguise demo as cloud evidence.
- Polished responsive dashboard: Overview, Agents, Resources, Terraform runs, Monitoring, Connections, Audit, Settings. Real filters, forms, errors, empty states and running states.
- Docker packaging, backup/restore runbook, least privilege Azure setup script, CI lint/typecheck/tests/build/audit, executable smoke test and screenshots.

## Mission extension (30 September 2026)
The Home entry point now offers cloud audit, guided web-app architecture and Terraform review. Read-only subscription/group enumeration assists onboarding; execution remains resource-group scoped. Service plans and Linux web apps join the original three supported resource types. Specialist handoffs, restrictions and the portable DevOps review kit are specified in [MISSIONS.md](MISSIONS.md) and [DISCOVERY.md](DISCOVERY.md).

## Vertical delivery
1. Authenticate, discover connection, inventory and audit.
2. Agent request -> proposed Terraform config -> queued plan -> review -> approve -> saved-plan apply.
3. Monitor -> incident -> approved restart -> verification.
4. Responsive UI, deployment packaging, security review and browser acceptance.

## Release truth
No external cloud resource is provisioned during development. No customer subscription, live Azure credential, public hostname or production approval was provided. Validate provider contracts with official documentation and test doubles, actual Terraform CLI locally, sandbox end-to-end, and Docker build/start. Report live cloud acceptance and production deployment as remaining gates if unavailable.
