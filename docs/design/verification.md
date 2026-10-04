# Home page acceptance

Verified 29 September 2026. The Home page replaces the original overview composition at the existing `#overview` URL. It keeps the product's navy/cobalt palette, system typography and navigation, while introducing an illustrated agent workspace requested by the product owner. The earlier `overview-concept.png` is an archived reference for the original dashboard, not the current Home design.

## Experience

Three CSS robot illustrations identify the Provisioner, Terraform operator and Watch agent. The workflow map explains configuration handoff, reviewed execution and restart proposals. It is a workflow diagram, not a live traffic visualization. A readable explanation is available to everyone, including screen readers.

Each agent opens a native dialog with all its saved runs for the selected connection, related events from the latest 500 workspace audit entries, and (for Watch) current monitor samples and recorded incidents. Selecting a run opens its existing review/approval screen. Provisioner runs also belong to the Terraform operator because it plans and executes them. A completed newer run supersedes an older failure for the readiness label; an uncertain run remains an attention condition.

The map, recent work and approval queue follow the sidebar connection selection. Sandbox mode remains explicit. Monitor-enabled labels describe configuration, not a claim of service health. Owner approval and existing role restrictions are unchanged. New requests are opened from the header or Provisioner activity panel.

## Verified

- `npm run check`: lint, TypeScript, 25 tests with no skips, and production build.
- `npm run format:check` passes.
- Playwright full customer workflow passes: connection creation, blueprint request/approval/apply, inventory, incident/restart, Terraform JSON import/rejection, audit export and user access management.
- Added browser checks open every agent, switch to audit events, open a run from the operator, and use Watch activity tabs on mobile. Escape closes dialogs.
- Added a unit regression check for connection isolation, shared Terraform execution, audit association, readiness, uncertain runs and connection failures.
- Playwright CLI visual inspection at 1505 × 1045 and automated mobile capture at 390 × 844; no unhandled JavaScript errors or page-level horizontal overflow. Tables scroll within their container.
- Desktop connectors, mobile stacked illustrations, visible focus outlines, native dialog behavior and reduced-motion styling reviewed. Illustrations use CSS and existing Lucide icons; no new dependency, font request or image service.

Screenshots: `overview-desktop.png`, `overview-mobile.png`, `agent-activity-mobile.png`.

Live Azure acceptance and production installation remain separate release gates.

## 2026-09-30: mission-first product evolution

The requested workflow now takes priority over the original overview arrangement: three primary missions (Audit my cloud, Create a web app, Review Terraform), a compact illustrated crew, persisted mission history, and the existing run/approval surface. The previous large workflow map is intentionally replaced by a compact crew strip; this is a product-scope change, not a claim of pixel identity with the original concept. Existing portraits, sidebar, palette, control typography, spacing and native dialogs are reused.

### Current evidence

`npx eslint src tests/browser.spec.ts`, `npm run typecheck`, `npm run build`, and both `npm run test:browser` scenarios pass. The two browser scenarios took 7.4 seconds in the final full run. A final targeted mission run recaptured viewport-bounded dialog screenshots. The original operational workflow remains covered. New browser acceptance verifies:

- Creating a sandbox automatically opens the scoped audit; inventory, real report timestamp, limitations and per-finding evidence render. JSON report download works.
- Web app choices (Python 3.12 in the test, development scope, explicit no-database default) produce an architecture draft and backend review results. Terraform and DevOps bundle downloads contain the expected files.
- Creating a plan opens the existing owner approval flow; explicit confirmation completes the simulated web app provisioning.
- An exported configuration can be reviewed again; mission history survives a page reload. An unsafe storage configuration returns a blocked result with no plan action.
- Desktop 1505 × 1045 and mobile 390 × 844 render without page-level horizontal overflow; native dialog actions and all existing navigation remain functional. No unhandled browser JavaScript errors were observed.

Current retained captures: `missions-desktop.png`, `missions-mobile.png`, `mission-draft-desktop.png`, `discovery-desktop.png`, and `discovery-mobile.png`. Dialog screenshots are viewport bounded; long reports scroll within the dialog.

### Visual review

The source concept, final mission Home, draft detail and audit report were inspected with `view_image`; mobile Home and audit were inspected separately. The review covered (1) unchanged cool white/navy/cobalt palette, (2) sidebar and header alignment, (3) headline/control typography, (4) compact reuse of the existing illustrated agents, (5) the hierarchy from primary missions to history, (6) readable review/evidence sections, and (7) responsive stacking and overflow containment. No material clipping or inert controls remained in the tested surfaces. New visible mission copy and the removal of the oversized workflow map are intentional requested changes. No fake messages, agent traffic, compliance score or savings estimate was added.

