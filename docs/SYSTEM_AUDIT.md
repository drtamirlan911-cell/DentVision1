# Latest source and control audit — 2026-12-15

## Exact PR candidate verification

PR #364 source HEAD `e50926da61b1709960db259f133cc5f90fdbafd2` was tested through merge candidate `ea0eec13dd4dc6a32d05e0695b1c80936833912c` against main `9a60b707f431a69fb8964f8b419cf49c4e80a903`. CI 49358103068, Quality Gate 49358103099, RB-034 49358103101 and Vercel Preview succeeded.

- Unit/static: 446 test files / 4,450 tests passed; frontend/backend lint, TypeScript, build, Prisma generation, project index, command-center audit and System Map validation passed.
- Project index: 1,765 files, 204 web routes, 1,245 backend routes, 14 roles, 547 test files (support/API contracts included), 66 Android screens.
- Browser: core 272/5 skipped; auth 9; UX 4; Mobile Design 19/5 skipped; Role/Context 177/287 intentionally skipped; Visual Agent 147; Business Owner 11; Organization Owner 8; CLI smoke and visual release validation passed. Compact digest: zero failure signatures.
- Role evidence: 27 role contexts captured. Executed desktop/mobile/tablet role runtimes contain zero console, page, HTTP, failed-request or server errors. Additional viewport skips are intentional; exhaustive authorization runs on role-1280, critical responsive paths on tablet 820/mobile 390, other dimensions covered by Mobile Design/Visual Agent.
- Representative mobile and partner Visual Agent screenshots (diagnostic center, medical lab, dental lab, supplier, Academy, employer) were reviewed. E2E empty-state screens reflect empty fixtures; no horizontal-overflow/runtime failures were reported by completed gates. This does not replace real operator acceptance.
- Public diagnostic status lookup sends phone only in a POST body and returns status/date/time, center and study. Patient name/phone, internal notes and clinical result fields are excluded.
- CI intentionally omits Google OAuth credentials and validates password-based entry. Live Google sign-in/signup remain a separate Vercel Production/Preview and Google Cloud authorized-origin acceptance item.
- Dependency audit: root 28 findings (15 high, 13 moderate); backend 8 (6 high, 2 moderate). Compatible fixes require controlled lockfile changes and regression tests; Prisma downgrade to 6.12 and Vite major upgrade are not safe automatic fixes.
- **Release NOT READY:** RB-029/031/033/035, provider/fiscal/legal acceptance, DICOM/PACS/LIS, Android hardware, staging/restore and full partner financial/operational lifecycle remain open. PR #364 remains open/unmerged; #355 recovery is preserved; #363/#365 remain closed unmerged.

## Partner-owned growth and direct intake — 2026-12-12

The requirement is explicit: no partner may depend exclusively on clinic-originated referrals. Each vertical needs its own customer acquisition, intake, customer relationships, operations, economics and source-attributed analytics.

**Verified current implementation and gaps:**

- **Diagnostic centers:** public discovery, anonymous `PUBLIC_ONLINE` and branch/role-gated `WALK_IN` intake both create partner-owned encounters/worklists without a fake clinic, Patient or referral. Assignment, branch scope, status, signed/versioned reports, append-only reasoned corrections and auditable handoff are implemented. DICOM/PACS, patient result/history, fiscal documents, customer payments/refunds and reschedule/cancellation remain open.
- **Medical laboratories:** public discovery/direct intake, a partner-owned WALK_IN enquiry queue, clinic-free eligible order conversion, immutable test-price snapshots, prescription/preparation checks, specimen chain of custody, QC/independent validation and credentialed public result access are present. Analyzer/LIS, payment/receipt/refund and persistent customer account/history remain open.
- **Dental laboratories:** legacy `LabOrder` remains clinic-bound, while PR #364 adds external practice quote retrieval, fixed-quote acceptance and clinic-/patient-free standalone `DentalLabDirectOrder` production. The full paid/shipped/settled path, customer account/history, secure files, invoice/tax, refund and receivable settlement remain open.
- **Suppliers:** public Marketplace/catalogue and buyer checkout provide an independent B2B order channel; partner value still needs source tracking and verified end-to-end settlement.
- **Academies and employers:** public learner and candidate journeys exist in part; exact-head acceptance must prove direct signup/application, payment/entitlement and lifecycle without a clinic relationship.

**Security correction in this candidate:** the previous public diagnostic discovery route queried every active center and filtered only by active studies, bypassing the canonical `ecosystemVisible` / subscription gate in `diagnostics.service.listCenters`. The direct booking POST similarly checked only active center/study rows. PR #364 now reuses `listCenters` for public discovery and `getCenter` before accepting a direct booking; hidden or subscription-ineligible centers cannot receive anonymous bookings by guessing an ID. Route-contract tests cover both boundaries.

**Remaining gaps:** diagnostic DICOM/PACS and controlled result/history access, fiscal docs, customer payment/refund and cancellation/chargeback; medical-lab LIS and customer payment/history; dental-lab practice files/dispatch/invoice/settlement. Public direct acquisition is code-level, not production certification.




## Diagnostic booking branch boundary — 2026-12-12

Diagnostic bookings have an optional relation to the canonical Organization Branch. A common resolver protects inbox, counts, status mutation, worklists, staff assignments, result operations and booking/referral bridge. Owners/admins are center-wide; branch-scoped manager/operator/reception require active exact membership; radiologists see assigned encounters. Public booking resolves the unique default/sole branch and refuses ambiguous routing. Historic backfill remains conservative. PACS acquisition, patient portal and commercial acceptance are separate open gates.

## Financial settlement finding — 2026-12-12 (source audit)

A source-level audit of `shop.routes.ts`, `payments.routes.ts`, `dentcash/spend.service.ts` and the supplier agreement identified a release-blocking accounting gap:

- Checkout currently forms the payable amount as goods plus delivery, then deducts any DentCash redemption. The persisted order records delivery cost in metadata; the payment intent is for the residual amount after DentCash.
- `settleOrderPayment` totals product lines by seller, then allocates the **entire payment.amount** proportionally across those seller totals. It does not separately allocate the delivery component.
- Supplier agreement `legal/contracts/supplier-agreement.md` §4.1 explicitly defines the platform commission base as the value of goods excluding VAT, delivery and other overhead. The current settlement input therefore does not prove that the commission base matches the contract when a delivery charge is present.
- `spendDentCash` debits the user's DentCash wallet and credits the platform holding wallet. The ledger and settlement contract must explicitly state how seller-funded DentCash redemptions, platform-funded promotions and multi-supplier orders affect each supplier's gross receivable; do not infer that policy from the UI.
- The current checkout page fetches delivery zones but has no effective selected-zone control in the rendered checkout flow; its `delivery_zone_id` is not authoritative, and the order route ignores the supplied `delivery_method_id`. The server currently applies its fixed tariff. Do not advertise zone pricing as charged at checkout.

**Required before delivery tariffs are charged or supplier settlement is accepted:** persist immutable server-computed snapshots that separate (1) goods gross and commissionable base per supplier, (2) delivery pass-through per supplier/logistics party, (3) DentCash / cash tender allocation and funding party, and (4) platform commission/refunds. Reconcile every component on partial/full refunds, cancellations, provider rejection/unknown outcomes and duplicate callbacks. Preserve exact minor-unit rounding and double-entry balance.

**Required regression matrix:** one and multiple suppliers; supplied and unsupplied catalogue lines; zero/paid delivery; delivery free-threshold; no/partial/full DentCash; mixed seller-funded and platform-funded rewards; payment rejection/unknown; retries; partial and full returns; ledger reconciliation. Add focused tests for settlement arithmetic, not only order-state compare-and-set.

No money movement or commission logic was changed during this audit because the authoritative disposition of delivery pass-through and DentCash funding must be reconciled with the partner economics/legal contract first. Keep delivery-zone values preview-only. Source checkpoint reviewed: `9d45580055931d5547ce20e18989c63f1264361c`. Its QG and RB-034 passed, CI was still running and Vercel status was success; all gates must be rerun for the next commit.





## Exact-head verification checkpoint — 2026-12-12 (single integration line)

- **Canonical target:** `drtamirlan911-cell/DentVision1`, target branch `main`. Continue only on PR **#364**, branch `feat/supplier-delivery-zone-mainline-20261212`. Verified source head before this documentation-only reconciliation: `6525141edd1f3cc07ac6aeca732074ec983edad5`; PR has 66 commits and 31 changed files (+1,487 / -132). No new feature or documentation branch is to be created.
- **Consolidation state:** #355 is merged into main; its recovery ref `backup/pr355-preserve-20261212` remains at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`. #363 and #365 are closed unmerged, with their auth/context and project-control content represented in #364. #361 is closed unmerged; its 15 changed paths were compared with #364 and its supplier-zone, seller-ownership, delivery-preview, UI and navigation changes are represented in the single candidate. #357 is closed unmerged; its reviewed economics/security changes are present on main. #351 is closed unmerged; selected Jarvis/product-knowledge and partner-workspace source files are present on main (including productKnowledge, partnerWorkspaceTools, educationWorkspaceTools and employerWorkspaceTools). Do not merge any historical branch wholesale.
- **Exact-head CI evidence on `6525141edd1f3cc07ac6aeca732074ec983edad5`:** CI run `48982816030` succeeded across E2E, backend lint, frontend lint and lint-test. E2E steps succeeded for the core suite, browser UX, mobile design, Role & Context design, Visual Agent, business-owner journeys, organization-owner lifecycle, Playwright CLI browser smoke and visual-evidence validation. Quality Gate run `48982816087` succeeded. RB-034 Context Diagnostic run `48982816034` succeeded. These results certify this source head only; any later commit requires fresh exact-head checks.
- **Preview / governance:** the GitHub combined status contains a Vercel failure whose target identifies a build-rate-limit/plan limit. This is not a passing Preview: deployment preview evidence remains unavailable. The current main branch metadata reports branch protection disabled (`protected=false`, required checks enforcement off); RB-033 remains open and must be addressed in repository settings.
- **Release decision: NOT READY.** Green CI/QG/RB-034 on this PR do not equal release certification. RB-029 PHI lifecycle/key rollout/retention/restore, RB-031 WebKit/CORS/WebSocket, RB-033 branch protection, RB-035 complete route × role × tenant × organization × clinic × branch × session × mutation evidence, supplier multi-seller checkout price snapshots/refunds/settlement, legal/EDS, provider acceptance, DICOM/PACS/LIS, Android, staging/restore and full clinic/partner vertical acceptance remain open or partial.
- **Supplier checkout safety:** delivery zones remain a buyer preview only. Do not add their amounts to checkout until delivery is allocated per supplier, recomputed server-side, stored as immutable order-price snapshots, and covered by refund and settlement reconciliation.
- **Safety boundary:** main and the #355 recovery ref are untouched by this checkpoint. No production/staging data, PHI, credentials, payment provider, legal signatures or deployment settings were changed.


## Verified implementation state

- **Authentication/context:** #364 includes the former #363 case-normalized email login, login throttling normalization, Super Admin no-clinic context clearing and transactional current-session rotation. The candidate's exact-head CI and focused context diagnostic passed.
- **Supplier management:** #364 contains owner/manager delivery-zone management, validated input, audit logging, soft deactivation, active-zone filtering and selected-city matching. All 15 paths changed by former #361 are represented in #364; the candidate includes later seller-line authorization and regression refinements.
- **Marketplace fulfillment:** persisted seller snapshots govern order-line ownership; legacy lines retain the defined order-level fallback; mixed old/new lines are handled; seller shipment permissions fail closed; order completion waits for every represented supplier. Retry-safe shipment proof, transactional audit and idempotent cashback/restock remain covered by source contracts.
- **AI/partner workspaces:** selected Jarvis/product knowledge and partner workspace source paths from the historical #351 work are present in main. The historical #351 branch is closed unmerged and must not be merged wholesale; mainline source and current IAM remain authoritative.
- **Medical laboratory:** PR #355 is merged and preserved; its recovery ref is verified and remains at the recorded SHA.
- **Verification:** the exact #364 head completed CI, Quality Gate and RB-034 successfully. CI passed role/context, mobile design, browser UX, Visual Agent and owner-lifecycle journeys. The Vercel Preview did not build because of the reported rate limit; main branch protection remains disabled.
- **Financial boundary:** delivery-zone values remain preview-only. The client must never determine a payable amount; server-side per-supplier immutable snapshots and settlement/refund logic are still required.

This remains a source/test audit, not a clinical, legal, financial, privacy or production certification.

---

## Unified audit checkpoint — 2026-12-12 (single consolidated candidate)

The sole active integration candidate is PR #364 → `main`. It carries (1) supplier delivery-zone and seller-safe multi-supplier fulfillment work, (2) the authentication/context corrections formerly tracked in #363, and (3) project-control documentation formerly tracked in #365. The original #363/#365 branches are preserved as source history and are not separate merge targets.

### Consolidated findings to verify

- **Authentication:** login email is trimmed and lowercased before failed-attempt accounting and user lookup. Super Admin login without an explicit clinic clears clinic context; ordinary users retain the default clinic resolver. Clinic switching rotates only the current session within a transaction and audits the context change.
- **Supplier ownership:** persisted order-line seller snapshots remain authoritative; legacy lines use the defined legacy seller fallback. Shipment creation and delivery confirmation fail closed for unowned/malformed lines. Multi-supplier orders complete only when all represented suppliers have delivered.
- **Delivery-zone safety:** supplier owner/manager write scope, audit logging, soft deactivation, active-zone filtering and city matching remain enforced. A selected zone is not a checkout charge until per-supplier immutable price snapshots and settlement logic exist.
- **Idempotency:** repeated delivery proof must not duplicate cashback transfer/restock; pending ledger claim and transactional shipment audit remain covered.
- **Documentation:** project context, execution plan/log, release blockers and acceptance matrix now identify one active PR and preserve NOT READY status. Historical checkpoints are not current branch instructions.

**Verification caveat:** the last pre-consolidation #364 head was `352a15be3a3560823622e2c227fef4743c6650ba`; its CI was still in progress while QG and RB-034 succeeded. No full-CI pass is claimed for that head or the consolidated head until exact-SHA workflows complete.

**Audit decision: NOT READY.** Main's Role & Context E2E baseline failure and all outstanding operational/security/clinical acceptance blockers remain open. Code and contract tests are not production or clinical certification.

---

## Current system audit — 2026-12-12 (mainline and partner-flow reconciliation)

**Audited baseline:** `main` at `9a60b707f431a69fb8964f8b419cf49c4e80a903`. This audit is a source/test review checkpoint, not a clinical, financial or production certification.

### Integration and source-of-truth reconciliation

- PR #355 merged into main as `f8820e5802d31c67df52327965a853a1cf96d087` on 2026-12-12, preserving 193 files and +11,495 lines of medical-laboratory queues, IAM/branch scopes, assignment and result-lifecycle work. #356 is included. Recovery ref `backup/pr355-preserve-20261212` remains preserved at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`.
- The 2026-12-04 one-branch checkpoint is historical. Current integration target is main; active feature work stays in independent review branches until current exact-head gates and reviews pass.
- The authoritative product/UX/IAM/economic sources remain Master Spec v5.0, Product DNA, Cabinet UX standard, IAM/role matrices and Partner Economics v1.3. No parallel role or finance truth is introduced.
- PR #364 is the active supplier-zone implementation candidate. It combines the newer buyer/shop/supplier UI line with selectively reconciled secure delivery logic from #361. The old #361 branch remains open/preserved for remaining unique-diff review; it is not safe to merge both overlapping supplier PRs wholesale.

### Verified code-level findings and corrections on review branches

1. **Supplier order ownership and shipment integrity — #364 candidate:** shipment creation and delivery confirmation now lock the order row and authorize the supplier against persisted order-line seller IDs. Legacy lines without seller snapshots fall back to live product ownership; seller-snapshotted lines do not change ownership when the product catalog record changes. Missing/malformed evidence fails closed.
2. **Multi-supplier delivery — #364 candidate:** order completion uses all unique sellers represented in order-line snapshots and requires a delivered shipment from each. Mixed old/new snapshots include the legacy order-level primary supplier for unassigned lines. Cashback release/restock is triggered only on the single successful transition to delivered, not on every seller callback.
3. **Supplier historical order view — #364 candidate:** supplier dashboard filters line items by persisted seller snapshot first and uses current product ownership only for legacy rows. This avoids historical cases disappearing from the original seller's cabinet after catalog ownership changes.
4. **Supplier test contracts — #364 candidate:** added unit coverage for persisted seller authority, live-product fallback, missing/malformed context, mixed seller/legacy rows and all-seller completion. Shipment contracts cover line ownership, multi-supplier finalization and seller-history visibility. Return-response test now scopes the no-shipment-helper assertion to its own route instead of incorrectly banning the helper from the entire router module.
5. **Supplier zones — #364 candidate:** owner/manager mutation routes use active supplier context and write audit events; deactivation is soft, not destructive. Buyer discovery excludes inactive zones and matches the selected city. Exact checkout price integration remains deliberately out of scope until a per-supplier delivery line and immutable price snapshot are designed.
6. **Authentication — #363 candidate:** login email is trimmed/lowercased before failed-attempt keying and user lookup. The stale source-contract assertion was updated to cover explicit Super Admin context clearing, regular user default clinic behavior and transactional current-session rotation. The source/test change is not accepted until full exact-head CI completes.
7. **Partner API and economics — superseded PR #357:** the ten changed paths were compared with current main. The Super Admin-only Partner Program boundary, vertical allow-list, shared 800 bps standard supplier rate, legal onboarding/backfill, non-destructive `if (existing) continue` behavior, access tests and finance UI change are already in main. Main's two E2E files are newer and still include the narrow navigation-cancellation helper. PR #357 was closed as redundant; its branch/commits are preserved. The current economic authority remains Partner Economics v1.3 Section 8: 8% standard, 6% high-volume, 4–5% strategic, settled only on eligible transactions.
8. **Role-design E2E locator — #364 candidate:** supplier delivery-zone heading selectors now use exact matching where the page heading and nested empty-state heading share text.

