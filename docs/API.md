# UI API contract
All endpoints same-origin /api. JSON input/output. Errors {error:string}. Auth cookie HttpOnly; browser credentials same-origin. Mutations require exact Origin header (browser supplies). Connection secrets never returned. Timestamps ISO8601.
GET /api/session -> {user: User|null, demoAvailable:boolean, modelConfigured:boolean, workspaceName:string}
POST /api/login {email,password} -> {user}; POST /api/logout {} -> {ok:true}
POST /api/demo-login {} -> {user} ONLY env DEMO_MODE=true; role owner and isolated local database; all Azure connections/writes blocked in demo deployment.
GET /api/overview -> {connections:Connection[], resources:CloudResource[], runs:Run[], monitors:Monitor[], incidents:Incident[], audit:AuditEvent[], user:User, modelConfigured:boolean, workspaceName:string}
GET /api/connections -> Connection[]
POST /api/connections {name,tenantId,subscriptionId,clientId,clientSecret,resourceGroup} -> Connection (owner; verifies scoped Azure read access)
POST /api/connections/sandbox {name?} -> Connection (owner)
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
