# Frontend acceptance and fidelity

Verified 2026-09-29. Source design: `overview-concept.png` (1505 × 1045). Final captures: `overview-desktop.png` and `overview-mobile.png`.

## Browser evidence

The root agent verified the actual application in the Codex in-app browser, including the seeded storage plan, owner confirmation and successful sandbox completion. A subagent’s visible IAB tab was unavailable; its hidden tab initially encountered the static-build asset race. After the root fixed dynamic asset serving, automated acceptance used Playwright Chromium, consistent with the requested Playwright workflow. No screenshot is used as application UI.

`npx playwright test` passes the sandbox customer workflow using an automatically started, isolated demo server on port 4312 and a fresh SQLite directory for each run. The browser test verifies:

- Demo login; sandbox connection creation and selected connection propagation.
- Storage blueprint → plan digest review → explicit owner confirmation → successful simulated apply → inventory sync and resource details.
- Virtual network blueprint → approval → successful simulated apply.
- Duplicate monitor validation displayed inside the dialog; sandbox threshold incident → restart proposal → owner approval → successful simulated restart.
- Existing proposal rejection; native Terraform JSON editor → queued plan → review and rejection.
- Audit search and JSON download; all navigation screens; test-only viewer account creation and confirmed revocation.
- Native dialog Escape behavior; mobile navigation; no page-level horizontal overflow at 390 × 844; no unhandled browser JavaScript errors.

`npm run typecheck` and `npm run build` pass. Azure credential rotation is implemented but intentionally not exercised against a real customer identity during browser QA; API tests cover its contract separately.

## Fidelity ledger

The accepted concept and both final screenshots were inspected with `view_image` together in the final QA pass. Desktop viewport matches the concept’s native 1505 × 1045; full-page capture includes the working form’s continuation below that viewport. Mobile viewport is 390 × 844 with a full-page capture.

| Comparison | Concept and implementation evidence | Disposition |
| --- | --- | --- |
| Composition | Cool gray left rail, white content, slim breadcrumb header, headline, sandbox band, four metrics, activity/composer left and agents/policy right | Preserved. Desktop rail uses the specified 232px design-system width. |
| Palette | Navy text, cobalt controls, pale blue sandbox banner, light blue-gray panel borders | Preserved. No external imagery, glow or decorative overlay added. |
| Typography | Bold single-line desktop headline, compact navigation, hierarchy of panel and row labels | Preserved using system fonts so the customer-hosted app needs no external font request. |
| Tables and density | Plain table rows, status dots, right-side row access; concept table was compact | Reduced row padding during QA. Actual run titles, times and statuses replace illustrative sample text. |
| Icons | Cloud brand, box/resources, code/Terraform, heartbeat/watch, flask/sandbox, shield/approval | Same semantic outline family and consistent strokes. Azure action uses an outbound arrow rather than an unlicensed Azure brand asset; selected home remains an outline icon. |
| Spacing and panels | Thin borders, small radii, white panels, open gutters | Preserved. No nested decorative card grid introduced. |
| Responsive behavior | Desktop composition continued to mobile using the same tokens | Sidebar becomes a drawer, metrics become 2 × 2, sections stack, and table overflow stays inside its own scroll container. Fixed an absolute screen-reader table label that originally escaped that container. |
| Forms and feedback | Concept composer with visible examples and submit action | Extended with labeled connection/type selectors and guided name/region fields because safe live workflows require explicit inputs. Errors render inside native dialogs above the backdrop; focus labels exclude hint text. |

## Above-the-fold copy and intentional differences

The headline, subtitle, navigation labels, New request, Sandbox workspace, Connect Azure, metric labels, Recent activity, Your agents and Approval policy match the design. “Sample infrastructure” becomes “Simulated infrastructure” to distinguish sandbox outcomes from real cloud evidence. Capability text names the implemented restricted blueprints and App Service metrics. Credentials are explicitly described as encrypted. Session role and real avatar initials replace the concept’s illustrative initials; Sign out replaces the repeated Settings action at the sidebar bottom.

Counts, connection names, rows, readiness and timestamps are derived from the API, so they intentionally differ from the concept. The working composer has extra accessible controls and a named submit button, making the full page taller. API data and form continuation are intentional functional deviations; they are not fake evidence of Azure access.

The implementation is faithfully verified against the accepted visual system with the recorded functional differences. No known material clipping, whole-page horizontal overflow, inert navigation or fake cloud success remains in the tested sandbox workflow. Live Azure acceptance and production deployment remain separate release gates.