### Exact verification state at checkpoint

- Main Quality Gates had successful runs, but main full CI `48949517420` failed the Role & Context E2E gate. The failing diagnostics include unresolved API and lazy-loaded module requests on real role journeys and supplier-manager auth-me/refresh 401s. This is a real acceptance gap; do not loosen the 20-second request drain, suppress live requests, or skip role tests.
- PR #364 latest head `5cb6a132662f291e76100f8d2d157900165951a7`: CI `48979809660` has four jobs running; RB-034 `48979809611` succeeded and Quality Gate `48979809633` succeeded. The candidate also includes transactional audit logs, repeat-proof retries for cashback/restock, conditional pending-ledger claims before transfers, and consistent historical seller ownership. Full exact-head CI is still required.
- PR #363 head `0ad5904a2e6646a3c99dadee66e06387b197925c`: QG runs `48977445084` and `48977441613` succeeded; CI `48977445025` has remained in the Role & Context release gate since 13:02:45Z. All previous lint and E2E/browser/mobile steps succeeded; full gate outcome unresolved.
- PR #357's earlier CI `48917503685` failed its E2E role/context stage; QG `48917503692` and RB-034 `48917503633` succeeded on its old head. It is based on stale main and needs synchronization before any merge decision.
- PR #361's earlier CI `48942882420` failed while its QG runs succeeded. Its return contract's global assertion conflicts with the shipment helper added in the same file; the scoped correction is in #364, not yet backported to #361.
- Vercel Preview status on an earlier #364 attempt failed with an account build-rate limit, not an application compilation result. It is not a source success or failure; a fresh READY Preview is still required.

### Security, data, business and operational boundaries

- **Authorization:** RB-035 remains OPEN; a complete route × role × tenant × organization × clinic × branch × session-state × mutation matrix has not been accepted. Passing source contracts or role screenshots cannot certify server-side object ownership.
- **PHI and encryption:** RB-029 remains P0/OPEN. Keyring/cipher source support does not prove old-key retention in the real secret manager, historical-data inventory, worker drain, backfill, rollback, restore or operator approval. No historical PHI was queried as part of this audit.
- **Financial correctness:** checkout delivery amount cannot be trusted from client-selected zone UI. Do not consume the zone tariff in checkout until per-supplier delivery allocation, server-side recomputation, persisted price snapshots, rounding, refunds and ledger reconciliation have tests. Never rewrite completed settlements or auto-reprice historical suppliers.
- **Supplier returns and fulfillment:** seller reply is evidence for platform adjudication; it must not close the dispute or trigger refunds itself. Shipment proof remains separate from order status. A full accepted supplier journey through payout/refund/reconciliation is still missing.
- **Clinical workflows:** code-level medical-lab queues and release safeguards do not prove analyzer/LIS/DICOM/PACS hardware integration, clinician sign-off or regulatory/clinical acceptance.
- **External operations:** no production/staging DB, PHI, credentials/secrets, payments, legal signatures or deployments were accessed or changed. All corrections enumerated above are code/test commits on review branches.

**Audit decision:** source reconciliation is materially improved, but the system remains **NOT READY**. Continue with exact-head CI/root-cause fixes, supplier lifecycle E2E, full clinic/partner role matrix and independent external/operational acceptance.

---

## Security audit reconciliation — 2026-11-30 (RB-029 / RB-035, PR #353)

- **Audited source:** `drtamirlan911-cell/DentVision1`; candidate PR #353 / `integrate/jarvis-product-knowledge-20261125`; source HEAD before documentation: `87c3c5db2c741d8a543f34c9c3b48e8a735c9b74`. Master Spec v5.0 and Cabinet UX standard remain normative. PR OPEN / not merged.
- **RB-029 finding addressed in source:** the previous field cipher derived one AES-256-GCM key from a single `ENCRYPTION_KEY` without a ciphertext key ID. The candidate now supports V2 key IDs/keyring and old-key reads, plus authenticated `reencryptField` / medical-history rotation helpers. V2 writes are explicitly blocked until reader deployment is acknowledged.
- **Rollout remains intentionally gated:** no production or staging keyring was configured, no historical ciphertext was queried or counted, no backfill was run, and no key rotation was applied. The code-only gate is not evidence that all V2 readers are deployed or that old keys are retained in the real secret manager.
- **IIN is a separate boundary:** `Patient.iin` ciphertext is included in preflight and optional rotation; `Patient.iinHash` is not changed. Its HMAC pepper is derived from `ENCRYPTION_KEY`; changing that secret without a versioned blind index and dual-read/reindex plan would break IIN search and cross-clinic matching. A separate migration is still required before pepper rotation.
- **Backup export finding addressed in source:** previous endpoint returned a raw JSON object and UI incorrectly described field-at-rest encryption. Current export route requires `backup.read`, derives tenant branch scope from IAM and limits records to allowed branches/patients; exclusions are counted and surfaced. Download file uses client-side AES-256-GCM / PBKDF2 and a local passphrase. This protects the downloaded file, not database columns or in-memory API response; do not overstate it.
- **Backup restore remains unverified:** a decrypt helper exists for the envelope, but no complete restore/import wizard, schema migration compatibility check, isolated restore rehearsal, rollback validation or operational acceptance exists. Never label a downloaded encrypted export a verified disaster-recovery backup.
- **AI thread deletion note corrected:** current source already includes authenticated `DELETE /api/ai/threads/:threadId`. It verifies the exact caller and active workspace by deleting through a transaction predicate (`id + userId + clinicId`), cascades `AIMessage`, and creates a replacement thread. Missing/foreign IDs return 404. Existing threadLifecycle and AI store tests cover the service and client lifecycle; a new source-contract test pins route auth, scope and response behavior. This does not erase AI Memory, learning records, notifications, provider logs, audit metadata or other downstream copies.
- **RB-035 session check:** the auth middleware checks a DB-backed active UserSession for every non-guest authenticated request through shared `hasActiveSession`; missing session ID and revoked/expired/unverifiable sessions fail closed. Session tests bind both the session ID and user ID. Branch-scope source/tests continue to use live IAM/BranchMember and active branch state; JWT arrays alone are not authoritative.
- **RB-035 remaining:** no complete route × role × tenant × organization × clinic × branch × active/revoked/expired-session negative matrix has been accepted. Archive-history access is deliberately not inferred from membership; require an explicit separately authorized history policy. Additional partner branch and finance/diagnostic edge tests remain required.
- **Exact-head verification:** source HEAD `87c3c5db2c741d8a543f34c9c3b48e8a735c9b74` did not yet have completed CI / RB-034 evidence at checkpoint time. The documentation commit changes the HEAD; require fresh CI, Quality Gate, RB-034 and exact-SHA READY Preview after commit. Prior successful SHA evidence cannot certify current source.
- **Open evidence required:** approved staging inventory/count report (counts only, no identifiers), legacy worker drain, key/version/retention/old-key runbook, PHI consumer/serializer/export/cache/provider sweep, approved staging dry-run/backfill, exception ledger, backup/restore rehearsal, rollback, operator sign-off, legal/EDS and production reconciliation.
- No production/staging database, PHI, secrets/keys, external provider, legal signature or production deployment was accessed or modified. RB-029 remains P0/OPEN; RB-035 remains OPEN; release NOT READY.

---

## Audit reconciliation — 2026-11-29 (PR #353 platform-role return fix)

- **Canonical source:** `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`. Audited repository: `drtamirlan911-cell/DentVision1`; integration candidate PR #353 / `integrate/jarvis-product-knowledge-20261125`; source HEAD before this documentation commit: `3111683cdee829204954c98c740de9eff97e92df`. PR remains OPEN / not merged.
- **Historical audit status:** the saved `DentVision1_Audit_2026-11-29.md` classified the release NOT READY and recorded 25 failures on an earlier PR #353 Role & Context SHA. Those failures were not reproducible on later candidate head `e7fb325`, where exact CI, Quality Gate and RB-034 passed. Do not continue to report those 25 failures as current.
- **Resolved in candidate source and verified at `e7fb325`:**
  - Jobs header: header actions are constrained to a wrapping, width-bounded group so the title cannot be starved by an unbounded action row.
  - Super Admin tablet layout: statistics switch to responsive breakpoints and long amounts/labels wrap. Visual artifact at 820px shows all six metric cards readable and the MRR value fully visible.
  - Patient/student personal navigation: their sidebar cabinet shortcut goes to patient/student destinations and does not display an organization-connect action.
- **New issue found by visual review at `e7fb325`:** the role screenshots for `superadmin` and `support` showed “Подключить рабочий контекст” and clinic-oriented text although these are platform-level global roles. The prior Role & Context tests did not assert these two role variants.
- **Correction at current source HEAD `3111683`:** `EcosystemContextCard` returns superadmin to `/admin` and support to `/help?view=queue`; when no organization is active, these personal/platform routes take priority even if the account has organization memberships. Tests verify the routes, absence of the connect CTA and no spurious switcher opening for a Super Admin with multiple memberships.
- **Workspace switching review:** the active context is resolved from server-confirmed IAM identity, not stale profile claims. `switchWorkspace` hydrates the server-selected context and branch; the switch event resets all React Query data and AI state. Existing regression tests cover stale asynchronous switches, branch propagation and the cache reset. This is a UI/context correction, not a backend authorization change.
- **Previous exact-head evidence:** on `e7fb325f8abada2f695b8c339809aa6c2d9de78b`, CI [46277879563], Quality Gate [46277879584] and RB-034 [46277879561] succeeded. E2E: core 263 passed / 5 skipped; Browser UX 4; Mobile Design 16; Role & Context 148 passed / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed. These checks do **not** certify `3111683` or the later documentation commit.
- **Current verification gap:** exact-head CI / Quality Gate / RB-034 for `3111683` were not yet available when this entry was prepared. Vercel status was PENDING. The final documentation head must receive fresh required checks and a READY Preview; no older successful run or deployment may substitute.
- **Visual coverage limitation:** current artifacts cover the static seeded role accounts and selected desktop/tablet/mobile viewports. They do not prove all lifecycle screens for dynamically created supplier, academy, lecturer and employer workspaces.
- **Still OPEN / NOT READY:** RB-029 historical PHI inventory and data lifecycle/key/worker/restore evidence; RB-031 WebKit/CORS/WebSocket; RB-033 branch-protection proof; RB-035 complete route × role × tenant × branch × session negative matrix; D1/D2 staging/restore; legal/EDS; Kaspi provider; physical Android; DICOM/PACS/LIS; D10 settlement; Marketplace/Supplier returns and settlement; Academy/Community; employer lifecycle; public discovery; and clinical/mobile acceptance of the true 32-tooth odontogram.
- No production/staging DB, PHI, secret/key, provider, legal signature or production deployment was accessed or modified.

---

## Global navigation simplification — 2026-11-29 (PR #353)

- Consolidate primary navigation around the active context: current role tasks remain in the main sidebar; cross-ecosystem discovery links move to “Ещё в DentVision” while preserving their routes.
- Organization selector: show type + scoped role, provide search by name/type/role when more than four contexts exist, and visually select only the context confirmed by Auth state.
- Fix a single-membership edge case: a sole item in the fetched context list is not treated as active when Auth has no activeWorkspace. The user must select it, which executes switchWorkspace before navigating. This prevents a display-only selection from opening a protected route without the corresponding token/context.
- Mobile navigation continues to expose one role-specific “Кабинет” destination and opens the selector when context is unselected.
- Regression coverage includes explicit single-context selection and switcher search matching. Exact-head CI remains the verification gate; this source change does not certify production rollout.

---

## Cabinet navigation remediation — 2026-11-27 (PR #353)

- **Scope:** sidebar clarity, active-cabinet return path, multi-organization selection and role-specific partner navigation. The source contract is Master Spec 5.0 plus `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`.
- **Confirmed UX defects:** the shell had two competing return-to-cabinet controls; workspace switcher entries showed organization name and role but not organization type; diagnostic-centre menu links used query-backed tabs whose state needed a single, tested URL synchronization contract.
- **Source changes on the candidate branch:** consolidate the cabinet return into the persistent context card; keep organization switching as a separate action; show resolved organization type and scoped role in the switcher; use role-scoped navigation groups for diagnostic, laboratory, supplier, lecturer, academy and employer contexts; resolve dental/medical laboratory identity from scoped roles rather than a legacy global role; synchronize diagnostic workspace tabs to query state and browser history, with unauthorized tabs falling back to an allowed default.
- **Authorization boundary:** these changes do not grant new backend permissions. Sidebar visibility continues to use the active IAM page/permission surface, and each route/API remains responsible for enforcing organization, branch and role scope.
- **Regression coverage added/updated:** workspace-home resolution, mixed legacy dental-lab role lists, partner role menu visibility, query-backed navigation highlighting, allowed-tab resolution/fallback and context-card return/switch behavior.
- **Verification:** exact-head CI, Quality Gate, RB-034 and Vercel Preview must pass on the final PR #353 head after these code and documentation changes. No earlier green run certifies a later head.
- **Clinic employees:** add context-scoped menus for doctor, assistant/front desk, owner/manager and cashier/finance roles. The sidebar keeps the daily schedule/patient path short, exposes clinical records to roles whose IAM page surface includes them, and exposes team/stock/settings/finance only in the relevant role groups.
- **Dental-lab QC:** add a separate `canPerformQc` UI capability for the existing `QC_SPECIALIST` role, which already carries the backend `lab.manage` permission. It does not grant `canManageQc` (team, service pricing or technician assignment); backend authorization remains authoritative.
- **Academy:** remove placeholder content/assessment/certificate/schedule/finance/analytics links from the operational sidebar until those processes are implemented. Keep courses, students and team; synchronize `?tab=` selection when a deep-link changes.
- **Dental Lab OS:** synchronize role-allowed tabs to the query string and browser history; an unauthorized tab falls back to a role-allowed tab without changing organization.
- **Supplier/lecturer/medical-lab/diagnostic-centre:** the existing tab URL contracts are retained; direct sidebar destinations now map to actual implemented sections. No placeholder route is promoted as a completed process.
- **Diagnostic-centre employees:** split the side navigation for reception/operators, radiology staff, quality reviewers, finance staff and managers. Diagnostic finance staff return to the cashier and receive cashier/settlement/analytics links according to granted capabilities; reception gets a limited read-only finance link; diagnostic admin with billing.read only does not receive a cashier action.
- **Dental Lab QC queue:** add the dedicated `?tab=quality` view filtered to `status === 'qc'`, expose it only when `canPerformQc` is granted, and provide a direct menu/home route for QC specialists. Existing backend `/orders/:id/qc` authorization allows manager or QC specialist; the UI separates this action from team/service/shipping/finance administration.
- **Role-specific return paths:** active context returns to the actual employee start section (cashier, finance, quality, assigned production, shipping, results, or diagnostic worklist), not only the organization's generic root.
- **Protected partner routing:** `RequirePage` now recognizes the active scope for supplier, employer and lecturer routes; diagnostic nested routes are admitted only when the current URL matches a destination generated for the active diagnostic/lab role. This prevents the legacy global/clinic page list from redirecting a valid partner user to CRM after the sidebar link is clicked. Backend APIs remain the data/action authorization boundary.
- **Mobile return path:** the bottom navigation now replaces the generic clinic shortcut with a **Кабинет** item whenever an organization is selected. Its destination is computed from active workspace type + scoped role, including finance/QC/production routes. For an account with memberships but no active selection, the action opens the shared workspace selector. The cabinet active state spans the role's tabs while retaining the organization discriminator.
- **Mobile test coverage:** pin the role-aware return destinations for supplier, dental QC, medical-lab finance, diagnostic finance and clinic cashier, plus the no-active-context fallback.
- **Branch selection:** expose organization/branch selection for a single active organization as well as multi-organization accounts. An unselected context opens the picker instead of rendering a duplicate “connect organization” action.
- **Mobile bottom navigation:** add a persistent cabinet item for the active scope. It reuses the same role-specific home route as the desktop context card, remains active across tabs inside that organization, and opens the organization selector when memberships exist but no context is selected. The clinic and diagnostics shortcuts are hidden while a non-clinic partner is active or the context is unselected.
- **Scoped route authorization:** supplier, employer and lecturer entries are admitted only for the corresponding active scope. Diagnostic nested routes are admitted only when their actual URL matches an item generated for that active diagnostic/lab role; legacy global clinic pages cannot redirect a legitimate partner route back to CRM.
- **Role labels:** the active context card and workspace selector now prefer the selected membership role over the global account role. This prevents a person who is a clinic owner but a lab QC technician, for example, from seeing the wrong title after switching organizations.
- **IAM hydration fallback:** a clinic home button no longer points to `/` when the server page list is temporarily empty; it retains the role-derived clinic home until pages have loaded.
- **Sidebar focus:** only the current contextual group and its active destination are expanded by default; other partner groups remain collapsible on desktop and mobile.
- **Employer menus:** distinguish recruiters from viewers; recruiter navigation foregrounds candidate/interview flow, while viewer navigation stays read-only and status-focused.
- **Supplier employee split:** the owner receives the team-management sidebar link; the manager does not. A manager attempting a direct `?tab=team` deep link is returned to the overview instead of seeing an empty panel. Backend team endpoints continue to require the owner role.
- **Limit:** source-level navigation remediation does not certify every domain workflow as complete. The Academy placeholder sections and other domain lifecycle gaps remain governed by their existing release blockers; do not describe them as complete.

