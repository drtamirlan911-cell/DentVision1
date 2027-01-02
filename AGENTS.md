# Repository instructions

## Frontend and product design

Before changing any frontend screen, navigation, shared component, or responsive behavior, read:

1. `DESIGN.md` — the product-wide visual and interaction contract.
2. `docs/WEB_DESIGN_GUIDELINES.md` — accessibility, responsive, privacy, and acceptance checks.

Use the existing tokens in `src/styles/global.css`, `tailwind.config.js`, and shared primitives in `src/components/ui/ds`. Do not introduce parallel palettes or one-off component systems.

For route changes, use React Router `Link`/anchors; use buttons for actions. Preserve role filtering, workspace/branch scope, URL state, and mobile drawer behavior. Shared tabs must remain keyboard-operable. Destructive actions require a consequence-aware confirmation or undo.

## Validation

For frontend changes, run the relevant unit/contract tests, frontend lint, and TypeScript check. For user-visible flows, verify browser behavior at phone, tablet, desktop, and wide viewports in both themes. Inspect rendered screenshots and test keyboard navigation, focus, reduced motion, empty/error/loading states, and browser back/forward behavior.

Do not report a browser review, screenshot review, accessibility pass, or test pass unless it actually ran on the exact commit being reported. Distinguish static review from runtime verification.

## Product and data safety

Keep patient/PHI data out of test artifacts, screenshots, URLs, analytics labels, and public output. A hidden control is not an authorization boundary; API permissions and tenant scope must enforce access. Never run destructive operations against production data. Do not merge or deploy a release candidate without exact-HEAD CI and required clinical, partner, finance, privacy, and security acceptance.
