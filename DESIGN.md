# DentVision1 Design System

A product design contract for all DentVision1 surfaces: clinic CRM, diagnostics, medical and dental laboratories, partner workspaces, supplier workspaces, patient-facing flows, finance, and platform administration.

This document is the source of truth for visual decisions. Extend the existing token system; do not introduce a parallel palette, spacing scale, or component language.

## 1. Visual theme and atmosphere

DentVision is clinical software with a commercial operating layer. The interface must communicate accuracy, control, and trust before personality.

- **Clinical clarity:** cool slate surfaces, legible typography, clear grouping, precise data presentation.
- **DentVision identity:** deep navy and teal/cyan are brand anchors; bronze/gold is a restrained action and focus accent.
- **Operational, not decorative:** prioritize the task, current organization/branch, status, owner, amount, and next action.
- **Density with hierarchy:** dashboards may be information-dense, but labels, values, units, errors, and controls must remain readable.
- **Calm motion:** small, reversible transitions. Motion never obscures a value, delays a task, or carries essential meaning.

Do not imitate a competitor's screen. Use external design systems as quality references only; the result must remain recognizably DentVision.

## 2. Color palette and roles

Use the existing CSS custom properties in `src/styles/global.css` and Tailwind mappings in `tailwind.config.js`. Do not hardcode a new theme inside individual pages.

| Role | Token | Usage |
|---|---|---|
| Page canvas | `surface-0` / `--dv-surface-0` | Main app background |
| Primary surface | `surface-1` | Panels, menus, dialogs |
| Nested surface | `surface-2`, `surface-3` | Grouped content, hover, selected regions |
| Raised surface | `surface-raised`, `surface-raised-hover` | Cards and interactive rows |
| Main text | `txt-primary` | Headings, essential values, controls |
| Supporting text | `txt-secondary` | Descriptions and labels |
| Muted text | `txt-muted` | Secondary metadata only; never critical information |
| Brand action | `dv-gold` | Accent text, selected state, focus |
| Action fill | `dv-gold-from` / `dv-gold-to` | Primary action backgrounds |
| Action foreground | `dv-gold-on` | Text/icons on solid gold |
| Status | `success`, `warning`, `error`, `info` | Semantic state, never decoration |
| Borders | `bdr`, `bdr-subtle`, `bdr-focus` | Separation and focus |

Current theme anchors (reference only; CSS variables remain authoritative):

| Token | Dark | Light |
|---|---|---|
| Canvas | `#080F1A` | `#F4F6F8` |
| Main surface | `#0D1B2E` | `#FFFFFF` |
| Nested surface | `#132540` | `#E9EDF2` |
| Main text | `#F1F5F9` | `#141A21` |
| Brand accent | `#C9A96E` | `#785C26` |

Rules:
- A semantic status must have text or an icon label; color alone is insufficient.
- Never use muted/ghost text for balances, patient identity, payment state, errors, or actionable controls.
- Preserve separate foreground and fill tokens. A text color that passes on the page may fail on a colored button.
- Test contrast in both themes, including hover, disabled, selected, and status states.
- Do not use accent gradients as a substitute for information hierarchy.

## 3. Typography rules

- Product UI: Inter, with system sans-serif fallback. Keep the existing font loading in `index.html`.
- Monospace: JetBrains Mono only for technical identifiers, codes, and diagnostic traces where fixed-width alignment adds value.
- Serif: reserved for explicitly art-directed public/marketing surfaces; never use it for clinical forms, tables, navigation, or operational dashboards.
- Use the existing Tailwind type scale. Dense metadata may use `text-xs`, but values, form labels, and primary actions should generally be at least `text-sm`.
- Use `tabular-nums` for money, quantities, counts, dates in tables, and comparative metrics.
- Use `text-wrap: balance` or `text-pretty` for prominent headings; prevent isolated one-word lines.
- Prefer the typographic hierarchy: page title → section title → field/column label → value → secondary explanation.
- Use the ellipsis character (`…`) for loading and truncation copy, not three periods.

## 4. Component styling and states

Use the components in `src/components/ui/ds` before creating page-specific primitives.

**Buttons**
- Actions use `button`; navigation uses React Router `Link` or semantic anchors.
- The label names the action and object: “Сохранить услуги”, not “Продолжить” when the effect is known.
- Icon-only controls require an accessible name and a visible focus state.
- Primary actions are visually singular within a task area. Destructive actions are clearly distinct and require confirmation or undo.
- Loading state disables duplicate submission only after the request begins and exposes a meaningful announcement.

**Forms**
- Every input has a visible label or a programmatic accessible name.
- Use correct input type, autocomplete, name, and input mode where applicable.
- Keep validation errors beside the field and explain how to correct them.
- Preserve entered data after recoverable errors. Never block paste.
- Do not use placeholder text as the only label.
- Unsaved edits must be preserved or guarded before navigation.

**Tabs and navigation**
- Navigation links must preserve browser semantics (open in new tab, copy link, history).
- Tabs use the tablist/tab pattern, one tab stop, and arrow/Home/End keyboard movement.
- Active route and active tab are visibly distinct and exposed programmatically.
- Do not clip essential navigation. Wrap, collapse into a named overflow menu, or provide a clearly discoverable horizontal scroll.