---

## Integration source audit correction — 2026-11-27 (PR #353)

- **Audited repository:** `drtamirlan911-cell/DentVision1`.
- **Candidate:** PR #353, branch `integrate/jarvis-product-knowledge-20261125`, current head at this checkpoint `0f6c877ee2ce56082c3ecadec2c781e636a2fc6c`; 143 commits / 150 changed files. PR remains OPEN and not merged.
- **Exact-head status at audit time:** Quality Gate SUCCESS; RB-034 SUCCESS; CI IN PROGRESS; Vercel SUCCESS. Updating the business and audit documents changes the PR head; fresh exact-head verification is required.
- **Partner economics correction:** the branch's previous v1.3 amendment incorrectly claimed CRM-only recurring SaaS and commission-only partner monetization. It is withdrawn. The active branch-priced vertical policy is monthly branch subscription **plus** transaction commission for Diagnostic / 3D centers, Medical Analysis laboratories and Dental laboratories. Clinic CRM SaaS remains separate. Marketplace, Academy and employer models remain vertical-specific.
- **Partner billing source reconciliation:** partner subscription invoice issuance, monthly invoicing cron / notifications, diagnostic and laboratory partner Finance UI, and separate commission billing are restored in this candidate. Monthly invoice scheduling does not mean automatic debit.
- **Marketplace buyer cancellation:** the earlier SHOP-013 404 finding is stale. The current API client issues `PATCH /api/shop/orders/:id/cancel`, the authenticated route calls the owner-scoped cancellation service, and `e2e/tests/marketplace.spec.ts` includes buyer cancellation, non-owner 404 and exact stock-restoration assertions. The UI action now fails closed when payment identifiers/outcomes are present and retries only a pending refund for an already-cancelled order. Exact-head CI/E2E confirmation is pending; online provider void/refund remains outside this cash-cancellation flow.
- **Branch isolation review:** patient creation uses selected or unambiguous permitted branch resolution; inventory writes use the selected branch or an explicitly unambiguous configured default and fail closed for an ambiguous multi-branch context; canonical organization-associated inventory branches are accepted through the shared ownership validator.
- **Patient portal / AI booking review:** AI slot lookup passes the session-linked patient ID; the service derives the persisted patient branch. Canonical organization-owned branches and the same resolved bookable-provider roles are used in both slot discovery and booking. Regression coverage is present.
- **Review findings:** the previously reported branch selection, canonical branch, patient-context slot lookup, provider-role and test-mock findings have corresponding source/test corrections. All PR review threads currently report resolved; this does not replace exact-head test completion.
- **Still OPEN:** RB-029 historical PHI inventory/cutover/key lifecycle/retention/export/deletion/backup-restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch-protection proof; RB-035 complete route × role × tenant × branch × session negative matrix. D1/D2 staging/restore, legal/EDS, Kaspi provider, physical Android, diagnostics/LIS, D10 settlement, Marketplace/Supplier settlement/returns, Academy/Community, employer lifecycle and public discovery remain open or partial. A procedural WebGL 3D odontogram is now implemented in this candidate for permanent and primary FDI dentitions; exact-head CI, browser visual review, per-tooth morphology validation, mobile performance/accessibility and clinical acceptance remain open, so the release blocker is not closed.
- **Release classification: NOT READY.** No staging/production database, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified.

---

## Historical integration source audit — 2026-11-26 (pre-correction snapshot)

