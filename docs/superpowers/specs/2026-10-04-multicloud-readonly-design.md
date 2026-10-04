# Scoped multi-cloud discovery

## Intent and decision
The user delegated product decisions and implementation, explicitly requested ECC agents and brainstorming, and wants a light product. Keep the illustrated Home and the existing connect → inventory → audit journey. Add AWS and GCP read-only compute visibility; Azure remains the only live provisioning, Terraform and monitoring provider. The user's autonomous execution instruction overrides the brainstorming workflow's interactive review pauses; this document records decisions, not a claimed human review.

Alternatives considered: complete multi-cloud provisioning multiplies the policy/execution surface; another Azure dashboard improves presentation but does not extend useful scope. Choose narrow cloud adapters and reuse the existing product, with no plugin framework, billing, new scheduler or generic shell agent.

## Customer flow
An owner chooses Azure, AWS or GCP in Connections. AWS asks for an expected 12-digit account ID, one public-cloud region and dedicated access credentials (optional session token). GCP asks for one project ID and a dedicated service-account email/private key. A read validates the scope before encrypted persistence. Successful connection opens the first audit. Owner credential replacement is available for expiry/rotation. Demo installations reject real credentials and offer explicitly simulated samples for all providers.

AWS coverage: EC2 instances and security groups in one region. GCP coverage: Compute Engine instances and VPC firewall rules in one project. Assess ownership metadata, observed public IP assignment and broad ingress rules. Public IP/rule findings describe configuration only, never proven reachability or exploitation. No claims about billing, complete estate coverage, effective IAM, Kubernetes, storage or compliance. Denied, incomplete, unsupported and stale evidence stay explicit.

## Contracts and persistence
Keep legacy Azure/sandbox records and Azure Credentials unchanged. Rename the old connection shape AzureConnection and introduce Connection as a discriminated union of AzureConnection, AwsConnection (mode aws, accountId, region), GcpConnection (mode gcp, projectId). Foreign connections have a boolean simulated flag; legacy sandbox remains unchanged. Common fields remain id/name/createdAt/lastSync/error. Export isAzureConnection and assertAzureCapability guards plus provider/scope/sandbox label helpers from a small shared pure module.

Add ComputeCredentials as a strict union with provider aws (accessKeyId, secretAccessKey, optional sessionToken) or gcp (clientEmail, privateKey). Foreign credential storage uses a separate typed method backed by the same AES-GCM connection-bound secrets table. No raw provider payload, token, private key, credential identifier or SDK error is sent to the browser, report or audit log.

ComputeAPI.scan(connection, credentials) returns ComputeSnapshot: resources, findings, checkedAt, coverage (status complete/partial, per-service status, warnings, truncated). Reuse CloudResource: resourceGroup is a neutral scope display string for foreign resources. Persist snapshots in cloudSnapshots alongside inventory. Preserve the previous snapshot on complete refresh failure. A partial scan may be saved but is explicitly partial, including unreadable services; never produce passed findings from missing evidence.

DiscoveryReport extends mode with aws/gcp and optional simulated. Reuse the report summary/findings/coverage presentation; foreign audits are constructed from the fresh compute snapshot, not Azure audit rules. Findings contain minimal whitelisted evidence, stable IDs, recommendations and no arbitrary response objects.

## APIs and boundaries
Owner-only POST /api/connections/aws and /api/connections/gcp. Generic sync/discovery remain operator-or-owner; reads remain authenticated. Foreign credentials rotation uses POST /api/connections/:id/cloud-credentials. Simulated foreign creation uses POST /api/connections/sandbox with optional provider, default azure for compatibility. Expose authenticated AWS/GCP setup downloads with minimal read policies and coverage notes.

No API-provided capability booleans are trusted. Reject foreign connections before newRun, planRun, approve, applyRun, mutating agent interpretation, mission creation/planning/export, monitor creation/evaluation and restart proposal. Only inventory intent is allowed for read-only connections. Worker guards run before recording mutation start or success.

Adapters use official AWS SDK EC2/STS clients and google-auth-library with pinned official Google compute/token destinations. AWS verifies STS account before EC2 calls. GCP validates project identity in returned self-links. Keys cannot select hosts/token URIs. Bound timeout, pagination, items and response sizes; sanitize errors. Reject malformed scope and credentials before network. Never read VM content, user data, application metadata, secret payloads or cloud data-plane objects.

## UX
Preserve robots, colors and layout. Show provider and explicit read-only/simulated status in connection cards, selectors, Home and audits. Azure-only mission and monitoring controls show a brief reason on foreign scopes. Use generic Scope labels on resource lists. Audit remains the primary usable mission for foreign connections. Do not show fake active agents or unsupported provisioning success.

## Acceptance and release
Existing Azure workflows and legacy data remain valid. Test adapter identity, pagination, partial/denied data, credential redaction, owner/operator/viewer permissions, encryption, rotation, duplicate scope races, demo credential rejection and every server write gate. Browser-test all three provider samples, audit and inventory switching, read-only controls and narrow mobile. Run lint/typecheck/unit/build/browser/format/audit and Docker smoke; independent ECC security/code review before merge to dev. Live AWS/GCP acceptance requires customer test accounts and is reported separately from mocked adapter tests. No production deployment or live cloud mutation is part of this change.
