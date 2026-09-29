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
