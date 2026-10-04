# UI API contract
All endpoints same-origin /api. JSON input/output. Errors {error:string}. Auth cookie HttpOnly; browser credentials same-origin. Mutations require exact Origin header (browser supplies). Connection secrets never returned. Timestamps ISO8601.
GET /api/session -> {user: User|null, demoAvailable:boolean, modelConfigured:boolean, workspaceName:string}
POST /api/login {email,password} -> {user}; POST /api/logout {} -> {ok:true}
POST /api/demo-login {} -> {user} ONLY env DEMO_MODE=true; role owner and isolated local database; all live provider connections/credentials blocked in demo deployment.
GET /api/overview -> {connections:Connection[], resources:CloudResource[], runs:Run[], monitors:Monitor[], incidents:Incident[], audit:AuditEvent[], user:User, modelConfigured:boolean, workspaceName:string}
GET /api/connections -> Connection[]
POST /api/connections {name,tenantId,subscriptionId,clientId,clientSecret,resourceGroup} -> Connection (owner; verifies scoped Azure read access)
POST /api/connections/sandbox {name?,provider?:'azure'|'aws'|'gcp'} -> Connection (owner)
POST /api/connections/:id/sync {} -> {resources:CloudResource[]}
GET /api/resources?connectionId=... -> CloudResource[]
GET /api/runs -> Run[]
POST /api/agent {connectionId,prompt,blueprint?:'resource-group'|'storage'|'network',name?:string,location?:string} -> {run:Run|null,message:string}; guided blueprint bypasses model. Prompt 'review resources' syncs inventory no run.
POST /api/runs {connectionId,title,config:TerraformConfig} -> Run (queued; asynchronous plan)
GET /api/runs/:id -> Run
POST /api/runs/:id/approve {planHash:string} -> Run (owner; async apply/restart)
POST /api/runs/:id/reject {} -> Run (owner)
GET /api/runs/:id/config -> native .tf.json downloadable JSON (authenticated; full sanitized config, server provider added)
GET /api/monitors -> Monitor[]
POST /api/monitors {connectionId,name,resourceId,threshold,consecutive} -> Monitor
POST /api/monitors/:id/check {} -> Monitor
POST /api/monitors/:id/toggle {enabled:boolean} -> Monitor
POST /api/monitors/:id/simulate {} -> Monitor (sandbox only; generates consecutive sample breach + incident)
GET /api/incidents -> Incident[]
POST /api/incidents/:id/restart {} -> Run (operator or owner; proposal requires approval)
GET /api/audit -> AuditEvent[]
GET /api/users -> User[] (owner)
POST /api/users {email,password,role:'owner'|'operator'|'viewer'} -> User (owner; password >= 12 chars)
POST /api/password {currentPassword,newPassword} -> {ok:true}
GET /api/health -> {status:'ok'} public minimal health endpoint
Roles: viewer read-only; operator requests/plans/monitoring; owner approvals/connections/users. UI uses shared types at ../server/contracts.ts. Poll overview every 3 seconds while jobs active; interval 15 seconds otherwise. Sandbox is explicitly labeled and uses simulated cloud actions. No fake Azure success. Actual counts derived from API data, not concept screenshot.
POST /api/connections/:id/credentials {clientSecret:string} -> Connection (owner; verified read before encrypted replacement; no active or uncertain run)
POST /api/users/:id/revoke {} -> {ok:true} (owner; cannot revoke self; all target sessions removed immediately)

## Discovery and missions

- `POST /api/discovery/azure` (owner, disabled in demo): tenant/client/secret → bounded accessible subscription/group lists. Credentials are ephemeral until the selected scope is saved through the existing connection endpoint. No IAM mutations.
- `POST /api/connections/:id/discovery` (owner/operator): sync inventory and persist a readonly evidence report. At most two installation-wide audits, one per connection. `GET` (authenticated) returns latest report/null; incomplete reads remain unknown.
- `POST /api/missions/webapp` (owner/operator): connectionId, name, environment (`dev|test`), location, runtime (`node22|python312`), owner, database (`none|existing-postgres`), optional databaseHost/databaseName → persisted Architect/Reviewer result. Does not call Terraform or mutate Azure.
- `POST /api/missions/review` (owner/operator): connectionId, title, resource-only config → persisted static review. Rejected input is not retained/exported.
- `GET /api/missions?connectionId=UUID` and `GET /api/missions/:id`: authenticated history (latest 100) and result.
- `POST /api/missions/:id/plan` (owner/operator): creates one run per mission through the existing queue; repeated calls return the same run. A changed successful managed-configuration baseline requires a fresh mission. Owner approval remains a separate action.
- `GET /api/missions/:id/config` and `/api/missions/:id/devops`: authenticated safe resource-only JSON or a JSON package of source/CI files. No cloud secrets or Terraform state are exported.

Reports and missions use new collections in the existing generic records table; no SQL schema migration is required. Run records may include optional missionId; old records remain valid.

## AWS and Google Cloud read-only connections

Connection is now a discriminated union. Existing `mode: azure|sandbox` Azure records remain valid. AWS records use `mode: aws`, `accountId`, `region`, `simulated`; Google Cloud records use `mode: gcp`, `projectId`, `simulated`. Shared fields are `id`, `name`, `createdAt`, `lastSync`, `error`. Foreign records have no fake Azure identifiers.

- `POST /api/connections/aws`: owner-only scoped connection with `{name, accountId, region, accessKeyId, secretAccessKey, sessionToken?}`. Verifies caller account and bounded EC2 reads before saving.
- `POST /api/connections/gcp`: owner-only scoped connection with `{name, projectId, clientEmail, privateKey}`. Reads only the named project's Compute API.
- `POST /api/connections/:id/cloud-credentials`: owner-only replacement using `{accessKeyId, secretAccessKey, sessionToken?}` or `{clientEmail, privateKey}` after a successful scope read. Failed validation leaves old credentials and evidence intact.
- `GET /api/setup/aws` and `/api/setup/gcp`: authenticated setup guide downloads.
- Existing `/sync`, `/resources` and `/discovery` routes handle all providers. Foreign audit reports extend `mode` with `aws|gcp` and add `simulated`. Coverage includes named service results and explicit limitations.

AWS/GCP connections reject Terraform runs, infrastructure agent requests, web-app/review missions, monitors and restart proposals at the server. Forged or stale runs are also guarded during approval and worker execution. Real credentials are refused by a demo installation before provider calls. These routes preserve existing owner/operator/viewer roles and same-origin checks.

Snapshots use a `cloudSnapshots` collection in the existing JSON-record store. No SQL table migration is required; back up the data directory and encryption key before upgrading as usual. Returning to older binaries requires restoring the matching pre-upgrade backup because old binaries do not understand foreign connection variants.