### Honest scope boundaries

Azure discovery onboarding uses three application credentials or locally parsed CLI JSON, followed by accessible subscription/resource-group selection. It labels partial or unavailable enumeration and retains a manual known-scope fallback. Credentials are never written to browser storage and are cleared after successful connection creation. Live credential discovery requires a real customer identity and was not exercised by these sandbox browser tests; backend contract tests cover mocked Azure boundaries.

The guided web app advertises development/test only, B1 capacity, a public HTTPS endpoint and managed identity. Existing PostgreSQL is metadata plus an explicit authentication/connectivity handoff, not a new database. A successful review is readiness to request a plan, never proof of cloud deployment. The saved plan and owner approval remain separate actions.


## 2026-09-30: central orchestrator and electronic network

The owner requested the illustrated team as the primary Home experience again, with a central orchestrator and a more electronic aesthetic. The compact “Your specialists” roster is replaced by a navy circuit diagram: Cloudstead Core at the center and six clickable roles around it. Cool signal colors, chip illustrations, connector traces and hover/focus highlights distinguish the network from the surrounding white workspace. Mission actions remain directly below the network.

Core is the UI entry point for existing missions, saved handoffs and pending approvals. It does not introduce an autonomous background worker. Agent statuses and queue totals use the selected connection's existing data; on-demand roles are explicitly labeled. Connector lines explain workflow relationships, not live message traffic. Scout opens the saved assessment without rerunning it; Architect and Reviewer show their recorded missions; existing operational agents retain their activity dialogs. Removed superseded map and compact-roster CSS; no new package or media dependency.

Validation: lint, TypeScript, all 38 existing backend tests and production build pass. Both browser scenarios pass, including all six agent entry points, Core → web-app wizard, specialist results, review rejection, saved plan approval and connection isolation. The central node remains centered on mobile and every node passes a pointer hit-target check. Playwright CLI additionally checked 320, 768 and 1280 px widths without page overflow or blocked node targets, with zero console warnings/errors. Existing automated screenshots cover 1505 and 390 px. Reduced-motion styles disable interaction movement. Keyboard Enter/Escape now returns focus to the launching button; a regression test covers the shared native-dialog lifecycle fix.

Visual inspection covered current overview/missions desktop and mobile screenshots and `network-320.png`: readable node names, visible statuses, central placement, continuous connections, dialog actions and a clear focus ring. The navy circuit panel is an intentional change requested by the owner; the rest of the application's layout and palette remain consistent. Current screenshots supersede the earlier compact-roster composition.


## 2026-10-01: return to illustrated agents

The owner rejected the navy electronic styling and requested a simpler illustrated team. Home now reuses the original robot portraits for all six agents and the central orchestrator, with an ivory background, muted sage/terracotta/lavender accents and thin curved connections. Chip icons, circuit joints, grid texture, dark panel and extra role labels are removed. The original “Your cloud has a crew” headline returns. Shared portraits remain decorative; names, statuses and existing activity/mission controls remain accessible text and buttons.

Desktop/mobile browser acceptance, keyboard focus and center-position checks cover the same six agent targets and Core. The original activity portraits and Home use one shared component. No backend, permission, dependency or execution behavior changed. Current overview/missions captures supersede the earlier electronic design; the earlier network-320 capture is replaced with the light illustrated version.


## 2026-10-04: scoped AWS and Google Cloud discovery

Preserved the light illustrated Home and central Core. Connections now offers Azure, AWS and Google Cloud; each foreign connection and sample is labeled read-only, with provider-specific scope and setup guide. Foreign Home views keep Scout's audit action and show Azure-only capabilities without empty mission/run history. All seven illustrated nodes remain clickable.

Four Playwright journeys pass: original Azure request/approval/monitoring and guided missions, both foreign provider samples through inventory/audit/export, blocked real credentials in demo, and persistent partial-inventory warnings. Desktop 1505px and mobile 320px evidence is in `aws-home-*` and `gcp-home-*`; no horizontal overflow, all agent targets reachable. Provider transport tests are fixture-based and do not represent live customer-account acceptance.

The rebuilt Docker demo preserves its existing Azure connection and volume. Playwright CLI created AWS and Google Cloud demo connections through the UI, verified automatic assessments, downloaded both setup guides (HTTP 200), counted all seven illustrated agents, checked 320px overflow, and returned to the existing Azure Home. Browser console: zero warnings or errors. Desktop GCP evidence was visually inspected after the read-only history cleanup.