**Cards, tables, and data**
- A card is a grouping surface, not a default wrapper for every item. Prefer table/list layouts for comparable records.
- Keep amounts with currency, measurements with units, and statuses with explanations.
- Reconcile totals after filters. Empty, loading, error, and populated states must all be designed.
- Long names and user-generated content must wrap or truncate without pushing controls outside the viewport.

**Dialogs and overlays**
- Keep dialog focus contained, provide a clear close/cancel path, and prevent background scroll where appropriate.
- Destructive confirmation states explain the consequence, not only repeat the action label.
- Floating controls and bottom sheets must respect safe areas and must not cover primary navigation or focused fields.

## 5. Layout principles

- Use the established application shell: workspace switcher, shared navigation, page content, and context-specific actions.
- Every workspace must make the active organization and branch clear before users perform organization-scoped work.
- Keep related controls close to the result they affect. Put filters beside their result set, not in an unrelated toolbar.
- Establish a clear content width; avoid full-width forms on large screens and cramped multi-column forms on phones.
- Use the existing Tailwind spacing scale and the CSS layout tokens in `global.css`.
- Align table columns, labels, amounts, and actions consistently. Do not use spacing as the only separator for dense data.
- Use one dominant page action. Secondary actions must not compete visually.
- Keep the page itself horizontally stable; contain intentional horizontal scrolling inside the component that needs it.

## 6. Depth and elevation

- Follow `--dv-elev-1`, `--dv-elev-2`, and `--dv-elev-3` for theme-aware shadow levels.
- Surface color and border establish hierarchy first; shadow is a secondary cue.
- Use elevation 1 for ordinary cards, elevation 2 for menus/popovers and active floating panels, and elevation 3 for modal-level overlays.
- Do not add glow, blur, or gradients to ordinary data cards. Reserve blur for established shell chrome and overlays.
- Never use elevation to imply data status or authority.

## 7. Do's and don'ts

**Do**
- Make the next useful action obvious.
- Show the scope (organization, branch, role) near the data it governs.
- Use consistent labels for clinic, diagnostic center, medical laboratory, dental laboratory, supplier, and partner network.
- Design empty/error/permission-denied states as complete product states.
- Use explicit permission-aware actions and explain unavailable actions.
- Keep all critical journeys usable with keyboard, touch, and screen readers.

**Don't**
- Create fake metrics, fake patient data, placeholder revenue, or success claims.
- Hide critical state in hover-only content, color, or iconography.
- Use `transition: all`; animate only the properties that need to change.
- Use clickable `div` or `span`, or buttons for route navigation.
- Use card trios, decorative badges, glow-heavy panels, or arbitrary gradients as a default visual pattern.
- Introduce one-off colors, font families, radii, shadows, or breakpoints without extending the system.
- Allow a page, table, modal, or tab bar to clip actionable content at mobile/tablet widths.

## 8. Responsive behavior

Use the existing Tailwind breakpoints and shell behavior; verify actual device widths rather than relying on breakpoint names alone.

| Width class | Required behavior |
|---|---|
| Compact phone (≤ 390 px) | One-column forms; primary actions full-width when needed; no clipped labels or navigation |
| Phone (391–639 px) | Compact shell; controls remain touch-accessible; content does not sit under bottom navigation |
| Large phone / small tablet (640–767 px) | Wrap secondary navigation; maintain readable table/card structure |
| Tablet (768–1023 px) | Avoid desktop-only assumptions; navigation may wrap/collapse, forms use at most two columns when useful |
| Desktop (1024–1535 px) | Use available width without spreading operational forms excessively |
| Wide desktop (≥ 1536 px) | Bound content width and preserve scan lines; avoid oversized empty gutters |

- Include safe-area insets for full-bleed layouts.
- Target at least 44×44 CSS px for primary touch controls where practical; compact inline controls must still meet applicable accessibility requirements.
- A horizontal table scroller must be discoverable and must not scroll the whole page.
- Verify portrait and short-landscape layouts, including the on-screen keyboard.
- Do not hide a control solely because the viewport is short; move it into a reachable menu or scroll region.

## 9. Agent prompt and review guide

When changing an existing screen:

1. Read this file and inspect the shared shell, design tokens, and nearest existing component before adding a new pattern.
2. Identify the user task, active workspace scope, permission boundary, primary action, and important empty/error/loading states.
3. Review three relevant products or patterns for interaction quality only; do not copy their branding or layout verbatim.
4. Fix the largest task-flow or hierarchy problem first. Avoid cosmetic churn that makes a working flow harder to use.
5. Recompose at phone, tablet, desktop, and wide widths. Inspect rendered screenshots, not only source classes.
6. Test keyboard order, focus visibility, tab movement, dialogs, back navigation, and the primary action.
7. Check light and dark themes. Check copy in Russian and Kazakh and format currency/date/number values with `Intl`.
8. Report what was changed, what was tested, and what remains unverified. Never claim a browser review, screenshot review, or test pass that did not happen.

For public landing pages, make the offer and next step clear immediately; keep the heading and explanation together, and use original or properly licensed imagery. For operational dashboards, start inside the task, pair each answer with evidence, and place controls next to the data they affect.

## References

- Project accessibility and interaction checklist: `docs/WEB_DESIGN_GUIDELINES.md`
- Global tokens: `src/styles/global.css`
- Tailwind theme mapping: `tailwind.config.js`
- Shared UI primitives: `src/components/ui/ds`
