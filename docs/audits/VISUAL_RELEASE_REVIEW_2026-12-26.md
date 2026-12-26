# Visual and release-evidence review — 2026-12-26

## Scope and exact candidate inspected

- Repository: `drtamirlan911-cell/DentVision1`.
- PR #372, branch `audit/commercial-readiness-20261219`, base `main`.
- Evidence baseline: `814fb40fb62cf3744d5a9ea8cc2c079926c1267d`.
- Source, CI-artifact and screenshot review only; not a Production, legal, clinical, fiscal or security certification.
- No direct write to `main`, Production database, Production deployment, live payment state or PHI was performed.

## Confirmed user-interface defects and corrections in this candidate

1. **Compact AI workspace — P1 usability defect.** Mobile design gate failed on 390px, 412px and Mobile Safari. The fixed bottom navigation started at y=787 / y=858 / y=607 respectively, while the measured AI composer footer ended at y=1193 / y=1159 / y=1177. The composer therefore fell below the compact viewport. Source inspection confirmed that the fixed-height `#main-content` did not constrain the intermediate `.dv-premium-route` wrapper, while the AI route used `h-full`; the AI workspace's inner flex main also lacked `min-h-0`. The correction constrains the route wrapper only for `/ai` and gives the inner flex main a shrinkable minimum height. The mobile overlap assertion remains strict.

2. **Academy OS — accessibility and tablet layout.** Catalogue tabs were plain buttons in an overflow-only strip, without tablist/tab roles, selected state or arrow-key navigation. At 820px the hero had switched to a two-column layout, squeezing its text. The correction uses the shared accessible `Tabs` primitive with wrapping and moves the hero row breakpoint to desktop width.

3. **Dental laboratory production filters — desktop discoverability.** Shared horizontal-scroll hints were hidden at `lg` widths even when the tab row overflowed, obscuring later production stages. The correction keeps both overflow hints visible and adds a regression test.

4. **Clinic schedule action size.** The compact appointment-card `Оплатить` action had a 40px minimum height; its minimum is raised to 44px.

## Corrected test/evidence harness defects

- Visual Agent had selected the visually hidden/off-viewport skip link as the first hover target. The selector now excludes skip links and bounds hover to 2.5 seconds; this prevents a false action timeout without hiding real page errors.
- Mobile and role-design screenshots now use true viewport captures at widths up to 430px. This prevents fixed bottom navigation appearing halfway through stitched mobile images. Wider layouts retain full-page evidence.
- One unit source-contract test still expected the old `Outlet` import after the component moved to `useOutlet()`. The contract now checks the actual implementation and adds focused AI viewport and Academy semantics checks.

## Dependency audit at baseline

- Root lockfile: 2 HIGH, 0 critical; `es-toolkit` 1.50.0 and `parse5` 8.0.1 were affected transitive versions.
- Backend lockfile audit: 0 vulnerabilities.
- The candidate updates `es-toolkit` to 1.53.1 and `parse5` to 8.1.1 with `entities` 9.0.0; CI now rejects HIGH/CRITICAL audit findings. Exact installation and audit results must pass on this commit.

## Exact-HEAD validation at baseline

- Core E2E: PASS; browser entry/auth: PASS; browser UX: PASS.
- Mobile design release gate: FAIL due to AI composer overlap.
- Role/context gate was running when the follow-up patch began; a fresh exact-head run is required.
- Root unit tests: 5,636 passed, 1 failed; the failure was the stale `Outlet` static assertion.
- Frontend lint, backend lint, TypeScript/build: PASS.
- Quality Gate, RB-034 Context Diagnostic and Android CI build: PASS.
- Vercel Preview: READY for the baseline SHA only; a new commit needs a new Preview deployment.

## Release blockers remain OPEN

- **RB-041 P0:** production public-schema RLS and least-privilege runtime role are not proven. Structural preflight and transaction-local tenant-context smoke on isolated E2E DB do not close this blocker.
- **RB-035 P0/P1:** complete route × role × tenant × organization × branch × resource × session × mutation allow/deny acceptance remains open.
- **RB-029 P0:** PHI key lifecycle, rotation, retention/deletion, encrypted backup and restore proof remain open.
- **RB-031:** WebKit, CORS and WebSocket acceptance remains open.
- **RB-033:** branch protection and required-check enforcement remain open.
- **Clinic payments:** appointment partial payment, QR settlement, canonical invoice linkage and idempotent clinical ledger posting remain an accounting release blocker. The source still lacks one server-authoritative appointment invoice/outstanding-balance settlement path.
- **Supplier economics:** delivery pass-through, seller-/platform-funded DentCash and multi-seller refunds/settlement still require immutable server-side allocation snapshots and reconciliation.
- Kazakhstan legal/EDS, official payment-provider/Kaspi and fiscal evidence, DICOM/PACS/LIS, sanitized staging/restore, physical Android, and complete partner/owner operational lifecycle acceptance remain open.

**Decision: NOT READY for commercial release.** A successful frontend polish pass or green subset of CI cannot override the security, accounting, operational and external acceptance blockers.