- **Audited repository:** `drtamirlan911-cell/DentVision1`.
- **Main baseline:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`; PR #352 is merged.
- **Candidate:** PR [#353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, verified code SHA `96ef732508d3097ef0466018aa4831b129a4e895`, 100 commits ahead / 0 behind main, 126 changed files. Candidate remains OPEN and is not merged. PR #351 remains OPEN/DRAFT and is not a separate merge target because #353 reconciles its non-overlapping changes after #352.
- **Exact source checks:** CI [45626319064], Quality Gate [45626319150], RB-034 [45626319094] all SUCCESS on `96ef732508d3097ef0466018aa4831b129a4e895`; all CI jobs succeeded. E2E breakdown: Core 262 passed / 5 skipped; Browser UX 4; Mobile Design 16; Role/Context 147 passed / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed. PR review has 0 unresolved threads.
- **Preview limitation:** no Vercel deployment exists for `96ef732508d3097ef0466018aa4831b129a4e895`; combined status fails at the build-rate-limit gate. The latest READY deployment in the branch history references older SHA `8133e87f0d5b69de4d1e8104157c7127122dcf31`, so no visual/runtime claim is made for this candidate.

### Source areas reviewed in PR #353

- **Branch isolation:** appointments, analytics, CRM operations, treatment cases, diagnostics, inventory, medical/dental laboratory, patient portal and patient routes now use current server-resolved branch membership and fail-closed scope rules. Default branch selection is not an authorization shortcut; ambiguous or stale selection must deny writes.
- **Booking and waitlist ownership:** branch columns are additive; backfill is based on persisted patient/appointment/unique-staff relationships only. Ambiguous historical mappings remain NULL instead of being guessed.
- **Dental lab order ownership:** the migration adds a persisted branch key, backfills only from a linked patient in the same clinic, and enforces active branch / clinic or canonical clinic-organization consistency at write time. Patientless legacy orders are not assigned a guessed historical branch.
- **AI Product Knowledge:** approved local guide retrieval uses lexical scoring and no external embedding request for user text. Guide content is explicitly reference material, not policy or a permission source; actual capability list and tool calls remain server-controlled.
- **Model routing:** modality/capability metadata is explicit; image input requires a verified vision-capable model, otherwise the path fails closed. Transcription/provider errors no longer write raw response bodies or raw exceptions to logs.
- **Partner workspace summaries:** supplier, diagnostic center, dental lab, medical lab, lecturer, student and employer read tools validate the active organization or entity membership and return minimized operational projections. They are read-only and do not close partner workflows, sign results, trigger payments, change stock or alter vacancies.
- **AI Employee:** the scope resolver is a prerequisite only. The existing ledger remains clinic-only; cross-partner task queues are not enabled until the schema, event, approval, audit and UI contracts are migrated together.

### Findings and release state

- Two former P1 review findings in PR #353 (canonical branch contract test and queued mock cleanup) were already fixed in the candidate source; exact-head CI passed. All review threads are now resolved.
- **RB-029 remains P0/OPEN** for historical PHI inventory, worker drain, key lifecycle/rotation, retention/export/deletion, encrypted derivatives, backup/restore/rollback and approved staging reconciliation.
- **RB-031, RB-033 and RB-035 remain OPEN or not fully evidenced** for WebKit/CORS/WebSocket, repository branch-protection proof, and the full patient-route × role × tenant × branch × session negative matrix.
- D1/D2 staging/restore; legal/EDS and signature evidence; official Kaspi merchant/callback evidence; Android physical-device acceptance; D10 settlement; full diagnostics/medical-lab production integrations; Marketplace/Supplier returns and settlement; Academy/Community; employer lifecycle; public discovery; and true 32-tooth WebGL odontogram remain open or partial.
- No staging/production database, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified. Additive migrations ran in isolated CI E2E only.
- **Release classification: NOT READY.** This audit entry proves source checks for the stated candidate SHA, not preview, staging, provider, legal, mobile or production readiness. The documentation-only commit that adds this checkpoint must receive fresh exact-head checks.

---

## RB-035 source review update — 2026-11-19

- PR #350 / security/rb035-inactive-branch-access-main-20261119 remains an open candidate based on main da1257fc650f536c76583bdff570906290b92bcd. No merge to main has occurred.
- Confirmed and addressed the clinic branch archive gap in runtime auth, refresh, IAM switching, branch endpoints, UI and four data-scope resolvers. Archive preserves patient/financial history and membership rows; access is re-enabled only after authorized restoration.
- Expanded review also found branch-level omissions in diagnostics dashboard aggregates and medical-lab detail reads. Dashboard totals/status/overdue/recent now share the active branch allow-list used by the referral catalog. A clinic actor can read a medical-lab order only when the order clinic matches the active clinic context and the patient branch is allowed; membership in a second clinic alone is insufficient. Laboratory organization context remains separately supported.
- Legacy/canonical branch membership drift was also found: clinic branch assignment routes previously updated only ClinicMember while canonical workspace switching checked BranchMember. The candidate now synchronizes both in one transaction on assignment, enable, disable and unassign. IAM/auth allow a legacy assignment only when the branch is active and belongs to the exact clinic. If organization_id is non-null, it must match the Organization; fallback to clinic_id is permitted only when organization_id is null and clinic_id equals Organization.originalId.
- Branch E2E uses the real owner-facing branch assignment API to assign doctor-a, issues a branch-scoped token, archives the branch, asserts stale-token denial, refreshes the token to drop the branch claim, restores the branch, and switches the doctor back using the preserved assignment.
- Tests now cover four executable scope resolvers, auth refresh and recovery, route-order authorization, legacy/canonical assignment synchronization, dashboard branch scoping, medical-lab direct access and the branch lifecycle E2E.
- **Verification pending:** exact-current-HEAD CI, E2E, Quality Gate, RB-034 and Preview must all finish. Older SHA runs do not count for the latest branch head.
- RB-035 is still not fully closed: full patient/clinical/billing route × role × tenant × clinic × branch × active/revoked/expired-session matrix, partner branch coverage and separately authorized archive-history access remain outstanding. Release remains NOT READY.

---
## Current security continuation — 2026-11-19

**Current main:** `da1257fc650f536c76583bdff570906290b92bcd`  
**PR #349:** merged as `da1257fc650f536c76583bdff570906290b92bcd`; exact head `3dd1d17bc1978a0f7d695adbadc59969950505cf` passed CI [44376106619], Quality Gate [44376106517] and Vercel Preview. AI Admin booking raw exception logging is fixed and covered by a PHI-free log regression test. RB-029 overall remains P0/open.

### RB-035 archived branch revocation — candidate
- Finding: `branches.active=false` hid the UI control but did not consistently revoke stale JWT branch claims or stored assignments in auth and all data-scope readers.
- Candidate branch: `security/rb035-inactive-branch-access-main-20261119`, based on current main.
- Runtime candidate validates active branch state; stale archived-branch JWTs cannot authorize operational requests; refresh drops the inactive branch claim; Patient, Finance, Diagnostics and Inventory ignore archived assignments.
- Branch endpoints reject archived workspace open, context switch, default selection, staff assignment and membership re-enable. Owner/admin settings access and reactivation remain available. History and assignment rows are preserved.
- UI adds restore and client-side guards, with backend enforcement remaining authoritative.
- Tests cover recovery policy, auth refresh, four actual data-scope helpers, route contract and E2E direct API denial/restore.
- **Verification pending:** no exact-head CI/E2E yet. RB-035 remains OPEN for full patient-route × role × organization × clinic × branch × active/revoked/expired-session matrix and historical archive-read policy.
- No schema migration, patient history movement/deletion, PHI operation or staging/production write.

Other open blockers: RB-029 historical PHI/key/retention/backup/restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection; D1/D2 staging; legal/EDS; Kaspi evidence; Android physical runtime; diagnostics/medical lab; Dental Lab D10; Marketplace/Supplier; Academy/Community; employer operations; public discovery; 32-tooth odontogram. Release **NOT READY**.

## Cabinet usability / domain completeness reconciliation — 2026-11-20

**Audited repository:** `drtamirlan911-cell/DentVision1`  
**Audited main baseline:** `758ffe7f39112848df701a8b988f44af03845597`  
**Candidate branch:** `fix/partner-workspace-context-ux-20261120`  
**Normative source:** `docs/DENTVISION_MASTER_SPEC.md` v5.0  
**Detailed acceptance contract:** `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`

This checkpoint records a durable user priority: every existing cabinet must be understandable to its intended role and usable from first entry through workflow close-out. It is not sufficient for a route, tab or dashboard to exist.

### Candidate implementation delta — 2026-11-20

The current branch extends the audited main baseline in three bounded areas. This is source evidence only; the exact latest SHA has not yet passed all release checks.

- **Medical Laboratory:** separate PersonRole-derived capabilities for technician, quality controller, validator and laboratory doctor; fail-closed lab context resolution; order-bound complete result submission; independent QC and validator sign-off; reasoned QC failure; rework snapshots that preserve prior values and attribution before clearing current results; role-aware workspace controls and event timeline. Candidate E2E exercises the complete exception and happy paths. Full LIS accession, barcode/scan chain of custody, aliquots, analyzer/equipment/calibration, critical-result acknowledgement, settlement and mobile acceptance remain open. **Classification remains PARTIAL.**
- **Student OS / Academy:** public paid-course preview before purchase, closed-content entitlement boundary, confirmed-payment refresh, server-authoritative lesson progress and exam-based certificate issue/verification; candidate E2E covers preview, paid entitlement and student-to-student isolation. Full academy-owner cohorts, attendance, assignments, purchase/refund history and mobile acceptance remain open. **Classification remains CANDIDATE IMPLEMENTATION.**
- **Career OS / Employer:** employer-side application detail now returns event, interview and offer responses; the employer pipeline renders candidate answers and status; E2E covers invitation → application → interview → offer → explicit contract-required boundary. Signed employment contracts/EDS, hiring/employee record, onboarding, consent-aware communications, matching and Android remain open. **Classification remains PARTIAL / CANDIDATE EXTENSION.**

**Verification note:** predecessor `7c9a91de068d30371aa95e4f0a1f12077b4f6958` passed TypeScript but exceeded the configured ESLint warning budget by one warning (14 vs max 13). The two new Medical Lab hook warnings were corrected in the subsequent candidate. Fresh CI, Quality Gate, partner lifecycle E2E, browser UX/mobile/role and visual checks remain mandatory; no merge or release conclusion is inferred.

### 1. Source inventory evidence

The generated main System Map at this baseline reports 69 mounted routers, 703 unique handlers, 665 registered HTTP routes, 97 routes without a detected web/mobile consumer and 150 Prisma models. This confirms broad technical surface area, not complete user journeys.

The repository contains separate diagnostic-center, medical-laboratory, dental-laboratory, supplier, shop, academy, lecturer, employer, clinic, CRM, patient, finance, BI, community, support, administration and AI modules/workspaces.

### 2. Current depth classification

| Cabinet | Source evidence | Classification |
|---|---|---|
| Diagnostic center | Organization-scoped referral/worklist; role-aware acceptance → schedule → arrival → acquisition; assigned-radiologist signature; immutable signed-report versions, reasoned correction and re-delivery; operational vs clinical detail projection; canonical role permissions; private S3 attachments with audited five-minute download links; Part 10 DICOM validation and Study/Series/SOP metadata index; manager-only operator/radiologist assignment | PARTIAL — network DICOM DIMSE, DICOMweb, PACS/VNA archive/viewer and decoded volume rendering, modality worklist, malware scanning/retention, equipment calibration/maintenance, structured report conformance and exact-head release evidence remain required |
| Medical laboratory | Separate workspace and routes; organization-scoped role capabilities; order-bound complete results; independent QC and validator release; QC failure/rework with prior-result snapshots; separate doctor interpretation; candidate end-to-end workflow | PARTIAL — barcode/accession scans, complete chain-of-custody and aliquots, QC/calibration programme, analyzer/equipment integration, critical-result acknowledgement, settlement, mobile and exact-head release evidence remain required |
| Dental laboratory | Independent lab order and production workspace, technician assignment, production statuses and manager-controlled six-point QC; fail state can enter remake | PARTIAL — closed-loop remake authorization/feedback, shipping/tracking/proof-of-delivery and full invoice/settlement/payout close-out remain open per the dental-lab contract |
| Marketplace / Supplier | Public shop and supplier workspace with catalog, sales, stock, returns, promotions, analytics, checkout and refund-related server logic | PARTIAL — full seller verification, multi-seller fulfillment, carrier delivery evidence, RMA and seller/platform payout reconciliation remain open |
| Academy / Lecturer | Course catalogue/enrollment/lecturer workspace with courses, analytics and profile, plus payment foundations | PARTIAL — owner/cohort/group roster, attendance, assessment/grading, certificate governance and complete sales/refund/lecturer payout workflows remain open |
| Student OS | Personal learning workspace; public safe paid-course preview; entitlement-gated materials; server-authoritative progress; exam-based certificate issue/verification; isolated candidate E2E for learner ownership and privacy | CANDIDATE IMPLEMENTATION — exact-head CI/E2E and complete cohort/calendar/homework/purchase/refund/mobile journey remain to verify |
| Employer / Career | Main has employer context, vacancies and scoped applications; candidate branch adds separate invitation, interview, offer and candidate workspace paths | PARTIAL / CANDIDATE EXTENSION — contract/EDS verification, hired-employee record, onboarding and exact-head security/mobile E2E remain open |
| Clinic / doctor / reception / patient / finance / BI / community / platform admin / AI | Existing modules and routes are present | AUDIT REQUIRED PER ROLE — no completeness inferred from route existence |

### 3. UX-wide requirements now tracked

- Every workspace needs a persistent organization/branch/role header, contextual Command Center, primary queue, scoped search, complete work-item detail/timeline and next valid action.
- High-frequency roles need task-first mobile flows, practical scanning/file capture, safe interruption/resume and clear loading/empty/error/offline states.
- All workflow transitions need server authorization, explicit state machines, idempotency, actor/time evidence, notifications and cross-cabinet handoff.
- Patient, student, candidate, buyer and seller data remain personal/organization-scoped; switching context never leaks or destroys history.
- Financial operations must close through shared payment, refund, settlement, payout and reconciliation evidence, not a dashboard-only revenue number.
- AI may explain, navigate and draft, but it must remain inside the active context and cannot bypass protected clinical, legal or financial confirmation.

### 4. Execution decision

The standing contract is recorded in:
- `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`;
- `docs/DENTVISION_MASTER_SPEC.md` §5.3 reference;
- `DENTVISION_EXECUTION_PLAN.md` standing cabinet quality directive.

The 2026-11-21 candidate diagnostic-center delta adds a state-controlled operational queue, scoped clinical work-item detail, center price snapshot, role-gated result signing/release, staff and equipment assignment, and audited handoffs. These source changes do not establish a DICOM/PACS integration, an actual modality worklist, or clinical accreditation. The later DICOM increment validates uploaded Part 10 file metadata and indexes Study/Series/SOP records linked to the private S3 object; it is not DIMSE/DICOMweb interoperability or a PACS/viewer. The current candidate further adds row-locked, immutable signed-report versions, mandatory correction reasons, assigned-radiologist-only amendments, audit evidence and mandatory re-delivery after a delivered report is amended. This is a planning/source-audit checkpoint only. No live DICOM/PACS endpoint, lab analyzer, barcode printer/scanner, carrier, payment provider, EDS signature, production database or patient data was accessed or certified. Each cabinet remains PARTIAL or AUDIT REQUIRED until its exact-head tests, real integration evidence and operator acceptance pass.

---

## Current source reconciliation — 2026-11-18 (post PR #348 merge)

**Audited repository:** `drtamirlan911-cell/DentVision1`  
**Current main snapshot:** `7289f369b1effa28db94e3e1e4541e4500bc5ee0`  
**Normative product target:** `docs/DENTVISION_MASTER_SPEC.md` v5.0  
**Source-of-truth hierarchy:** Product DNA → Master Spec → Execution Plan → verified Context; this current addendum supersedes the historical candidate overlays below where they conflict.

### 1. Merge and exact-head evidence
- PR #346 (AI few-shot/active-workspace scope) merged as `4bbd61a339d5f3c4d40d1d5990f633a7b9a87864`.
- PR #347 (AI Admin external-identifier encryption/blind index and guarded backfill) merged as `ad2b8651432073ba3c1426a59f3b31f704479557`.
- PR #348 (Master Spec reconciliation, employer/Jobs, organization/legal scope) merged as `7289f369b1effa28db94e3e1e4541e4500bc5ee0`.
- PR #322 merged as `462c6fcc1994c345b51feabff5f2357debdfffba`; it is isolated Codespaces/devcontainer setup, not a product-cabinet feature.
- PR #348 exact head `3647184c2f082486614d676981eab55b99546f99`: CI [44128085041](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085041), Quality Gate [44128084855](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084855), RB-034 [44128084888](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084888), Android [44128085039](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085039) and Vercel Preview all succeeded. Unit suite: 2,702 tests / 303 files. E2E gates: Core 253 / 5 skipped; Browser UX 4; Mobile Design 16; Role/Context 139 / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI and Visual Release Gate passed.
- This proves the source/test state for PR #348 HEAD. It does not prove production/staging, legal, provider, data backfill, key rotation, backup/restore or physical-device operations.

### 2. Current employer / Jobs parity
The old main-baseline finding that employer registration/workspace is absent is superseded. Merged source now includes:
- first-class EMPLOYER Organization and active workspace context;
- scoped employer_owner / employer_recruiter / employer_viewer roles and invitations;
- JobVacancy → employer Organization relationship;
- employer-owned vacancy/application/candidate reads and constrained, audited application status transitions;
- employer workspace and active-context page gating;
- legal publication/discovery gate requiring approved verification and both legal signatures;
- E2E for employer onboarding, recruiter invitation, applicant pipeline and cross-employer isolation.
**Classification: PARTIAL.** Interviews are not real scheduled calendar records, offers/contracts are not a durable formal lifecycle, vacancy edit/close, candidate consent-aware communications, vacancy-specific matching and employer Android cabinet remain incomplete. Employer and partner legal templates remain DRAFT / require legal review; the publication gate must stay closed.

### 3. Previous parallel branch reconciliation
- PR #330 merged as `2ff887f4944cb1eb8c0e05001fbcc44ef9abde09`; PR #331/#332 integrated PR #328 workspace-picker and PR #329 medical-history-envelope work into that candidate before it merged. Do not replay the old integration branches.
- PR #333 was closed without merge and is based on a stale branch. Its source change to `llm.service.ts` and focused test file are already present on current main; the source blob for `llm.service.ts` matches the closed branch. Do not merge its 24-commits-behind branch wholesale. Its only remaining difference is a historical Execution Log note.
- No current open PRs were returned immediately after PR #348 merge; the new RB-029 source correction is being prepared on a single bounded branch.

### 4. Newly confirmed RB-029 log-path gap (candidate fix pending)
A source-only review of AI Admin persistence/log paths found:
- `llm.orchestrator.ts` logs a fixed, PHI-free message on provider failure.
- `webhook.gateway.ts` logs fixed error messages; webhook/provider exception bodies are not printed.
- `queue/message.worker.ts` logs fixed status text and persists diagnostic details through `failMessage()`, which encrypts the error field.
- `conversation.manager.ts` encrypts external identifier, message and escalation content according to rollout policy.
- **Exception:** `llm/tools/book_appointment.tool.ts` logged the raw caught exception using `console.error('[book_appointment] Error:', err)`. Since the booking path handles patient name and phone, and Prisma/provider exceptions can expose query context, this violates the RB-029 PHI-free logging rule.
- Candidate branch `security/rb029-ai-admin-booking-log-redaction-20261118` removes raw error logging, retains a fixed diagnostic event, and adds a regression test with patient name/phone embedded in a synthetic exception. Exact-head CI is pending; do not count this as resolved until verified.

### 5. Current remaining gaps
- **RB-029 / P0:** compatibility dual-write for AiAdminSession.externalUserId remains intentional until all legacy webhook/queue workers are drained. No strict cutover or historical backfill was executed. Historical Patient/AI derivative PHI inventory, key rotation/reindex, old-key handling, retention/export/deletion, backup/restore, rollback and approved staging reconciliation remain open.
- **RB-035:** full patient-route × role × organization × clinic × branch × active/revoked/expired-session negative matrix remains open.
- **RB-031 / RB-033:** WebKit OPTIONS/CORS/WebSocket evidence and main branch protection/required checks are not verified. Rulesets returned empty; classic branch-protection API returned HTTP 403 to this integration. Repository-admin evidence is required.
- **D1/D2:** trial read-only / archive retention code and E2E exist, but approved staging migrations, before/after counts, restore and rollback proof remain open.
- **Diagnostic center / medical lab:** modality/worklist/report chain and specimen accession/chain-of-custody/QC/authorized release remain partial.
- **Dental laboratory / D10:** remake, dispatch/shipping/proof of delivery, service/pricing, invoices, paid settlement/payout/refunds/chargebacks, durable notifications and full owner/technician/QC/finance/mobile parity remain partial.
- **Marketplace / Supplier:** seller KYB, multi-seller fulfillment, paid-order refunds/returns and procurement/ledger reconciliation remain partial.
- **Academy / Community:** full academy owner/cohort/assessment/certificate/finance and community follow graph/thread/media consent/moderation remain partial.
- **Public discovery / clinical UX / Android:** resource-specific public organization/professional/service pages, real 32-tooth WebGL odontogram, and physical Android install/runtime remain unverified.

### 6. Release judgment
The repository is a substantial platform foundation but **does not meet all Master Spec 5.0 cabinet Definition-of-Done requirements**. Employer/Jobs source parity improved and is now tested; it is not a complete hiring operation. Green PR-head CI is not live operational evidence. Release remains **NOT READY**.

# DentVision System Audit

## Current source reconciliation — 2026-11-17

**Audited repository:** `drtamirlan911-cell/DentVision1`  
**Main source snapshot:** `462c6fcc1994c345b51feabff5f2357debdfffba` (includes merged PR #347 and isolated Codespaces PR #322)  
**Normative product target:** `docs/DENTVISION_MASTER_SPEC.md` v5.0  
**Method:** read-only source comparison across the canonical product/AI/CRM/Marketplace/School/Community/Jobs specs, IAM and branch contracts, legal/economics/security documents, route tree, representative frontend workspaces, backend routers/services, Prisma-linked model usage, E2E suites, Android source inventory, generated System Map and exact-main GitHub CI/Quality Gate.

This checkpoint supersedes the September 28 baseline and the October/November historical matrices below where they conflict with the current source. It does not certify production deployment, staging data migration, live payment-provider behavior, or Android device runtime.

### 1. Current technical inventory and verification boundary

| Evidence | Current source result | What it proves / does not prove |
|---|---:|---|
| Backend routers mounted | 69 | Server module breadth; not completeness of workflows |
| Unique route handlers | 695 | Backend API inventory |
| Registered HTTP routes | 655 | Mounted endpoint inventory |
| Routes without a detected web/mobile consumer | 98 | Potential integration/consumer gap; requires per-route triage |
| Prisma models | 150 | Persistence model count; not data integrity or runtime evidence |
| Background jobs | 12 | Scheduled/worker inventory |
| Frontend route declarations in `src/index.tsx` | 248 | Static route declarations |
| Route declarations using `<Navigate>` | 162 | Redirect/alias declarations; not all are defects |
| Markdown documents in repository tree | 104 | Documentation inventory as of the audited source tree |

**Historical exact-main evidence:** CI [43496476996](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/43496476996) and Quality Gate [43496477034](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/43496477034) passed on the previous baseline `4bbd61a`. PR #347's own exact-head CI and Quality Gate passed before its merge. An exact-head CI/Quality Gate run for current main `462c6fc` was not independently verified in this checkpoint; these checks do not certify production/staging/device/provider operations.

### 2. Cabinet-by-cabinet implementation classification

Status vocabulary: **Implemented slice** means a real workflow with source and test evidence exists; **Partial** means the cabinet has working components but misses one or more Master Spec Definition-of-Done stages; **Not verified** means available evidence is insufficient. No cabinet is marked complete merely because its route renders.

| Participant / cabinet | Confirmed implementation in current source | Current classification | Remaining material gaps |
|---|---|---|---|
| Clinic owner / director | CRM pages for schedule, patients, cases, staff, inventory, billing/cashier, documents, treatment plans, marketing and settings; clinic owner E2E journeys | **Partial** | One owner Command Center across operations, approvals, branches and partner bottlenecks; full branch-level visibility for every clinical/financial record; end-to-end growth and reconciliation |
| Doctor | Patient/clinical case, visit, treatment-plan, dental-chart and diagnostic referral surfaces; clinical AI tools; doctor-scoped diagnostic sign-off | **Partial** | Full clinical graph continuity, confirmed specialist AI workflows, full imaging/3D and offline/mobile parity; not all treatment stages are proven by one E2E journey |
| Reception / administrator | Schedule, patient inbox, reminders, patient creation and appointment APIs; Reception persona and appointment tools | **Partial** | Durable communications/WhatsApp status and exception queue, waitlist/no-show automation, fully demonstrated role-specific scope across web/mobile |
| Diagnostic center / radiologist | Diagnostics workspace with referrals, calendar, results, services, payments/cashier, finance/team tabs; AI result draft and doctor/partner signing contracts | **Partial** | Complete modality/equipment/room worklists, acquisition and viewer, RIS/PACS/DICOM interoperability, complete radiology SLA/report/economics lifecycle |
| Medical laboratory | Separate workspace; order/result detail, sample collection/receipt, processing, result, verification and interpretation endpoints | **Partial** | Canonical accession and chain-of-custody, explicit QC/reject/recollect/release gates, equipment/reagent inventory and validated settlement; current lifecycle does not yet prove the full Master Spec specimen state machine |
| Dental laboratory / technician | Independent partner workspace, assigned work orders, technician assignment, production states, event history, QC checklist/sign-off, remake/delay states; PARTNER-003 E2E | **Partial — QC implemented** | Remake authorization/feedback closure, dispatch/shipping/pickup tracking and proof of delivery, independent services/pricing, invoice/payment/settlement/payout/refund, complete owner/manager/technician/designer/QC/finance matrix and mobile acceptance |
| Supplier / manufacturer | Supplier workspace with product/catalog CRUD, stock, orders/status, promotions, analytics, wallet/payout request, delivery zones and insights | **Partial** | Full seller onboarding/KYB to verified catalog publication, complete fulfillment/returns/refunds, provider-backed settlement and partner-margin/ledger reconciliation; manufacturer is currently grouped into supplier UX |
| Academy owner / lecturer | Learner School catalogue, courses, webinars, office courses, textbooks, enrolments, exams, certificates, tutor/homework review; lecturer workspace for offers/profile/payouts | **Partial** | Distinct academy-owner operating centre, cohort/student/assessment/content pipeline, complete live/practical/certificate verification, finance settlement and organization-wide progress evidence |
| Student / professional learner | School course discovery, enrolment, lesson/exam/certificate surfaces and professional profile connections | **Partial** | A complete learning-to-credential-to-profile-to-job loop, independently verified certificate trust and progress lifecycle |
| Patient / buyer | Patient portal, treatment presentation, booking, Shop orders/favorites, profile and notifications; consumer context policy for Academy/Shop | **Partial** | One personal command center for appointments/results/payments/messages/orders, patient access/export/consent/deletion lifecycle and complete consumer audience-negative tests |
| Employer / recruiter | Employer self-service registration API and basic Jobs listing/application APIs; Employer is an onboarding intent | **Incomplete / Partial** | The frontend employer intent currently routes to `/jobs`; vacancy creation is not demonstrably gated by an employer/recruiter workspace. Backend Jobs router has only list, own applications, employer register, generic create and apply handlers. Missing employer inbox, application status pipeline, interviews, offers, hired/rejected, vacancy edit/close, recruiter permissions and hiring E2E |
| Job seeker / candidate | Jobs listing/search/city filter, resume-style post, application and own-application listing | **Partial** | Candidate profile/preferences, saved jobs, matching/alerts, messages and complete application-state lifecycle |
| Community participant | Feed, thread/media-kind posts, likes, saves, comments, DM unread/conversations/messages | **Partial** | Follow graph, nested thread/reply model, stories, media upload/moderation/consent and professional-discovery controls are not proven as a coherent social network |
| Marketplace buyer | Catalog/product, checkout, orders, favorites, supplier directory and buyer cancellation | **Partial** | Cancellation is intentionally restricted to pending COD/no-payment-intent orders; provider-confirmed void/refund for paid/processing online orders, multi-seller fulfillment/returns and full CRM procurement reconciliation remain incomplete |
| Finance / partner finance | Wallets, transactions, partner economics dashboards/reconciliation/transparency, ledger health, commission rules, payouts and expenses | **Partial** | Complete accepted → paid → settled evidence for medical analysis and dental lab, provider callbacks, refunds/chargebacks and reconciled organization-specific commercial ledgers |
| Platform Superadmin | Admin console, platform finance, BI, security/compliance, audit, AI governance, ops/support surfaces | **Partial** | Complete control-plane negative authorization tests, verified administrative runbooks and audited live legal/verification/payment operations |
| Legal / trust operations | Legal routes, template/document/partner/consent structures, partner agreement/DPA/NDA/SLA and signature evidence concepts | **Partial / runtime not verified** | Versioned auto-package issuance, authority proof, Kazakhstan-compatible electronic-signature provider verification, renewal/suspension/termination and live legal-evidence lifecycle |
| Android | Native Kotlin app with repositories/APIs and screens across CRM, diagnostics, Shop, School, Jobs, Community, supplier, finance, profile and AI; separate Android CI builds preview APK | **Broad surface; parity/runtime not verified** | Actual install/device-runtime test, role/context journeys, parity against each web capability, offline support boundaries, device-specific accessibility and final release evidence |

### 3. Confirmed information-architecture breaks

The Master Spec allows canonical route aliases when they lead to the same real workflow; it does not allow an alias to masquerade as an implemented capability.

The current `src/index.tsx` route tree declares 248 routes, including 162 redirects. Several target routes that represent distinct public/discovery entities currently redirect to generic destinations:

- `/organizations` and `/organizations/:organizationId` redirect to `/settings`, so the Master Spec organization discovery/public profile contract is not delivered at those canonical destinations.
- `/professionals/:professionalId` redirects to `/profile`, so a public professional detail route is not implemented there.
- `/services/:serviceId` redirects to `/shop`, not a service-specific detail destination.
- Many `/medical-lab/*`, `/dental-lab/*`, `/academy/*`, `/employer/*` and `/business/*` declarations intentionally consolidate to a workspace route. They must be counted as implemented only when the selected workspace exposes the relevant queue/tab/action—not just because the redirect resolves.

Do not mechanically create a separate page for every target route. Reconcile each path to one canonical workspace, tab, entity view or explicitly gated capability; preserve one source of domain truth.

### 4. Cross-cabinet findings

**Identity / onboarding.** `src/pages/Onboarding.tsx` is a real unified entry supporting creation of clinic, diagnostic center, medical lab, dental lab, supplier and academy organizations, plus personal professional, patient, jobs, student and employer intents, invite lookup and join. This is a significant implementation, not an absent feature. The remaining gaps are the incomplete Master Spec organization taxonomy (e.g. medical organization/professional group/manufacturer as distinct first-class types), and the employer intent's route/API integration into an employer workspace and recruiter lifecycle. `src/components/OrganizationOnboarding.tsx` is an older narrower CENTER/LAB flow and must remain a domain-specific adapter, not be confused with the unified entry.

**Active context / IAM.** The unified Person/PersonRole/Organization foundation and partner role registry exist. The branch contract explicitly states that branch management is ahead of branch propagation to all clinical/operational records; branch objects alone are not proof of cross-branch isolation for patients, appointments, inventory, billing, lab orders and analytics. The full negative matrix remains a release requirement.

**AI operating layer.** The eight operational personas and a registry/orchestrator/tool execution path exist in source, including streamed provider responses and confirmation-aware actions. This is beyond a decorative chatbot. It does not prove every role-specific task has an active tool and E2E path, that every domain receives its own queue-aware AI, or that the entire AI agent DAG/governance/long-term memory contract is complete. Legacy clinic-only fallbacks and all persisted PHI readers/writers remain subject to the RB-029 scope audit.

**Clinical graph.** Clinic → diagnostics and clinic → dental-lab handoff are represented by shared entities and partner workflows. Clinical continuity is not yet proven for every chain in Master Spec §12 (diagnosis → imaging/AI findings → plan approval → procedures → lab/materials → payment → follow-up/outcome).

**Economics.** Financial surfaces exist, and the canonical policy correctly prohibits recognizing dental-lab commission at delivery alone. Dental-lab delivery is operational completion, not a settlement event. The medical-analysis and dental-lab settlement paths still need durable provider-backed evidence and reconciliation.

### 5. Release and security posture

- **RB-037 clinical diagnostic sign-off:** resolved in merged code and exact-head CI/E2E; do not leave older lower sections marking it open. Current evidence is recorded in `docs/security/RB-037_CLINICAL_DIAGNOSTIC_SIGNOFF.md` and the reconciled blocker register.
- **RB-029 PHI:** remains P0/open. New-write encryption improvements and guarded backfill utilities do not prove historical inventory, key lifecycle, retention/export/deletion, backup/restore, rollback and approved staging reconciliation. No historical PHI backfill was executed as part of this audit.
- **D1/D2 trial/archive, RB-031 WebKit/CORS/WebSocket, RB-033 repository branch protection, RB-035 full role/tenant/branch/session negative matrix, official Kaspi merchant contract/callback, Android device runtime, and D10 remaining lab operations** remain open/partial pending their specific evidence. Do not close them using an unrelated main CI pass.
- PR #347 is now merged into main; its source protections and guarded backfill tools are present. RB-029 remains P0/open until worker drain/strict cutover, historical PHI inventory/backfill, key lifecycle, retention/export/deletion, backup/restore and staging reconciliation have operational evidence.
- No production/staging database, medical record, key, secret, payment provider, live contract or deployed runtime was modified or queried.

### 5A.1 Candidate remediation overlay — PR #348 (not merged)

The preceding Jobs/employer gap analysis is correct for the audited `main` baseline SHA, but the same audit branch now contains a candidate implementation that addresses the structural gap. Do not continue repeating the old main-baseline finding as the current branch state.

- Employer self-service creates an `EMPLOYER` Organization and returns the canonical organization context.
- Employer owner/recruiter/viewer roles and scoped invitations are wired into IAM.
- Job vacancies have an additive `employerOrganizationId` relation; employer listing, candidate discovery, application reads and constrained application transitions are organization-scoped and audited.
- A dedicated employer workspace is mounted at `/employer`; the E2E candidate covers onboarding, invitation, authorization boundaries, legal activation, pipeline and cross-employer isolation.
- Publication/candidate discovery require verified lifecycle and legal owner/platform signature state. The repository's legal templates are still DRAFT, so the gate is intentionally closed until authorized legal approval and signature evidence exist.
- Candidate verification on the previous PR #348 HEAD: backend/frontend lint, lint-test and Quality Gate passed; the E2E job's first suite failed while later role/context and visual/owner gates were still in progress. The documentation-only follow-up changes require a fresh exact-HEAD CI. Employer status therefore remains **candidate implemented / E2E not yet certified**.

This overlay does not change the historical main-baseline inventory above, and it does not authorize merging PR #348 or activating real employers before legal review.


### 5A.2 Latest candidate correction — PR #348 (2026-11-17)

- On pre-sync HEAD `f05a38ccdefc292c90008f3411f2fe601e84709f`, Quality Gate [44126395133](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44126395133) passed and Vercel Preview was SUCCESS. Full CI/E2E, Android and RB-034 were not verified on that exact SHA.
- The concurrent Jobs application E2E exposed a real runtime defect: `pg_advisory_xact_lock` returns PostgreSQL `void`; using Prisma `$queryRaw` caused deserialization failure and HTTP 500. The route now uses `$executeRaw`; the route contract test matches Prisma semantics and the employer E2E still verifies duplicate submission behavior.
- Partner onboarding E2E now waits for HTTP 201 and verifies the persisted canonical IAM context, organization scope, owner role and default branch after navigation. It tests durable state rather than a response-body timing assumption.
- The candidate branch is being reconciled with merged main history without dropping the EMPLOYER Organization/vacancy relation or legal-owner controls. Fresh exact-head CI/E2E/Android/RB-034 evidence is required after synchronization.
- Candidate remains **Partial / not release-certified**: approved employer/partner legal templates, interview scheduling, formal offer/contract records, vacancy edit/close, consent-aware candidate communications, vacancy-specific matching and Android employer workspace remain incomplete.

### 5A. Additional cross-cutting findings — documents, Jobs and AI Employee

**Legal documents and partner activation.** The repository contains 16 Legal Engine Markdown files: the registry, patient personal-data/AI consents, partner agreements, DPA, NDA, SLA, marketplace offer and public policies. The inspected registry and templates declare `status: DRAFT` and `requires_legal_review: true`. These are template assets, not approved/effective agreements or proof of a valid signature/consent workflow. The legal partner lifecycle must remain a release blocker until counsel approves applicable versions, published-only template selection is verified, signer authority/evidence is tested, and an appropriate Kazakhstan-compliant signature/acceptance method is approved. Never auto-promote a draft to published/approved in code.

**Jobs / employer identity is a structural gap, not just missing tabs.** Current `JobEmployer` bootstrap creates an Organization with `type: CORPORATE`, `originalType: JobEmployer`, a Person, and a PersonRole. However:
- `dentvision-backend/src/modules/iam/contexts.ts` does not map `CORPORATE` / `JobEmployer` to a first-class employer scope.
- The employer bootstrap creates PersonRole without organization `scopeType`, `scopeId` or canonical `scopeKey`, while the current organization-context resolver expects organization-scoped roles.
- `JobVacancy` has only `userId` and optional `clinicId`; it does not have a canonical employer Organization relation/owner field.
- Generic authenticated `POST /api/jobs` creates a vacancy or resume from caller-supplied `clinicName` without a verified employer/recruiter context. The backend has no employer-owned vacancy inbox, application status mutation, interview, offer or hire lifecycle endpoints.
- The frontend employer intent routes to `/jobs`, and current generic post UI does not prove integration with `/api/jobs/employers/register`.

This requires a bounded identity/schema/API/UI/E2E implementation before claiming an employer workspace. Do not fix by trusting a clinic/company name string or adding a global role fallback. Preserve candidate resume posting as a separate, privacy-scoped capability.

**AI Employee work queue exists, but is not ecosystem-wide.** The durable `ai_employee_tasks` table/migrations, service, event subscriber, idempotency index, clinic-scoped approval routes and frontend API/panel component exist. The subscriber preserves event provenance and intentionally avoids copying the raw event payload into another JSONB row. However the task input/table require `clinicId`, the subscriber ignores events without `event.clinicId`, and both task API endpoints require `req.user.clinicId`. This does not provide first-class work queues for independent diagnostic centers, medical/dental laboratories, suppliers, academies or employers. The task panel/component exists, but mounting as the default home surface in every participant workspace is not proven by the audited route component. Keep classification **implemented clinic slice / ecosystem coverage partial**.

**Document-age reconciliation.** `docs/AI_REPORT.md`, `docs/REFACTOR_PLAN.md` and `docs/TECH_DEBT.md` originate from July 2026 and contain pre-migration architecture/backlog claims that no longer match current paths/runtime; the AI report and the June/July technical debt list must not be used as live defect inventories. `docs/CONTINUATION_STATE.md` is a September 14 checkpoint for branch `feat/iam-role-matrix-v2` / PR #275 and is historical, not the active continuation source. The October/November RBAC, auth and compliance audit tables also contain historical gap rows; each requires current-source revalidation before reopening a defect.

### 6. Audit conclusions and execution priority

**The repository is a substantial platform foundation, but it does not yet meet all Master Spec 5.0 Definition-of-Done requirements.** The main gaps are end-to-end workflow depth, first-class partner operations, employer/job lifecycle, public discovery, role/branch isolation, full financial settlement and measured runtime parity—not merely missing screens.

Execution order:

1. Keep RB-029/P0, active-context IAM and all clinical/financial write boundaries fail-closed; complete historical PHI inventory and approved staging plan before backfill.
2. Complete the partner/branch negative IAM matrix and verify WebKit, CORS/WebSocket and repository protection separately.
3. Close medical-lab chain-of-custody/validation/release and diagnostic-center modality/worklist/report lifecycle.
4. Finish dental-lab remake, delivery logistics, service/pricing, invoice/settlement/payout and durable notifications; preserve the settlement-only economics boundary.
5. Complete employer/recruiter onboarding, permissions and application pipeline; correct vacancy publication authorization before expanding Jobs.
6. Complete Marketplace refund/fulfillment and Academy economics/credential lifecycle.
7. Reconcile public organization/professional/service discovery routes with real pages or explicit product decisions.
8. Verify Android preview install/runtime and compare the same role/workflow matrix with web.
9. Finish route/visual/accessibility/performance and all remaining release evidence on one exact final HEAD.

A document-only source audit does not qualify any cabinet as production-ready. Use the Master Spec DoD chain for every new closure claim.

---


**Date:** 2026-09-28  
**Audited ref:** `refactor/master-spec-v5-organization-scope`  
**Audited HEAD:** `b976272185cd7222c479a3bb0d237ec1523c2505`

## 1. Authority hierarchy

The audit uses this hierarchy:

1. `docs/00_CONSTITUTION/02_PRODUCT_DNA.md` — constitutional quality law.
2. `docs/DENTVISION_MASTER_SPEC.md` — canonical product/system truth, v5.
3. `DENTVISION_EXECUTION_PLAN.md` — sequencing and Definition of Done.
4. `DENTVISION_CONTEXT.md` — verified current state.
5. `DENTVISION_EXECUTION_LOG.md` — evidence/history.
6. `docs/business/DENTVISION_PARTNER_ECONOMICS.md` — economic policy.
7. Bounded IAM, branch, lab, legal, Android, design and security contracts.
8. `docs/SYSTEM_MAP.md` — generated code facts, not product direction.

Historical/superseded documents must not override the hierarchy above.

## 2. Target product

The intended output is not a clinic CRM with extra tabs.

DentVision is a **Dental Operating System and ecosystem for the whole dental industry**:

- one identity;
- multiple authorized organization/workspace contexts;
- organization and branch as security boundaries;
- role and permission scope per active context;
- one shared domain state;
- one AI/action layer;
- progressive disclosure rather than a feature catalog;
- first-class clinic, professional, patient/buyer, diagnostic center, medical laboratory, dental laboratory, supplier/manufacturer, academy/lecturer/student, employer/job-seeker and platform contexts;
- workflow-first cabinets rather than CRUD page collections;
- AI Workspace as the primary product surface;
- dedicated operational UIs that remain excellent when AI is unavailable;
- shared web/mobile business capabilities;
- auditable clinical, financial, legal and cross-organization workflows.

The canonical workflow shape is:

`Identity → Active Workspace → Organization → Branch → Role → Permission → Data Scope → AI Context → AI Session → Tool → Audit → E2E → Visual Evidence → Release`

A cabinet is complete only when:

`Entry → Context → Permission → Home → Queue → Entity → Workflow → Persistence → Notification → Finance/Outcome → Audit → Mobile → E2E`

## 3. Current architectural baseline

The repository already contains a substantial foundation:

- 68 mounted backend routers;
- 665 unique backend route handlers;
- 629 registered HTTP routes;
- 148 Prisma models;
- 12 background jobs;
- canonical Organization/Person/PersonRole IAM primitives;
- partner-specific IAM roles;
- branch authorization infrastructure;
- diagnostics, medical-lab and dental-lab lifecycle services;
- Marketplace, Academy, Jobs and Community APIs;
- AI OS orchestrator, role/persona registry, permission-gated tools and confirmation flow;
- patient portal;
- legal/trust routes;
- Finance and settlement infrastructure;
- web and Android surfaces.

This is a large implementation base, but repository breadth is not equivalent to product completeness.

## 4. Critical mismatches

### AUDIT-P0-01 — Product IA is still structurally clinic/legacy-route centered

**Evidence**

The Master Spec defines first-class contextual cabinets and target routes for Practice, Diagnostics, Medical Laboratory, Dental Laboratory, Business/Supplier, Academy, Professional/Jobs and Administration.

The current web route tree contains 96 declared React routes and is still centered on:

- `/crm/*`;
- `/diagnostics/*`;
- `/supplier`;
- `/school/*`;
- `/jobs`;
- `/community`.

The canonical target route inventory contains 165 routes. Exact-ish comparison finds only a small subset represented by the current route names; most target cabinet routes are not present as canonical routes.

This does **not** mean every target route must become a separate React page. The Master Spec explicitly allows reconciliation and progressive disclosure. It does mean the current information architecture has not yet been reconciled into the target cabinet model.

**Impact**

The application can still feel like several legacy modules mounted beside a CRM instead of one operating system with contextual cabinets.

**Required direction**

Do not create 165 pages mechanically. Map every target capability to a single canonical workspace/queue/entity/workflow and explicitly document which target routes are aliases, tabs, or intentionally consolidated surfaces.

---

### AUDIT-P0-02 — Self-service onboarding is not yet one unified frontend onboarding engine

**Evidence**

The Self-Service Organization OS requires one account → organization → membership model for all supported participant types.

The backend has a substantial `POST /api/organizations/self-service` implementation covering clinic, diagnostic center, medical/dental laboratory, supplier and academy organization creation.

The current `OrganizationOnboarding.tsx` UI, however, accepts only `CENTER` or `LAB` modes and creates only `diagnostic_center` or `medical_lab` organizations. Other participant onboarding remains in separate flows/components.

The current route tree also has no canonical `/onboarding`, `/organizations/new`, `/organizations/join` or `/context` routes described by the Master Spec; `/my-clinics` and other legacy/partner flows perform parts of that job.

**Impact**

The backend is moving toward the canonical Organization OS, but the user experience is still fragmented by participant type.

**Required direction**

Create one participant/intent onboarding engine with domain adapters. Preserve existing endpoints as compatibility adapters, but make the user journey converge on one model.

---

### AUDIT-P0-03 — AI OS has a canonical orchestrator, but legacy clinic-only AI paths remain active

**Evidence**

The current AI stack contains a strong OS layer:

- `ai/os/orchestrator.ts`;
- active organization/workspace context;
- role-aware tool access;
- confirmation-gated mutations;
- tool provenance;
- verification loop.

However, parallel AI infrastructure still requires clinic scope:

- `ai/types/ai.types.ts` defines `AIContext.clinicId` as mandatory;
- `ai/core/context.manager.ts` loads a Clinic and resolves clinic access;
- `ai/memory/memory.engine.ts` keys durable memory by `clinicId`;
- `ai/ai.routes.ts` contains clinic-only behavior for briefing, proactive alerts, digital twin, insights and several memory/learning paths;
- the same route file still constructs fallback clinic contexts and legacy `clinicId` session scopes.

The newer AI OS correctly distinguishes `organizationId`, `organizationType` and active workspace, but the older service surface remains a competing context model.

**Impact**

A non-clinic user can enter the new organization-aware AI path while parts of memory, briefing, insights or proactive behavior remain clinic-shaped. This directly conflicts with the Master Spec rule that AI context must follow the active organization/workspace and must work across first-class cabinets.

**Required direction**

Finish the AI context consolidation:

`User → Active Workspace → Organization → Branch → Role → Permission → AI Context → AI Session → Tool`

Use organization/workspace identity as the canonical memory/session boundary and keep clinic IDs only as domain identifiers where the underlying clinical model still requires them.

---

### AUDIT-P0-04 — Android is not yet the ecosystem client defined by the product contract

**Evidence**

`android/README.md` explicitly describes the native client as a **clinic CRM**.

The Android navigation catalog is dominated by the 19 CRM sections: schedule, patients, visits, medical card, dental chart, treatment plans, documents, finance, inventory, lab, staff, reminders, workflow, etc.

Android does have diagnostics, supplier, lecturer, school and operator routes, but it is not structurally equivalent to the web's ecosystem shell. The documented Android navigation still uses clinic-first assumptions and explicitly separates the clinic CRM as the core application.

The Master Spec and Product DNA require mobile to expose the same business capability through appropriate interaction patterns, with active organization/context visible and role-specific cabinets.

**Impact**

The mobile product is not yet a true mobile DentVision ecosystem client; it is primarily a clinic CRM client with selected ecosystem extensions.

**Required direction**

Make Android consume the same canonical IAM/context contracts as web and define mobile cabinet entry for every first-class participant type. Do not duplicate the backend or invent a second permission model.

---

### AUDIT-P0-05 — Partner workspaces exist, but several first-class workflows are still consolidated into generic Diagnostics/Lab surfaces

**Evidence**

The web contains real components:

- `DiagnosticWorkspace`;
- `MedicalLabWorkspace`;
- `DentalLabPlatform`;
- diagnostic referrals/results/calendar/statistics;
- dental-lab production/QC/remake/delay transitions;
- medical-lab specimen/result lifecycle.

But routing still exposes the laboratory side primarily through `/diagnostics/lab` and aliases such as `/diagnostics/lab-dashboard`. `LabDashboard.tsx` selects Medical Lab vs Dental Lab vs generic lab behavior internally.

The Master Spec defines dedicated first-class cabinets for Diagnostic Center, Medical Laboratory and Dental Laboratory, with distinct operational queues and workflows.

**Impact**

The underlying domain depth is ahead of the visible IA. A laboratory participant can still experience the product as a generic diagnostics sub-area rather than its own operating environment.

**Required direction**

Keep the existing lifecycle/domain implementations, but expose them through canonical contextual workspaces. Do not duplicate data models.

---

### AUDIT-P0-06 — Release evidence is not equivalent to product completion

**Current CI evidence**

- Quality Gate #4055: successful on HEAD `b976272185cd7222c479a3bb0d237ec1523c2505`.
- CI #3373: still running at the time of this audit.
- Frontend lint, backend lint/typecheck and lint/test portions of CI are already successful.
- E2E is still running; browser UX, mobile, role/context, visual-agent, business-owner, organization lifecycle and final visual evidence steps have not yet completed.

**Repository release blockers**

`docs/RELEASE_BLOCKERS.md` still lists open/in-progress P0 blockers for:

- medical/dental laboratory authorization/runtime verification;
- unnamed interactive controls;
- undersized mobile touch targets;
- complete visual/design evidence;
- browser role/context regression;
- mobile laboratory drawer visual recheck.

**Impact**

A green quality gate or build is not sufficient evidence that the whole Master Spec cabinet/product definition is complete.

**Required direction**

Keep release status gated on the complete E2E + browser + visual + security + production evidence chain.

## 5. Major P1 mismatches / incomplete depth

### AUDIT-P1-01 — CRM is implemented but remains only partially at the full Practice OS depth

The current CRM has substantial real screens and APIs: schedule, patients, cases, cashier/finance, inventory, documents, dental chart, treatment plans, lab, reminders, workflows and patient inbox.

However the Master Spec Practice cabinet also requires a coherent Today/Command Center, cases, diagnostics, lab, communications, branches, team, finance, analytics and AI as one contextual operating environment.

The current implementation still exposes these as `/crm/*` pages and a legacy CRM navigation model rather than a unified Practice cabinet.

The correct next step is IA/workflow consolidation, not replacing the existing CRM data model.

### AUDIT-P1-02 — Marketplace procurement and CRM restock need stock-safe close-out

The CRM Inventory page already uses the canonical shared cart store to add a matched Marketplace product and open checkout; the previous product/search-only description is stale. The candidate correction calculates the clinic's required quantity against the seller catalog stock and the same product's existing cart quantity, then applies the increment in one cart-store update. Partial availability is surfaced before checkout rather than adding more units than the catalog snapshot shows.

**Remaining:** marketplace stock can change after the catalog snapshot, so checkout remains the server-authoritative availability and price gate. Supplier allocation, substitutions, approval limits and purchase-order/invoice reconciliation still require their own workflows. This uses the existing cart/order source of truth and does not create a second procurement model. Exact-head CI/E2E and UX acceptance are required before closure.

### AUDIT-P1-03 — Academy has real learning primitives, but the full acceptance contract remains unproven

The current course UI supports lessons, video/text/PDF/test/exam/quiz/homework, enrollment, payment, progress, exams, certificates and an AI tutor call.

The Academy specification still marks these acceptance areas incomplete:

- Video + PDF + Test + Exam + Certificate as one complete flow;
- live sessions;
- practical assignments;
- AI Tutor in the full lesson context;
- local/international lecturer publishing;
- office-course registration/certification;
- owner visibility of employee progress.

The implementation should be tested end-to-end before these are considered complete; do not infer completion from the presence of UI controls.

### AUDIT-P1-04 — AI Agents OS is not yet at the documented multi-agent depth

The current registry/orchestrator is real and useful, but the bounded AI specification explicitly records gaps:

- no full DAG decomposition;
- no parallel agent chains/merge/conflict resolution;
- no separate Diagnosis/CBCT/Surgery/Prosthodontic/Orthodontic agent depth;
- incomplete Procurement/Supplier/Logistics agent layer;
- incomplete Course Builder/Mentor/Certification agent layer;
- no full Workflow/Scheduler server agent layer;
- no Knowledge Graph/Research agent layer;
- registry remains substantially hard-coded.

This is a documented product-depth gap, not a release-blocking reason to rewrite the current orchestrator. The next implementation should deepen the existing registry/tool architecture.

### AUDIT-P1-05 — Canonical schema migration is not finished

`docs/UNIFIED_SCHEMA_DEPRECATION.md` explicitly defines Phase C as module-by-module migration from legacy Clinic/ClinicMember/SupplierMember/DiagnosticCenterMember/LaboratoryMember/Lecturer reads to Organization/Person/PersonRole.

The current code still contains deliberate legacy compatibility reads. Examples include:

- AI context workspace inventory;
- branch authorization for legacy clinic branches;
- domain models whose source-of-truth identifiers remain `clinicId`;
- legacy partner membership fallback.

This is acceptable during Phase B/C, but it means the canonical Organization graph is not yet the sole runtime source of truth.

Do not drop legacy tables until all modules are migrated and regression-tested.

### AUDIT-P1-06 — Organization/branch support is ahead of its visible product surface

The backend has canonical branch CRUD, authorization, member assignment, workspace entry, archive semantics and branch billing policy.

The web exposes organization/branch settings through the Settings surface rather than the canonical target route structure. This is acceptable as progressive disclosure, but the full Owner → Organization → Branch → Staff → Operational workspace vertical slice remains release-gated in the Execution Plan.

### AUDIT-P1-07 — Workspace switcher vocabulary does not cover the full Master Spec organization taxonomy

The current web `WorkspaceSwitcher` explicitly models:

`CLINIC, DIAGNOSTIC_CENTER, LABORATORY, SUPPLIER, LECTURER, ACADEMY, PARTNER, EMPLOYER`

The Master Spec organization model also defines:

`MEDICAL_ORGANIZATION, MANUFACTURER, EDUCATION_CENTER, PROFESSIONAL_GROUP`

These types are not first-class in the current switcher.

The correct solution is not to add empty menu entries. Add them only together with real workspace templates and workflows.

There is also a concrete route mismatch: the switcher sends `ACADEMY` contexts to `/school-workspace`, while the current web route is `/school/workspace`. This must be corrected or explicitly aliased.

## 6. Product areas that are materially present

The audit does not classify everything as missing. The repository already has meaningful implementation in:

- public-first Welcome and authenticated AI entry;
- CRM core workflows;
- treatment cases and treatment plans;
- dental chart persistence;
- diagnostics referral/result lifecycle;
- medical laboratory lifecycle;
- dental laboratory production lifecycle;
- supplier workspace;
- Academy course/enrollment/exam/certificate/tutor surfaces;
- Marketplace catalog/cart/checkout/order surfaces;
- Jobs and Community real API workflows;
- patient portal;
- organization/branch IAM;
- audit/compliance infrastructure;
- legal/trust backend lifecycle;
- AI OS orchestration and confirmation gates;
- Finance/settlement foundations.

The problem is the distance between these implemented vertical pieces and the single coherent operating-system experience defined by the canonical documents.

## 7. Documentation audit


**Candidate context-integrity correction — 2026-11-23:** the shared switcher previously fell back to the first non-clinic or first available membership when the active identity did not match. It now delegates fallback selection to the tested `selectWorkspaceContext` helper and shows no active workspace when identity is stale or multiple memberships are ambiguous. This change fixes unsafe selection; it does not create missing workspace templates for the organization types still listed above.
### DOC-01 — Canonical hierarchy is not completely clean

The root README and Master Spec state that the Master Spec is the single normative Product/System source of truth.

At the same time, `docs/spec/README.md` calls the older platform specification “Canonical Product Specification”.

The older `docs/spec/*` documents contain useful bounded requirements and acceptance criteria, but their authority should be explicitly subordinate to the Master Spec unless intentionally reconciled.

### DOC-02 — Some release/status documents are historical snapshots

Several dated constitution/release notes contain older commit/run references. They should remain evidence/history, not be interpreted as current state.

The current state must come from HEAD + fresh CI/runtime evidence + `DENTVISION_CONTEXT.md` updates.

### DOC-03 — Generated facts and normative judgments are correctly separated

`SYSTEM_MAP.md` states that it contains code-derived facts and that judgments belong in `SYSTEM_AUDIT.md`. This audit establishes that missing artifact and follows that separation.

## 8. Target architecture for the next phase

The repository should converge on one runtime graph:

`Identity
→ Active Workspace
→ Organization
→ Branch
→ Role
→ Permission
→ Data Scope
→ Domain Entity
→ Workflow Queue
→ AI Context
→ AI Session
→ Tool/Action
→ Confirmation
→ Execute
→ Verify
→ Audit
→ Notification
→ Finance/Outcome`

The web and Android surfaces should be projections of this same graph, not separate product architectures.

### Priority order

1. Finish current CI and close the remaining release-gate evidence.
2. Remove the remaining AI clinic-only context/session/memory paths from the canonical AI execution surface.
3. Finish unified Organization/Person/PersonRole migration module-by-module without destructive legacy-table removal.
4. Make onboarding one participant/intent engine.
5. Reconcile web IA into canonical contextual cabinets without creating duplicate pages/models.
6. Make diagnostic center, medical lab and dental lab distinct first-class workspaces over the existing domain models.
7. Complete Marketplace procurement loop and Academy acceptance matrix.
8. Bring Android to parity with the ecosystem context model.
9. Finish legal/trust, finance and branch vertical-slice production evidence.
10. Only then perform final visual/mobile/production release certification.

## 9. Post-audit corrections already applied

The following concrete findings were corrected after the initial audit:

- AI streaming session persistence now uses the same canonical `aiSessionScope(req)` as normal AI queries, so supplier/lecturer/other organization sessions are not re-saved under a null/stale clinic scope.
- AI memory list/delete/clear and feedback persistence now use the active AI workspace scope instead of raw `req.user.clinicId`.
- AI Workspace visibly shows the active workspace name, not only `clinic.name`.
- Academy context switching now uses the canonical `/school/workspace` route.
- The old `/school-workspace` path is retained as a redirect alias to prevent stale links/bookmarks from becoming a dead route.

These fixes reduce the current AI/context and routing gaps, but they do not close the broader P0/P1 items described above.

## 9.1 Convergence fixes after the first audit

Additional implementation now in the branch:

- Added a canonical `/onboarding` entry using the existing backend self-service Organization API for clinic, diagnostic center, medical laboratory, dental laboratory, supplier and academy creation.
- The onboarding surface supports both Create and Join-by-invitation and therefore converges participant onboarding on Organization → Person/PersonRole → Branch rather than maintaining separate registration products.
- Critical inventory restock now enters the existing Marketplace cart and checkout when a deterministic product match exists.
- Mobile workspace switching copy no longer tells non-clinic users to “create a clinic”; it uses organization-neutral terminology.
- AI optional sidecars no longer invalidate the authenticated session when their best-effort requests receive an authorization error.

## 9.2 Jobs employer vertical slice — candidate branch PR #348

This section records candidate-branch implementation, not the audited `main` baseline above and not a production/release certification. The branch remains a Draft pull request until exact-head checks and review are complete.

**Implemented in the candidate source**
- Employer onboarding creates a first-class `EMPLOYER` Organization through the canonical self-service Organization flow and issues an active organization context.
- Employer access is organization-scoped. The owner/recruiter/viewer role family is governed by the existing IAM permission model; invitations cannot grant owner or platform roles.
- Vacancy publication and employer candidate discovery require the employer lifecycle/verification state and the required owner/platform signature flags. Public employer vacancy discovery independently checks active lifecycle, verification, ecosystem visibility and both legal signature flags.
- The employer workspace supports status display, vacancy creation/listing, per-vacancy applicant inbox and valid application-stage transitions: `new → reviewing → interview → offer → hired`, with rejection available from the allowed stages.
- Candidate resume publication remains a separate `kind=resume` flow. The employer resume API returns a limited field projection rather than candidate email/user identifiers.
- Vacancy creation and application-status changes write their audit events inside the same Prisma transaction as the business mutation. Candidate resume creation and first application submission have now been brought under the same transaction/audit contract; idempotent retries that return an existing application do not create duplicate audit events. Dedicated route tests cover all four write paths and audit failure behavior. Exact-head CI remains the release verification gate.
- Candidate application retries are serialized with a transaction-scoped PostgreSQL advisory lock keyed by vacancy and user. This closes the concurrent double-submit race without assuming historical duplicate rows can be safely deleted or applying an unverified unique-index migration. The route contract test checks lock-before-read ordering; the employer E2E now submits two requests concurrently and expects one persisted application (201 + 200 with the same ID).
- Legacy clinic employer context is now revalidated against `Clinic.active` even when a canonical Organization context is present. Public Jobs discovery includes legacy clinic vacancies only while their clinic is active; unscoped historical user-created vacancies are excluded, while ownerless platform seed listings remain visible. Contract tests cover the inactive-context denial and public-query predicates.

**Android parity correction (candidate branch)**
- The web Jobs page now exposes a separate candidate entry point for resume publication and an owned-resume list with an open/closed visibility control. Backend `GET /api/jobs/me/resumes` and `PATCH /api/jobs/me/resumes/:id/status` are owner-scoped; visibility changes and their audit events share one Prisma transaction. The E2E lifecycle covers owner isolation, close/hide from employer discovery, and re-opening.
- Candidate application tracking is now connected to the backend pipeline: `GET /api/jobs/me/applications` returns only the authenticated user's applications plus a restricted public vacancy summary; the web Jobs page renders each current stage (new, reviewing, interview, offer, hired or rejected). The employer stage mutation remains the single source of truth. E2E checks the candidate-visible status before the pipeline starts and after every employer transition; the response omits candidate user IDs/emails and employer organization internals.
- The Android Jobs screen exposes the public market, text/city search, own applications, application submission and candidate resume publication. It still lacks the owned-resume list/visibility control and the employer workspace, verification status, employer vacancy inbox and pipeline.
- Source review found that the former Android post form also exposed a “Вакансия” choice but sent it to generic `POST /api/jobs`. That route deliberately rejects vacancy creation; only candidate resumes are accepted there. The Android form is now explicitly resume-only, its generic request defaults to `kind=resume`, and the non-persisted free-text “your name” field was removed because the backend derives the candidate name from the authenticated account.
- A second response-contract mismatch was corrected: the resume-create route returns `{ ok, data }`, unlike the flat Jobs list/apply routes. Android now decodes the `ApiEnvelope<JobVacancy>` and unwraps it via `apiCall`; a decoder contract test covers the actual response shape.
- Candidate visibility changes accept only `open` or `closed`; the update is constrained by both the authenticated user ID and `kind=resume`. Another user's resume, or a vacancy, returns 404. Repeating an unchanged status does not write a duplicate audit event.
- Added `JobsRequestContractTest` to protect the mobile generic-post contract. This is a safety correction, **not** completion of the Android employer cabinet. A mobile employer workspace must later bind to the active Organization context and use the verification-gated employer endpoints; it must not bypass legal/RBAC gates.

**Evidence and remaining limits**
- `e2e/tests/jobs-employer.spec.ts` contains `JOBS-EMPLOYER-001`: employer onboarding, recruiter invitation/context, legal activation gate, vacancy creation, candidate resume publication/discovery, application pipeline, cross-employer isolation and public-visibility revocation.
- Candidate discovery is now integrated into the verified web employer workspace: it loads open resumes and supports client-side filtering by title, name field, city, description and tags. It deliberately does not expose candidate email/user IDs in the resume catalogue. However, this is not AI matching: `GET /api/jobs/employer/resumes` still returns all open resumes ordered by creation time, without vacancy-specific ranking, server-side filters, saved searches or candidate contact/consent workflow.
- `JobApplication` persists a status string; the current data model does not establish separate interview scheduling/calendar records or structured offer/acceptance/contract records. The `interview` and `offer` values are pipeline statuses, not completed interview/offer workflows.
- Vacancy edit, close/archive and a complete vacancy lifecycle are not present in the current employer route/UI slice.
- `interview` and `offer` are pipeline status values only: there are no separate interview scheduling/calendar or formal offer/acceptance/contract records yet.
- Messaging and candidate-facing status notifications, saved searches, favorites, job alerts and a complete communication/consent lifecycle are not proven by the current Jobs E2E.
- The E2E legal activation step changes settings directly in its isolated CI database. It proves the publication gate but does not prove real signer-authority verification, an effective legal-package lifecycle or a Kazakhstan electronic-signature provider. The legal/trust release blocker above remains open.

**Classification:** the employer vertical slice has advanced from the main-baseline `Incomplete / Partial` description to **Partial with a verified source/E2E candidate implementation**. It is not a complete Professional/Jobs cabinet under Master Spec §20–21 until the remaining discovery, interview/offer, vacancy-lifecycle, communication, audit and mobile acceptance criteria are closed.

## 9.3 Organization-scoped legal authority — candidate branch

- Legal partner onboarding, document regeneration, partner data mutation and document signing now require explicit legal-owner authority in the active Organization scope. Generic clinic administration or ordinary membership does not implicitly confer signing rights.
- Owner resolution is type-specific: clinic owner/org-owner; diagnostic-center owner; medical/dental laboratory owner; employer owner; partner org-owner; supplier owner membership plus scoped seller identity; Academy canonical `ownerId` plus scoped lecturer identity.
- Legal package type now follows the canonical Organization type: diagnostic center, medical laboratory vs dental laboratory, supplier company and Academy no longer silently receive a clinic agreement profile. Employer and generic Partner retain their actual type but currently have no approved matching agreement template; this remains a legal/product blocker rather than being disguised as a clinic contract.
- A legacy unscoped legal partner record is no longer used as a fallback when an active Organization context exists. This prevents an owner of Organization A from accidentally reading or mutating an unrelated legacy legal package while operating in A. Legacy unscoped reads remain possible only when no Organization context can be resolved; write routes still require a resolved Organization and authorized owner.
- The `/onboard` endpoint now checks organization legal-owner authority **before** returning an already-existing legal package; previously, the existing-package fast path could disclose the package to any authenticated organization member. Regression coverage verifies the denial.
- Contract test `legal.partner.routes.context.test.ts` verifies both organization-context isolation and the owner check before returning an existing package.
- This is an authorization correction, **not** legal-readiness certification. The legal registry documents remain drafts pending counsel approval, actual signer-authority verification, effective consent/versioning and Kazakhstan EDS/provider integration.

---

## 9. Audit conclusion

The current application is **a substantial but incomplete DentVision platform foundation**.

It is not yet the final product described by the Master Spec.

The largest remaining gap is not raw feature count. It is **coherence**: one identity, one active context, one ecosystem, one workflow model and one AI/action layer must become the visible and runtime structure across every participant type.

The next work should therefore prioritize architectural convergence and vertical workflow completion over adding more isolated screens.


## Workspace branch selector cache — 2026-12-09 (PR #355)

**Finding:** `src/components/WorkspaceSwitcher.tsx` used `['workspace-branches', organizationId || scopeId]`. `src/app/providers/WorkspaceQueryResetBridge.tsx` resets the cache on active workspace change, but `logout` in `src/store/auth.store.ts` does not emit that event or clear the QueryClient. A second user logging into the same organization during the cache window could reuse the first user's branch options.

**Correction:** commit `fc8491b5335b9f8714209882516f86fca14d0f44` adds `buildWorkspaceBranchesQueryKey`, keyed by user ID, active membership ID, scope type/ID, organization ID, branch ID and scoped role; `WorkspaceSwitcher` uses it and `workspaceContext.test.ts` covers user, membership and role isolation. Server authorization remains authoritative.

**Verification:** exact current PR #355 HEAD and all CI/Quality/RB-034/Preview results must be checked after the documentation update. This does not close RB-035 or alter release readiness. No production/staging access or writes were performed.


### 2026-12-09 follow-up — authenticated identity cache boundary

- Expanded the cache correction beyond the branch selector. `WorkspaceQueryResetBridge` now observes the authenticated user ID; whenever it changes (sign-out, sign-in or account replacement), the bridge cancels active queries and clears the shared QueryClient so legacy query keys cannot retain the previous account's data.
- Added a component regression test that seeds workspace/clinic query data under user A, switches the auth store to user B and asserts the complete query cache is empty.
- Kept the identity-scoped branch query key as defense in depth. Workspace/branch switching still uses the existing context-switch reset flow.
- Code checkpoint: `c6193b4f044deadc9b59eff25e4caa62f2b0ad15`; branch at pre-documentation verification: `c6193b4f044deadc9b59eff25e4caa62f2b0ad15`. Exact-head checks observed before this documentation update: RB-034 Context Diagnostic: in_progress; CI: in_progress; Quality Gate: in_progress. This documentation update changes the HEAD, so the required suite must be checked again on the resulting SHA.
- This is a frontend cache-isolation safeguard, not a replacement for API-side IAM. RB-035 and all outstanding release blockers remain OPEN/PARTIAL; release remains **NOT READY**. No production/staging data, PHI, secrets or provider operations were accessed or changed.


### 2026-12-09 follow-up — mutation callback isolation and dental-lab finance role

- Codex acknowledged the remediation request but then reported that its usage limit had been reached. Its reported SHA `377cf30d50c8488abcf6d3b2c773e4c7daa80af2` is not fetchable from this repository; the summary was not treated as an integrated code change.
- Implemented directly on the existing `feature/medical-lab-role-queues-20261204` / PR #355 branch. `useDataQuery` now captures the authenticated user, active membership, active workspace/scope, branch and clinic identity when a mutation starts. It checks that identity after asynchronous query cancellation and before optimistic writes, rollback, mutation invalidation/refetch and waiting-list promise invalidation.
- Added `src/queries/useDataQuery.test.tsx` regression coverage for a pending patient mutation failing after user A → user B, and for the expected rollback when the same user/workspace is still active.
- Added the canonical scoped `lab_finance` role to the dental-laboratory workspace resolver, with tests proving active scoped-role precedence over stale global roles and URL hints.
- Code commits on this existing branch: `67176efe70f518d031a3bfb18a4a4307721e9428` (scoped lab_finance resolver), `859a8e40ace9ff334e56cc38b0b66cea87d669c3` (resolver tests), `eda67312a38cc34f9dcbe51e35fd120651cdac73` (mutation identity guards), and `ffd6aaccecaee4b5ab99345bf711e118f4a7c33e` (pending-mutation regression tests). The feature branch was verified identical to the latter SHA immediately after the test commit.
- GitHub Quality Gate run `48367610784` was still in progress on `ffd6aac` when this checkpoint was prepared. No local test runner was available through this GitHub-only execution path; test/lint/typecheck success is not claimed until GitHub checks report it. These documentation commits change the HEAD, so exact-head checks must be read again after the final documentation update.
- This client-side identity guard supplements, and does not replace, server-side IAM. RB-035, full route × role × tenant × organization × clinic × branch × session acceptance and overall release readiness remain OPEN / NOT READY. No main merge, new branch, production/staging access, PHI, secrets, migration, payment-provider action or production deployment occurred.


### 2026-12-09 — partner navigation convergence (PR #355)

**Product decision / target interaction model**
- A confirmed active organization is identified once in the global header selector: organization name/type, scoped role and selected branch. The same partner identity card must not be repeated in the sidebar.
- The partner sidebar owns desktop section navigation. Its pinned **«Мой раздел»** item returns to the active role's canonical home/queue and preserves the mobile/E2E return affordance **«Открыть рабочий кабинет»**. Cross-ecosystem items remain under **«Ещё в DentVision»**, but exact paths already present in the active role menu are deduplicated.
- In the compact shell, the current workspace keeps compact local section controls because the drawer closes after navigation. Visibility is driven by the same `useCompactShell()` breakpoint as the shell (phone width OR short landscape height), not a separate CSS-only width breakpoint. Tablet/wide layouts use one sidebar menu.
- Diagnostic-centre and laboratory partner workspaces no longer render a second DiagnosticsLayout top navigation or a generic organization/context action bridge when no patient/case context exists. Clinical patient/case context remains visible when it is actually supplied.
- A shared diagnostics shell may open from a server-confirmed active `DIAGNOSTIC_CENTER` membership with `diagnostics.read/manage`, or a confirmed medical/dental laboratory membership with `lab.read/manage`, even if the legacy global page list omitted the generic `diagnostics` page. This fallback is scope-bound; stale/global permissions do not grant another organization's shell. The backend remains authoritative for records and operations.

**Implementation checkpoint on the single existing branch**
- Changes remain on `feature/medical-lab-role-queues-20261204` → PR #355 → `main`; no new branch, merge, direct main write or force-push.
- Sidebar: suppress duplicate partner context card, pin role home, deduplicate shared ecosystem destinations, keep the accessible active-cabinet return test id/label.
- Partner pages: supplier, lecturer, academy owner, diagnostic centre, dental lab and medical lab local navigation is shown only for compact shell. It is not a second desktop menu.
- Diagnostics layout: hide its second top menu for a selected diagnostic-centre/laboratory organization, and show the generic context bridge only when a patient/case context exists.
- Scoped route shell guard: added explicit tests for diagnostic-centre and all medical/dental laboratory scope aliases; billing-only roles without lab/diagnostics read permission and unselected/clinic contexts remain denied.
- Front-desk page contract: corrected the unit test to reflect the actual backend `RECEPTIONIST` page allowlist. The menu intentionally does not expose the general Documents page; no permission was added to make the test green.
- Regression coverage: partner navigation hierarchy, responsive compact-shell switching, one global workspace switcher, active cabinet return affordance, duplicate path suppression and scope-bound DiagnosticsLayout access.

**Visual/E2E evidence and limitation**
- Screenshots inspected from the 2026-12-09 role visual artifacts on ancestor SHA `0881792142210fd3159839f596b0447f151afe02` show the concrete duplication: supplier and academy have the same sections in sidebar and page tabs; diagnostic centre has sidebar + DiagnosticsLayout top nav + in-page tabs + repeated context/actions. The same visual pack contains a dental-lab owner capture with a rendered sidebar/header but an empty main content area (zero headings/controls in the main pane). This is recorded as a defect signal, not proof that the latest code still fails.
- E2E run `48373129667` on ancestor SHA `19d9d15422f8882996b48aa36c3f70f30f5fb1b2` was cancelled when newer commits were pushed; it produced no current role/mobile visual evidence. Its frontend lint, backend lint and typecheck/build steps had succeeded, but `npm test` failed before the follow-up test corrections. No exact-head visual acceptance is claimed for the current branch checkpoint.
- Re-run browser UX, mobile design, role/context design, visual-agent screenshots and full unit test suite on the resulting branch HEAD. Compare desktop 1440, tablet 820, phone 390 and short landscape; explicitly verify supplier, academy owner, lecturer, employer owner/recruiter/viewer, diagnostic owner/finance, medical-lab roles, dental-lab owner/QC/technician/finance, branch switching, profile → cabinet return and denied-tab fallback.

**Status:** navigation consolidation is implemented in code but awaits exact-HEAD CI and visual acceptance. RB-035 and overall release readiness remain OPEN / NOT READY. No production/staging data, PHI, secrets, payment provider, migration or production deployment was accessed or changed.


### 2026-12-09 addendum — finance-only partner workspace navigation

- Route access is aligned with the active partner role's domain: diagnostic-centre finance may enter the scoped shell with `billing.read/manage`; medical/dental laboratory finance may enter with `billing.read/manage`. The exception is permitted only for an active, server-confirmed partner scope of the corresponding type. A clinic or unselected/global context cannot inherit this exception.
- The dental-lab `lab_finance` role has no production `lab.read`. Its cabinet no longer requests the production dashboard as a prerequisite for finance. The dashboard query is enabled only for production/QC/shipping capabilities; a finance-only workspace uses the active organization's name and its scoped finance API, and does not render production KPIs or production-queue content.
- Added regression coverage for finance-only shell admission and denial in non-partner contexts, plus the rule that `lab_finance` must not load the production dashboard while owners/couriers with operational duties may.
- Employer viewers no longer receive the general public Jobs market shortcut in their secondary menu; their primary surface remains hiring status. Recruiter/owner workflows keep the job-market route when their scoped menu grants it.
- These corrections are on the same existing PR #355 integration branch. They do not grant production or clinical access to finance roles and do not alter backend resource/action authorization.
- Exact-head Quality Gate/CI and visual E2E have not yet completed after the latest code commits. Ancestor checks and 2026-12-09 visual screenshots remain historical evidence, not current acceptance. RB-035 and release readiness remain OPEN / NOT READY.


## Registration and first-context audit — 2026-12-13 (PR #364)

**Confirmed defect:** the welcome screen previously sent diagnostic-center, medical-lab and dental-lab owners through `role=owner` with a legacy return URL. The registration form maps `owner` to `clinic`, so it could create a clinic before the legacy route opened onboarding for the intended partner organization. The result was an unwanted extra clinic and an incorrect first-workspace handoff.

**Correction on the single PR #364 line:** each partner registration now carries its actual organization intent. The generic legacy `laboratory` alias requires an explicit medical-vs-dental choice. The frontend still uses public account registration without trusting a requested role; the backend creates an unscoped account. It then creates the selected organization through the canonical self-service endpoint, stores the scoped JWT returned by that endpoint and opens the server-provided destination. A failed organization-creation request can be retried without registering the account a second time, including after Google signup.

**Additional correction:** the separate registration “Логин” was not persisted by the backend; authentication uses email. The misleading field was removed and login now asks for email. Primary landing-page auxiliary typography was increased for mobile legibility. Automated registration-intent mapping tests were added. This does not certify full WCAG 2.2 AA or final visual quality across physical devices.

**Security boundary preserved:** `publicRegistrationRole()` continues to ignore caller-provided privileged roles. Partner owner authority remains scoped to an organization/person role issued by the self-service onboarding transaction. No global role shortcut was added.

**Verification requirement:** final exact PR SHA must pass CI, unit tests, browser UX, mobile design, role/context, Visual Agent and owner-lifecycle gates. Dependency findings and RB-029/031/033/035, complete vertical acceptance, payment/settlement, clinical integrations and staging/restore remain separate open criteria. Overall release remains **NOT READY**.


## Dental-lab B2B lifecycle update — 2026-12-13 (PR #364)

The direct external-practice channel has progressed beyond a quote lead. The public practice can retrieve a quote using its request ID, normalized phone and one-time secret, then accept a fixed quote. Acceptance is row-locked/idempotent and creates a lab-owned `DentalLabDirectOrder` with B2B customer, optional branch, price/turnaround snapshots and no Clinic/Patient relation. A separate branch/role-scoped production tab supports technician assignment and audited status transitions from accepted through production, QC, ready and completed, with remake/delay/cancel paths.

**Still partial:** the direct order starts `paymentStatus=unpaid`; external-practice accounts/history, secure CAD/CAM attachments, direct-order shipment/tracking/proof, invoices/tax documents, customer payment/receipt/refund and payout/settlement are not a completed lifecycle. Do not equate a production order record with a paid delivered order. Public intake continues to reject patient identifiers and clinical identifiers.

**CI correction on this PR:** the first exact-head run exposed missing typed domain-event declarations for the three direct-order events, a missing import of the existing dental-lab phone normalizer, an untyped conflict response field and stale generated System Map counts. These are corrected in this commit; no checks from the failed/incomplete head are carried forward.



## 2026-12-13 — PR #364 implementation re-audit

The current implementation candidate is PR #364 on the single branch `feat/supplier-delivery-zone-mainline-20261212`. PR #355 is already integrated into `main`; its recovery ref is preserved. PR #363/#365 are historical closed candidates, not additional merge targets.

**Confirmed implementation advances**
- Partner registration now carries the intended organization vertical into self-service creation rather than routing every generic owner to a clinic.
- Organization-scoped employee permission overrides support INHERIT/ALLOW/DENY, expiry and audit. Deny precedence, grantor authority, protected-owner and platform-permission boundaries are enforced by the backend; branch and assigned-resource scope remain independent.
- Diagnostic-center booking intake has branch-aware routing and source tracking. Full center-owned clinical encounter/study, signed result, direct payment/refund and customer-history acceptance remain incomplete.
- Medical-lab WALK_IN enquiries can convert to lab-owned direct orders without a fabricated Clinic/Patient/referral/doctor entity, retaining branch scope and existing specimen/result/QC/validation requirements. Public direct discovery/booking, customer result access and direct financial close-out remain incomplete.
- Dental-lab direct B2B quote retrieval/acceptance produces a standalone external-practice order, with branch/role-scoped production, technician assignment and audited QC/rework transitions. Secure attachments, external customer lifecycle, dispatch, invoice/payment/refund/settlement remain incomplete.
- Supplier seller authorization, delivery-zone management, shipment completion/audit and cashback idempotency have progressed. Checkout shipping is explicitly preview-only and DentCash redemption is blocked pending seller-proceeds/refund reconciliation; do not represent checkout as production-ready.
- The unified partner navigation and context model remains the intended pattern: one global workspace/branch selector, role-scoped sidebar on wide screens and compact local tabs only where needed.

**Current test defect and remediation**
- The preceding CI showed green static/unit gates but failed browser login helpers because they selected the retired `autocomplete=username` field while the current Login component renders an email input. Updated six selectors across five E2E files to use `input[type=email]`; no product auth code or security assertions were relaxed.
- Candidate code checkpoint before documentation reconciliation: `22558f200fa54dbcfdc449b5b9a3f4efacda15cb`. Fresh exact-head CI/Quality Gate/RB-034/Preview is mandatory after this documentation commit.

**Audit conclusion**
The system has materially advanced but the existence of cabinets and intake screens is not equivalent to completed vertical workflows. All verticals still need full synthetic end-to-end acceptance from independent acquisition through work execution, finance/receipt/refund, notifications, analytics and audit, plus cross-tenant denial. Release remains **NOT READY** until RB-029/031/033/035 and external acceptance are evidenced.



## 2026-12-13 — Google sign-in visibility defect

The official Google button had not been removed from either authentication page. Both login and registration import the same `GoogleSignInButton`; the shared component returns `null` when the Vite build does not contain `VITE_GOOGLE_CLIENT_ID`. The reviewed CI screenshot visibly lacked both the button and its divider, so the user-facing defect is confirmed.

The E2E workflow omitted this build-time variable. The correction now reads the public client ID from the GitHub Actions repository variable and stops the browser build early when that variable is missing. The Render API environment contains relevant Google key names, but backend service variables do not configure a separately built Vercel frontend. Vercel Production and Preview values remain unverified and must be checked before claiming the live website is restored. No dummy OAuth ID was added; backend ID-token validation remains authoritative.


---

## 2026-12-17 — Full commercial-readiness audit checkpoint

### Control point and repository state

- Canonical repository: `drtamirlan911-cell/DentVision1`; default branch: `main`.
- Main SHA at audit start: `c1fd82ac697537e358726b82b05950559dedc6b7`.
- Audit work branch: `audit/commercial-readiness-20261217`, created from the exact PR #369 head `4403ae7b5213f6b859a16c18dcc1fea383ad25f2`. This preserves the in-flight diagnostic-team work as the audit baseline without rewriting its branch.
- PR #369 remains open and unmerged. On its exact SHA, Quality Gate and RB-034 passed; CI is still running. Frontend lint, backend lint, TypeScript/build, project-index generation/validation and System Map generation/validation passed; unit tests and browser E2E have not completed. Vercel Preview status is a build-rate-limit failure, not a successful preview.
- PR #367 is open but currently reports a merge conflict. Do not merge it wholesale or treat its older base as the current integration candidate; review its intended BI boundary changes against the current branch before deciding whether to transplant anything.
- PR #355 is merged. The recovery branch `backup/pr355-preserve-20261212` exists and is preserved. Do not delete or rewrite it.
- Main branch metadata reports `protected=false` and required status-check enforcement disabled. This is a release-governance blocker; repository settings could not be changed through the available GitHub actions in this audit session.
- The uploaded ZIP snapshot has a July 2026 archive timestamp and is not a trustworthy representation of the current December 2026 main/PR state. The live GitHub repository and exact branch SHAs are authoritative.

### Architecture and inventory — facts versus generated estimates

- The current repository tree contains 2,403 files. It includes a React/Vite web application, Express/Prisma backend, Android application, PostgreSQL schema/migrations, E2E suite, quality scripts, legal/compliance material and product/domain specifications.
- The checked-in generated index currently reports 167 web routes, 732 backend routes, 14 roles, 105 workspaces and 334 test files. These numbers must not be treated as a complete route/role/workspace inventory: the generator is regex-based and has confirmed false positives and omissions.
- Direct inspection of `src/index.tsx` at the initial checkpoint found 257 React Router `<Route>` declarations and 254 distinct path strings. The apparent repeated relative values `laboratories` and `settings` belong to different parent routes (`/laboratories` vs `/diagnostics/laboratories`, `/settings` vs `/diagnostics/settings`) and are not full-path collisions. The third repeated value, `dental-lab`, was a real same-parent collision and has now been removed; the current candidate has 256 declarations and 253 distinct path strings.
- Confirmed project-index defects:
  - Web extraction scans generic `path=` and `to=` attributes across TSX/JSX, including tests and navigation links, instead of only actual route declarations. The generated list includes `/patient-portal` from `src/components/ui/ds/Button.test.tsx`.
  - Backend extraction scans every `.get/.post/.put/.patch/.delete` call under the backend, including non-router helpers/tests. The generated list includes `retry-after` from `providerFetch.ts` and `model` from `transcription.test.ts`.
  - Workspace extraction treats any identifier ending in Workspace/Clinic/Organization as a workspace; the list contains helper names such as `activateClinic`, `hasClinic` and `activeWorkspace`.
  - Role extraction uses a short hard-coded token list. It reports 14 labels but misses the 28 canonical partner role definitions in `roleAccessRegistry.ts`; the Prisma `UserRole` enum separately contains 12 global role values. The generated 14 is not a valid total role count or role certification.
- These are P2 audit-tooling defects. Correct the generator and add regression tests before using generated inventories as release evidence.

### Initial security and authorization findings

- **P0 — RB-029 PHI lifecycle remains OPEN.** `Patient.medicalHistory` is a JSON column. Current source has structured-history encryption helpers, versioned field-encryption/keyring support, and guarded backfill tooling. Legacy plaintext reads remain supported for migration compatibility. There is no approved staging inventory/count report, executed staging backfill, deployed key/reader rollout evidence, exception disposition, verified encrypted backup/restore, rollback rehearsal or formal operator/security sign-off. Source code and dry-run safeguards are not operational proof. Do not connect to or mutate staging/production data, run the backfill, rotate keys or change encryption configuration without an approved target, backup/restore plan, rollback, owner approval and exact runbook.
- **P0 — RB-035 full authorization certification remains OPEN/PARTIAL.** The release contract requires route × role × tenant × organization × clinic × branch × assigned-resource × session-state × mutation allow/deny evidence. Existing role registries and unit tests are substantial but do not prove all route/resource combinations or revoked/expired-session behavior. Continue with negative API tests and exact E2E evidence; do not infer safety from hidden UI controls.
- **P1 — RB-033 release governance remains OPEN.** Main is not protected and required checks are not enforced. This audit session can inspect the setting but cannot safely change repository protection with the available GitHub tool surface. A repository administrator must configure required checks/reviews and verify the resulting settings.
- Platform Owner and Super Admin remain separate identities/capabilities in the current RBAC source. Super Admin retains the operational platform role; Platform Owner is a governance identity and must not inherit tenant clinic privileges by role rank. Do not collapse these roles or remove SUPERADMIN.
- The role contract separates clinic, diagnostic-centre, medical-lab, dental-lab and other partner scopes. The 28 partner definitions include organization-, branch- and assigned-work scopes. Each route still needs verification against effective permissions, branch membership, resource ownership and resource state.
- The primary `authenticate` middleware requires an active user-owned session for non-guest users. The initial review found that `optionalAuth` did not: it verified JWT signatures and attached tenant claims directly, allowing a still-unexpired token from a revoked session to reach the AI router. This was a confirmed P1 RB-035 defect and is corrected in the current audit candidate; exact-head unit/E2E verification is pending.

### Navigation and UX findings

- The canonical desktop navigation implementation is `EcosystemSidebar`; mobile navigation is `BottomNav`. `SuperAppSidebar` is a deprecated compatibility re-export, not a second independent implementation.
- The navigation code uses the active workspace role and scoped IAM state, with one global workspace selector and compact mobile navigation. This is directionally consistent with the design-system contract.
- Historical visual artifacts from 2026-12-09 recorded duplicate partner navigation layers and an empty dental-lab content pane on an ancestor SHA. They are defect signals only, not proof that the current branch still has those defects.
- No current exact-head authenticated browser screenshots have been reviewed yet. The current PR #369 E2E browser stages are still pending; Vercel Preview is unavailable because of the build-rate-limit failure. Therefore desktop/tablet/mobile visual acceptance is NOT claimed.
- Next manual visual pass must cover clinic owner/admin/doctor/reception/cashier, diagnostic owner/manager/operator/radiologist/finance, medical-lab owner/technician/validator/finance, dental-lab owner/technician/QC/finance, supplier owner/employee, academy owner/lecturer/student, employer owner/recruiter/viewer, patient and platform owner/Super Admin. Inspect direct links, denied destinations, return navigation, loading/empty/error states and 390/820/1440/short-landscape layouts.

### Commercial workflow readiness

- The release blockers document explicitly keeps independent partner acquisition and full partner lifecycles OPEN/PARTIAL. Direct intake or a visible workspace is not a complete commercial journey.
- Diagnostic centers still need production modality acquisition/DICOM-PACS, complete patient result/history access, receipts/fiscal documents and customer payment/refund/cancellation reconciliation.
- Medical laboratories still need analyzer/LIS integration, customer payment/receipt/refund and persistent customer history.
- Dental laboratories still need external practice history, secure CAD/CAM exchange, dispatch/tracking/proof, invoice/tax, customer payment/refund and receivable/payout settlement.
- Supplier marketplace still needs platform-adjudicated line/quantity returns, exact multi-seller ledger allocation, shipping/commission reversals, chargeback/fiscal/webhook reconciliation; delivery remains preview-only and DentCash redemption remains paused.
- Academy and employer still need complete independently acquired commercial/operational lifecycles and settlement/entitlement evidence.
- These gaps are not safe to close by inventing policy. Resolve missing commercial rules against the canonical partner economics and domain contracts before implementing money-moving transitions.

### Prioritized audit execution queue

1. P0: complete the read-only PHI schema/reader/writer/derivative inventory and RB-029 evidence plan. No database access or backfill without approval.
2. P0: build the RB-035 role × route × resource × branch × session × mutation negative matrix; fix confirmed API authorization defects with tests.
3. P1: reconcile open PR #367's BI boundary against the current Platform Owner governance contract; do not transplant its patch blindly because the current shared dashboard explicitly supports a separate aggregate mode.
4. P1: obtain repository-admin branch protection and required-check enforcement.
5. P1: finish exact-head CI/E2E on the current integration baseline and review every failure artifact.
6. P2: correct project-index route/role/workspace extraction and add generator tests.
7. P2: perform authenticated visual acceptance of all role workspaces and fix confirmed navigation/design defects.
8. P2: close each partner lifecycle from acquisition through operation, notification, customer outcome, finance/receipt/refund, settlement and audit.
9. P3: performance, accessibility and cosmetic refinement after P0/P1 controls are stable.

### Audit acceptance rules

- Every finding must include evidence, affected roles/routes/data scope, severity, root cause, fix, regression test and exact-head verification.
- Historical CI/screenshots are never current acceptance evidence. Every new commit requires new exact-head checks.
- No production/staging data, PHI, secrets, live payment, key rotation, legal signature or production deployment was accessed or modified in this checkpoint.
- Overall release decision remains **NOT READY**. No cabinet, role family, business process or release gate is certified by this initial inventory.


### 2026-12-17 — Confirmed route collision fixed

- **Finding (P2):** `src/index.tsx` declared the same root child route `dental-lab` twice. The first declaration redirected to the canonical `/diagnostics/lab?workspace=dental-lab`; a later declaration attempted to render `LabDashboard` directly. This created an ambiguous duplicate route and made the later route unreachable under React Router's sibling ranking.
- **Root cause:** the old direct cabinet path remained after the laboratory cabinet was consolidated under the scoped `/diagnostics/lab` route. All current workspace-home resolution and role navigation already point to the canonical scoped route.
- **Correction:** removed the duplicate direct-render declaration. The legacy `/dental-lab` URL remains as a single redirect to the canonical laboratory workspace, which is protected by `RequireWorkspaceScope(scopeType="LABORATORY")`.
- **Regression test:** `src/lib/workspaceNavigation.test.ts` now asserts there is exactly one `dental-lab` route, that it redirects to the canonical scoped route, and that the canonical route retains the laboratory scope guard.
- **Verification:** source-level post-edit inspection confirms one `dental-lab` declaration. Unit/CI and browser navigation acceptance on the exact candidate SHA are still pending; this is not yet marked fully verified.


### 2026-12-17 — P1 session-revocation bypass through optional AI authentication

- **Finding (P1 / RB-035):** `aiRouter` uses `optionalAuth` because it supports guest identities. The old middleware only verified the JWT signature and copied its clinic/organization/branch claims into `req.user`; unlike `authenticate`, it did not look up the user, reject disabled accounts or call `hasActiveSession(sessionId, userId)`. `guardAiAccess` is a plan/clinic gate, not a session gate. A staff access token whose server-side session had been revoked but whose JWT had not expired could therefore continue into `POST /api/ai/query` and patient-aware AI tools.
- **Root cause:** optional authentication was implemented as a reduced JWT-only identity path rather than “anonymous when no/invalid token, fully authenticated when a valid token is supplied.” Guest support was incorrectly coupled to bypassing full staff authentication.
- **Correction:** `optionalAuth` now allows requests with no credential (or an invalid/expired JWT) to continue anonymously, but sends every cryptographically valid supplied token through the full `authenticate` middleware. Staff tokens therefore require a live user-owned session and active account; the dedicated `@guest.local` guest identity continues through the existing guest exception and has no tenant context.
- **Regression tests:** added `dentvision-backend/src/middleware/auth.optionalSession.test.ts` for revoked staff session denial, guest-token compatibility and anonymous requests; extended `e2e/tests/session-security.spec.ts` so a user expires their own session and then proves the same still-signed token receives HTTP 401 from `/api/ai/query`.
- **Verification:** source inspection confirms the middleware now delegates valid tokens to `authenticate`. Unit tests, exact-head CI and the E2E negative API case are pending; do not mark P1 closed until those exact-head checks pass.


### 2026-12-17 — Supplier workspace document-management gap

- **Finding (P2 / product completeness):** the supplier backend returns `supplier.documents` from `GET /api/supplier-workspace/me` and exposes `POST /api/supplier-workspace/documents` for owner/manager uploads by URL. The current `SupplierWorkspace` UI has overview, sales, stock, returns, ads, analytics, finance, delivery, catalog, team and profile views, but no document tab or rendering of the returned documents. No frontend API call to create/list supplier documents is present in this workspace.
- **Impact:** a partner cannot reliably review or manage company documents from its operational cabinet even though a partial backend contract exists. This is a visible backend/UI parity gap, not proof that the API is unused elsewhere.
- **Disposition:** not patched in this pass. A safe implementation needs the canonical document-type catalogue, supported upload/storage flow, signed URL policy, file access scope, replace/delete rules, expiry/renewal requirements and audit retention. Do not invent these business/legal rules or expose arbitrary document URLs as trusted files.
- **Acceptance needed:** owner and authorized manager can upload/view/replace permitted documents; employees see only documents permitted by role; clinic/platform users see only explicitly shared documents; invalid MIME/size/URL, cross-supplier IDs and expired links are denied and audited.


### 2026-12-17 — Main branch protection is disabled (P1 release governance)

- GitHub branch metadata for `main` reports `protected: false` at the time of this audit. No required-check or review enforcement can therefore be assumed from branch protection.
- **Impact:** an authorized maintainer can push or merge without mandatory CI, security review or an approval gate. This is a process-level risk independent of application RBAC.
- **Disposition:** not changed from this code session; repository settings require an authorized GitHub administrator. Before commercial release, protect `main`, require PR reviews and the exact CI/Quality Gate/RB-034 checks, dismiss stale approvals on new commits, require conversation resolution, and restrict force pushes/deletions.
- **No bypass:** all changes in this audit remain on the audit branch/PR; no direct write or force push to `main` was performed.


### 2026-12-17 — P0: production database has no RLS policy layer (RB-041)

- Read-only Neon primary-branch catalog inspection found 206 public ordinary/partitioned tables, 0 RLS-enabled tables, 0 FORCE-RLS tables and 0 public RLS policies. The connection principal used for this catalog query was neondb_owner with BYPASSRLS=true.
- The query touched only PostgreSQL system catalogs. No patient, clinic, supplier, payment or other business records were selected, and no production state was changed.
- This leaves tenant isolation dependent on API/server scoping without a second database enforcement layer. A missing predicate or future BOLA regression could cross organization boundaries; this check did not demonstrate an actual exploit.
- The live Render API runtime credential has not been independently identified; the Neon catalog principal is not assumed to be the API runtime role. Verify it safely through credential metadata without printing secrets.
- Do not add generic policies to all tables. Build a table ownership/tenant matrix, sanitize a staging database, use a least-privilege non-owner runtime role, author table-specific USING/WITH CHECK policies, test direct SQL and API cross-tenant positive/negative cases, and plan rollback before production rollout. RB-041 remains OPEN / P0.


### 2026-12-17 — P1: dependency advisory backlog (RB-042)

- CI npm audit JSON: root workspace 29 findings (1 critical, 14 high, 14 moderate); backend 10 (6 high, 4 moderate). These are package-level reports from the lockfiles in run 50077000348 and need revalidation on final candidate HEAD.
- Highest-priority findings include Vite <=6.4.5 (critical; npm reports Vite 8.4.4 major remediation), DOMPurify <=3.4.18, React Router/react-router-dom 7.18.4, Multer <=2.4.0, Zod <4.6.6, Prisma config/Effect, and transitive parser/build/test packages. Reachability differs: Vite is dev tooling, whereas Multer and other packages are used in runtime/backend paths.
- No mass npm audit fix or direct/overrides/lockfile edit was made. Use isolated compatible upgrades with exact tests. Vite/Prisma major upgrades require dedicated migration/compatibility proof. Track as RB-042 / P1 until high/critical production-reachable advisories are eliminated or explicitly accepted.
