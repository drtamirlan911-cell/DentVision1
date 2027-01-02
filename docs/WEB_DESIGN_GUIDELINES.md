# DentVision1 Web Design & Accessibility Guidelines

Operational review checklist derived from the shared Web Interface Guidelines and adapted to DentVision1's multi-workspace clinical product. This complements, and does not replace, `DESIGN.md`.

## Accessibility

- Icon-only controls expose an accessible name; decorative icons are hidden from assistive technology.
- Form fields have visible labels or explicit accessible names, correct types, useful autocomplete/name attributes, and associated inline errors.
- Buttons perform actions. Links navigate. Route navigation uses `Link`/anchors, preserving history and browser affordances.
- Tabs use a semantic tablist, one active tab stop, arrow-key navigation, and Home/End support.
- Use semantic headings in order and provide a skip link to the main content for authenticated workspace pages.
- Async validation, saves, and toasts are announced with an appropriate live region.
- Keyboard focus is visible, predictable, and never hidden under a sticky header, drawer, or bottom navigation.
- Dialogs have a meaningful title, controlled focus, keyboard dismissal where safe, and an explicit cancel/close path.

## Responsive and touch behavior

- Inspect 390, 412, 768, 820, 1280, 1440, and 1920 CSS-pixel viewports; include a short landscape viewport and device safe areas.
- Verify both document width and visible control bounds. A page may have no horizontal scrollbar while a tab, button, or label is clipped.
- Navigation wraps or moves into a named overflow menu; do not rely on users discovering a clipped tab strip.
- Keep touch controls comfortably large (target 44×44 CSS px for primary actions); do not place floating elements over the bottom navigation or form submit controls.
- Use native scrolling and click/tap alternatives. Gesture-only interactions are not acceptable for essential workflows.

## Motion

- Respect `prefers-reduced-motion` in CSS and JavaScript/Framer Motion.
- Animate only the properties that need to change, preferably transform and opacity; avoid `transition: all`.
- Long-running decorative motion must be pausable or removed. Never use motion as the sole indicator of a state change.
- Interactions must remain interruptible and usable when motion is reduced.

## Data and content

- Long patient names, partner names, test names, service lists, and user-entered descriptions must not overlap adjacent controls.
- Amounts include currency; time and turnaround values include units; rates are clearly identified as percentages.
- Use `Intl.NumberFormat` and `Intl.DateTimeFormat` with an explicit product locale/currency policy instead of hand-built formats.
- Empty, loading, error, stale, permission-denied, and no-results states are all explicit.
- Destructive actions require confirmation or an undo window. Confirmation text explains business consequences.
- Filters, pagination, tabs, and meaningful workspace state should be deep-linkable where practical.
- Errors identify the problem and next action without exposing PHI, secrets, stack traces, or internal authorization details.

## Security and privacy in UI

- Do not put patient-sensitive information in document titles, analytics labels, query strings, screenshots, or public share links unless explicitly designed and protected.
- Permission-denied controls must not reveal data through counts, previews, tooltips, or hidden DOM content.
- A hidden button is not an authorization boundary; the API must enforce the same permission and workspace scope.
- On workspace/branch switch, stale data must be cleared or keyed by the target scope before it is displayed.
- Loading and empty states must not momentarily flash another clinic's, laboratory's, or diagnostic center's data.

## Acceptance workflow

For each changed flow, review:

1. **Task clarity:** Can the user identify the current organization/branch, current status, and next action?
2. **Visual hierarchy:** Is the primary action obvious? Can values and units be scanned without reading every label?
3. **Responsive integrity:** Are all visible controls inside the viewport and usable at every target width?
4. **Keyboard and screen reader:** Can the user reach, understand, operate, and leave every control?
5. **State completeness:** Are loading, empty, error, success, disabled, and permission-denied states coherent?
6. **Business integrity:** Does the UI reflect actual API response and permissions? Are totals consistent after filters?
7. **Privacy:** Is sensitive information minimized and does scope switching prevent stale cross-tenant display?
8. **Evidence:** Record exact commit, viewport, screenshots/artifacts, test command, and pass/fail. Distinguish automated from manual checks.

Do not mark a screen commercially accepted based on a successful build alone. A browser-visible user journey and its permission/data boundaries must also be checked.
