# Multi-cloud discovery implementation plan

> Agentic execution: ECC specialists implement isolated file sets; the primary agent integrates, tests and obtains independent whole-branch review. User explicitly delegated execution and decisions. Review pauses are replaced by recorded technical review; no human artifact approval is claimed.

**Goal:** Connect and audit limited AWS/GCP compute scopes through the existing light product.
**Architecture:** Legacy-compatible discriminated connections, two bounded read adapters, one compute snapshot/report builder, server-side Azure capability guards. Reuse UI and encrypted storage.
**Tech stack:** Node 24, TypeScript, Fastify, SQLite, React, official AWS SDK EC2/STS and google-auth-library.
**Spec:** `docs/superpowers/specs/2026-10-04-multicloud-readonly-design.md`.

## Constraints and review focus
- No multi-cloud mutation, no new infrastructure, no live account operations, no additional service process.
- Preserve illustrated Home and Azure contracts/data; provider helpers are pure and shared.
- Explicit credentials only: never silently use the host's identity; fixed provider destinations and bounded calls.
- Permission-denied/partial scans, expired credentials, cross-scope responses, old sync/rotation races and forged persisted runs each need rejection/regression checks.
- No raw SDK responses/errors/secrets in HTTP, reports or audit records.

## Task 1: Connection contracts and guarded integration (ECC architect)
Files: server/contracts.ts, shared provider helper, server/store.ts, server/service.ts, server/app.ts, server/missions.ts, narrow Azure type signatures in server/discovery.ts, server/devops.ts and scripts/reconcile.ts; tests/multicloud-api.test.ts.
- [ ] Establish `AzureConnection`, `AwsConnection`, `GcpConnection`, `ComputeConnection`, `Connection`, `ComputeCredentials`, `ComputeSnapshot`, `ComputeAPI` and helpers before dependent tasks.
- [ ] Add failure tests for owner-only real connection/rotation, demo rejection and unsupported mutation routes; run and confirm missing behavior.
- [ ] Implement typed encrypted credentials, snapshot persistence, distinct foreign connect/rotate/sync routing and duplicate/race protection.
- [ ] Enforce Azure guards at entry and execution paths; include persisted run defense. Keep Azure legacy contracts unchanged.
- [ ] Persist foreign DiscoveryReport from a fresh compute snapshot; preserve prior evidence on complete failed refresh.
- [ ] Run integration tests and inspect errors for secrets.

## Task 2: Provider adapters (ECC security specialist with implementation scope)
Files: server/compute.ts, server/aws.ts, server/gcp.ts, tests/compute.test.ts; package.json and lockfile; docs/AWS-SETUP.md and docs/GCP-SETUP.md.
Interfaces: `ComputeAPI.scan(connection: ComputeConnection, credentials: ComputeCredentials): Promise<ComputeSnapshot>`; exact shared types coordinated in Task 1. `ComputeCloud` dispatches adapters. A shared deterministic sandbox snapshot and `computeReport(connection,snapshot)` reuse report contracts.
- [ ] Verify current official SDK/API documentation and install only needed official auth/read clients.
- [ ] Write adapter tests for identity mismatch, pagination repeat/caps, malformed records, partial read denial, network error sanitization and unknown evidence.
- [ ] Implement STS identity verification, region-bound EC2 instances/security groups, project-bound GCP aggregated VM/firewall reads, whitelisted evidence findings and neutral resource records.
- [ ] Bound each scan to 120 seconds, each list to 20 pages and 2,000 resources per service; mark truncation, reject unsafe destination/scope.
- [ ] Supply minimal IAM setup docs and rotation guidance; deterministic demo matches the declared scope.
- [ ] Run adapter tests. Explicitly record lack of live-account verification.

## Task 3: Existing UI integration (ECC planner/frontend)
Files: src/connect-form.tsx or new src/cloud-connect-form.tsx, src/connections.tsx, src/workspace.tsx, src/resources.tsx, src/discovery.tsx, src/home.tsx, src/agent-network.tsx, src/App.tsx, src/overview.tsx, src/monitoring.tsx, src/runs.tsx, src/missions.tsx, src/copy.ts or new cloud copy file; minimal existing CSS.
- [ ] Add provider choice and short scoped forms, first audit on success and credential replacement without echoing secrets.
- [ ] Support explicit AWS/GCP sandbox samples, generic provider/scope labels and visible coverage/read-only state.
- [ ] Disable Azure-only actions on foreign scopes with useful guidance; all agents remain clickable for activity.
- [ ] Preserve Home illustration and mobile layout, handle no connections/errors/empty inventory and expired credentials.
- [ ] Typecheck and inspect desktop/mobile; no redesign or new UI dependency.

## Task 4: Acceptance, review and release (primary + fresh ECC reviewer)
Files: tests/browser.spec.ts, README.md, docs/API.md, docs/DISCOVERY.md, docs/RELEASE.md, docs/design/verification.md.
- [ ] Browser exercise all three simulated providers, automatic audit, scope switching, credentials/demo denial, read-only controls, 320px layout and keyboard focus.
- [ ] Run `npm run check`, `npm run test:browser`, `npm run format:check`, `npm audit --audit-level=high`, Docker build/health and diff checks.
- [ ] Fresh ECC reviewer examines whole branch against spec and trust boundaries; address material findings and rerun affected checks.
- [ ] Update customer capability matrix and exact acceptance limits; rebuild existing local demo preserving volume.
- [ ] Commit, push, open/attach PR to dev, wait for exact-head CI, merge and verify clean dev ancestry. No production promotion.
