# Cloudstead UI design system
Source: `overview-concept.png` (1505 × 1045). Native white content canvas, cool gray sidebar, cobalt action color and navy typography. No image overlay or decorative photography.

- Colors: background #ffffff; sidebar #f6f8fc; primary #1159ff; ink #101b46; secondary #637093; border #dfe5ef; blue band #eff6ff; success #078552; warning #b87500; danger #bd3045.
- Typography: system sans serif stack, 14px body/control text, 13px tables, 12px metadata, 20px section headings, 36px page headline. Heading weight 650–700. Line heights 1.45–1.6.
- Spacing: 4/8/12/16/20/24/32px; 232px sidebar; 58px topbar; 32px desktop page gutter. Panels use 6px radius, 1px border, no heavy shadows.
- Icons: Lucide outline, 20px navigation, 24–28px semantic icon, 1.8px strokes. Cloud brand uses a matching outline cloud. Selected navigation is a pale blue band with blue leading edge.
- Families: navigation rail, white bordered panels, four-cell metric strip, plain semantic tables, compact status dots, cobalt primary button, outlined secondary button, labeled native inputs/selects, native dialog.
- Responsive: sidebar becomes a toggle drawer below 900px; stacked overview below 1100px; metric strip becomes 2 × 2 below 650px; tables remain scrollable in their own container. Dialog is viewport bounded. No whole-page horizontal overflow.
- Dynamic deviation from generated concept: counts, rows, names, readiness and last-sync values come from the API. No screenshot sample data is hardcoded. Empty states, explicit permissions, connection selectors and typed blueprint fields extend the concept because functioning and safe workflows require them. The footer reports actual connection mode, not an unconditional sandbox claim.
- Motion: 140ms control transitions, spinner only for actual loading. Reduced-motion preference removes animation.
