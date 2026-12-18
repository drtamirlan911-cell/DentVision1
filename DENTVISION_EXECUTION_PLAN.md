# Current execution order — 2026-12-18 — PR #369

Active branch: `fix/diagnostic-workspace-team-scope-20261216` → `main`. Source SHA before this checkpoint: `fb035cf85bc1e2052a30318116f33871fd598987`. Main stays at `c1fd82ac697537e358726b82b05950559dedc6b7`. Continue only on this PR; keep #355 recovery ref preserved.

## Completed slice
- Compact mobile header no longer renders the DentCash chip; Profile remains the wallet entry point.
- Visual Agent now fails when a visible header control extends past viewport bounds.
- Exact source SHA passed frontend/backend lint, lint-test/unit/static, Quality Gate and RB-034. Core E2E, browser auth, Browser UX and Mobile Design passed. Role & Context was still running at checkpoint; don't claim whole E2E passed.
- Preview deployment `dpl_FcjqFub47454mLvFmVRFtmipU9Hw` is READY for exact HEAD. Mobile artifact: 104 JSON, zero clipped reports and zero viewport-width violations.

## Next execution order
1. Finish Role & Context, Visual Agent, Business Owner, Organization Owner, CLI smoke and visual evidence validation on the resulting exact HEAD.
2. Remediate committed-lockfile findings: DOMPurify 3.5.1, React Router 7.18.5, Multer 2.5.0 and compatible transitive patches; separately upgrade Vite, Happy DOM and backend Zod with full regression coverage.
3. Resolve Prisma's exact-pinned Effect dependency via compatible Prisma or a tested override. Never accept Prisma 6.12.0 downgrade from npm audit.
4. Re-run audit, lint, typecheck, Prisma generate, unit/browser gates and Preview after each dependency batch.
5. Continue diagnostic-center DICOM/PACS, customer results/history, fiscal/payment/refund; medical-lab LIS/analyzer and customer payment/history; dental-lab account/files/dispatch/invoice/settlement; supplier adjudicated returns and seller settlement; Academy/employer independent lifecycles.
6. Close RB-029/031/033/035, approved staging/restore, legal/EDS, Kaspi/provider, fiscal/tax, DICOM/PACS/LIS, Android device and operator acceptance.

**Release: NOT READY. Merge rule: keep PR #369 open until exact-head, governance and manual acceptance gates pass.**

# Current execution order — 2026-12-16

## Active integration candidate — PR #369

**Repository:** `drtamirlan911-cell/DentVision1`  
**Active branch:** `fix/diagnostic-workspace-team-scope-20261216` → `main`  
**Main baseline:** `c1fd82ac697537e358726b82b05950559dedc6b7`  
**Source checkpoint before this documentation update:** `c1aeb73bc47e4c6178462a1021036d9261348ab0`.

PR #355 and #364 are merged; the #355 recovery ref remains preserved. PR #367 is stale and is not to be merged wholesale. No direct `main` writes. Keep all current fixes on PR #369.

## Delivered in this continuation

- Diagnostic-center referral access is centralized on the booking-to-branch mapping and active branch membership, with fail-closed fallback for unassigned multi-branch legacy referrals.
- The same branch allow-list protects worklist/catalog/dashboard, detail/status/payment, assignment/equipment, comments/files, result sign/amend and cashier routes.
- Employee full-name parsing is whitespace-safe and has focused regression tests.
- Branch-management controls require a canonical organization owner/admin identity plus staff-management permission; branch managers, finance/quality and platform-owner identities are excluded.
- Workspace tab bodies are conditionally mounted only when permitted by the current IAM tab allow-list. Equipment writes require `diagnostics.manage`, matching the server.
- `PLATFORM_OWNER` retains aggregate platform oversight and platform-admin governance, but clinic BI and Super Admin operational routes remain distinct. `/bi/network` and `/bi/iin-coverage` now explicitly require `SUPERADMIN`; the role-boundary regression test includes PLATFORM_OWNER.
- Existing workspace-switch query cache clearing is reused; no redundant cache invalidation layer was introduced.

## Verification state

- CI, Quality Gate and RB-034 were started on exact source SHA `c1aeb73bc47e4c6178462a1021036d9261348ab0` before this documentation update; they were not all complete at checkpoint. Ancestor successes do not certify this source SHA.
- Vercel Preview was blocked by the daily free deployment build limit. No manual visual acceptance is claimed.
- This document update creates a new commit. Recheck all gates against the resulting exact SHA; do not merge based on ancestor runs.

## Next execution order — one PR, release NOT READY

1. Finish exact-head CI/E2E, Quality Gate and RB-034; inspect failed steps/logs and correct source/test failures.
2. Obtain an exact-HEAD Vercel Preview and manually review desktop, tablet, mobile, diagnostic-center owner/admin/manager/operator/finance, laboratory and platform-owner workspaces. Confirm denied deep links render no forbidden data/actions.
3. Continue the diagnostic-center customer lifecycle: consent-bound result/history access, DICOM/PACS acquisition/viewing, receipt/fiscal documents, payment/refund, partial-refund reconciliation, cancellation/reschedule/chargeback and direct-sale attribution.
4. Continue medical-laboratory LIS/analyzer operations, independent QC/validation, patient result/payment/receipt/refund and durable customer history.
5. Continue dental-laboratory external practice account/history, protected CAD/CAM files, dispatch proof, invoice/tax, customer payment/refund and receivable settlement/payout.
6. Complete supplier adjudicated quantity-based returns/refunds, per-seller delivery allocation and immutable checkout price snapshots; keep DentCash redemption disabled until financial reconciliation is complete.
7. Complete Academy/employer independent commercial lifecycles and the outstanding access/offboarding matrix.
8. Close RB-029, RB-031, RB-033, RB-035, staging/restore, legal/EDS, payment-provider, fiscal/tax, DICOM/PACS/LIS, physical Android and operator acceptance gates.

**Merge rule:** keep PR #369 open until all exact-head checks and manual review pass. Do not create another integration branch or move/delete `backup/pr355-preserve-20261212`.

---


# Current execution order — 2026-12-15

## Latest active candidate — single PR #364

**Active integration target:** PR #364, branch `feat/supplier-delivery-zone-mainline-20261212`, base `main`. No new branch or PR. Main baseline remains `9a60b707f431a69fb8964f8b419cf49c4e80a903`.

**Latest code checkpoint before this plan/log reconciliation:** `843df6c81b3445b7557d964e1f2a6a9d97155279`. The previous code checkpoint `9ce314e6201eec74bf1a45c0b75f1027fbc5594e` had Quality Gate run 49513345666 in progress; it is not a final verification result. This plan/log update creates a newer SHA. No full exact-head CI/QG/RB-034/Preview pass is claimed for the resulting SHA; all required checks must be rerun and inspected on that exact SHA.

**Current work in the Super Admin/support slice:**
- SUPPORT has no clinic, patient, clinical, billing, BI, shop or analytics permissions in the backend matrix or frontend fallback. Stale unscoped platform PersonRole grants cannot widen SUPPORT.
- Ordinary admin user-management APIs reject SUPERADMIN creation and block SUPERADMIN detail, password reset and deletion. Normal user password reset follows shared password policy, expires active sessions and writes audit.
- Support employee creation requires a unique work email, generates a high-entropy one-time temporary password, creates the Person/PersonRole and audit event in one transaction; the UI keeps the one-time password visible until confirmed hand-off. Support directory data for frontline agents is minimized to ID and display name.
- Super Admin can revoke all active sessions for a Support employee without deleting the account; the transaction records the number revoked in audit. Employee deletion is blocked while non-closed tickets remain assigned.
- Support reads only unassigned tickets and cases assigned to its own identity. Super Admin reads all. Queue filtering, detail, replies and mutations use the same server-side assignee policy. Reassignment notifies the new owner.
- The queue has search, status, priority, assignment, category-specific triage instructions and safe response templates. Templates insert draft text only and do not send automatically.
- Permanent clinic deletion through the routine admin API is blocked with an audited 409; routine platform administration uses suspension. A reviewed archival/retention/erasure workflow is still required.
- The support and Super Admin operating runbook documents account creation/removal, escalation, daily operating loop, current access boundaries and future delegated roles.

**Known limitations, not release-approved:** the unassigned triage queue is shared across Support employees; domain/team-scoped queues and team routing are not complete. MFA/passkeys, step-up authentication, mandatory first-login password rotation, secure invite/activation, dual approval for high-impact actions, formal deactivation, internal notes, SLA clocks, paging/on-call integration and post-incident workflow are not complete. Permanent clinic archival and approved erasure are not yet implemented; hard deletion is blocked rather than silently substituted. The earlier Role & Context E2E timeout remains an open verification item until a clean full rerun passes. The new SUPPORT-E2E-006/007 tests for cross-assignee access, session revocation and clinic-delete blocking must pass on the final exact SHA.

**Historical passing candidate only:** source HEAD `e50926da61b1709960db259f133cc5f90fdbafd2`, tested PR merge candidate `ea0eec13dd4dc6a32d05e0695b1c80936833912c`, CI 49358103068, Quality Gate 49358103099, RB-034 49358103101 and Vercel Preview passed on that earlier SHA. Unit suite: 4,450/4,450 across 446 files. Browser gates: core 272, auth 9, UX 4, Mobile 19, Role/Context 177, Visual Agent 147, Business Owner 11 and Organization Owner 8 passed. These results do not certify the current candidate.

## Current implementation order — keep one PR, release NOT READY

1. **Diagnostic centers:** complete consent-bound patient result/history access; validated DICOM/PACS acquisition and modality transfer/viewing; receipts/fiscal documents; customer payment/refund; partial-refund reconciliation; cancellation/reschedule/chargeback and direct-sale attribution.
2. **Medical laboratories:** finish LIS/analyzer operations and clinical QC chain; patient-facing payment/receipt/refund and persistent customer history; real operator acceptance for public status/result credentials and reconciliation.
3. **Dental laboratories:** external practice account/history, protected CAD/CAM files, dispatch/carrier proof, invoice/tax, payment/receipt/refund, receivable settlement and payout. Keep this independent of clinic/patient records.
4. **Suppliers:** complete platform adjudication for line/quantity-based return requests and supplier evidence; map approved quantities to exact supplier/platform ledger sale rows before full/partial refund. Implement agreement §4.4.2 shipping treatment for normal returns, §4.4.3 full defective-goods refund/supplier recovery and §4.4.5 commission reversal; preserve payout holds, chargebacks, fiscal documents and idempotent webhook reconciliation. New generic `order/shop_order` refunds are blocked until this exists; exact retries of an already committed refund remain idempotent. Then complete mixed-seller delivery allocation and immutable per-seller price snapshots before charging delivery; DentCash redemption remains paused and delivery stays preview-only.
5. **Academy and employers:** learner enrollment/payment/entitlement/certificate/refund/payout and vacancy/application/screening/interview/offer/hire/employee lifecycle. Define the refund policy for completed/certificate-bearing courses first.
6. **Access and offboarding:** finish RB-035 route × role × tenant × organization × clinic × branch × assignment × session-state × mutation matrix, including DENY, ALLOW, expiry, revocation, archived branches, ownership transfer and cross-tenant negatives. ALLOW never widens membership/resource ownership.
7. **Global release gates:** close RB-029 PHI/key rotation/retention/deletion/encrypted backup-restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection and required checks; legal/EDS, payment/Kaspi, fiscal/tax and operator acceptance; Android hardware and staging restore.

## Verification rules

- Record both PR source HEAD and merge-candidate SHA. Any follow-up commit changes the merge candidate and requires exact-head CI/QG/RB-034/Preview again.
- GitHub Actions intentionally omits `VITE_GOOGLE_CLIENT_ID`; E2E verifies password-based login. Do not restore the old GitHub-variable fail-fast instruction. Verify Google sign-in separately in Vercel Production/Preview and Google Cloud authorized origins.
- Latest npm audit: web 15 high / 13 moderate; backend 6 high / 2 moderate. Patch compatible advisories in a controlled lockfile change; do not accept a forced Prisma downgrade or untested Vite major.
- Never weaken HTTP/request-failure, tenant, branch, assignment, consent, clinical-signoff or privacy assertions. Do not create another branch/PR or merge while a release gate is open.

## Current source-state corrections — 2026-12-13

- Dental lab quote retrieval, one-time credential check, fixed-quote acceptance and row-locked standalone `DentalLabDirectOrder` creation are implemented in PR #364. Remaining work begins after order creation: authenticated customer history, protected files, dispatch, invoicing, payment/refund and settlement.
- Direct B2B production queue data is now explicitly role-filtered on the server. Only manager roles see quote price, payment state, quote note and external contact details; technicians/QC/coordinators/logistics/finance-only cannot obtain these fields from the endpoint.
- The old PR #355 failure references and the previous “quote acceptance/standalone case not implemented” statements below are historical checkpoints and are superseded by this current section.

- **Academy learner access:** owner UI and API now support reasoned suspend/restore within the active Academy, using a transactional compare-and-set over enrollment/course/user/status/expiry and an audit event. Manual access changes preserve payments, paid amount, progress, exams and certificates.
- **Academy refunds:** the refund service accepts only a full refund tied to the canonical paid enrollment and Finance Core ledger; completed/certificate-bearing courses and partial course refunds fail closed. A full refund atomically revokes that entitlement and reverses its DentCash earn, recording any already-spent amount as a pending clawback instead of making the user wallet negative.
- **Verification state (superseded by 2026-12-15):** 4,450 unit tests and the configured browser acceptance gates passed on PR merge candidate `ea0eec13dd4dc6a32d05e0695b1c80936833912c`; Google OAuth is intentionally exercised outside CI.

## Partner-owned acquisition workstream — 2026-12-12

The clinic-referral channel must not be the sole acquisition source for any partner. Keep all work on this same PR #364 line; do not create separate branches.

1. Close the public diagnostic publication bypass and restore route reachability: discovery uses the canonical visible-center/subscription policy, booking rechecks the selected center, and the public booking/inbox/referral-bridge routers are mounted under `/api/public`. Route and app-mount regression tests are in this candidate; exact-head tests still required.
2. Design tenant-owned partner customer/encounter records with immutable source channel, branch, consent/authorization and direct customer identity. Do not reuse a fake clinic or doctor to satisfy the legacy schema.
3. Diagnostic center: both `PUBLIC_ONLINE` and `WALK_IN` now convert to center-owned encounters/worklists. Branch-aware staff/modality assignment, clinical progression, assigned-radiologist signed/versioned reports, reasoned append-only corrections, renewed delivery proof and server-priced payment initiation are implemented. Remaining: DICOM/PACS acquisition, patient result/history, fiscal documents, customer payment/refund and cancellation/reschedule/chargeback reconciliation.
4. Medical laboratory: the first independent-channel slice is now a partner-owned, branch-scoped reception `WALK_IN` enquiry queue over active laboratory tests, with customer contact, privacy acknowledgement, price snapshot and audited status. Next add public test/panel discovery and eligible direct booking, then design safe clinicless clinical-order conversion with prescription/preparation eligibility, specimen/accession, chain of custody, analysis, QC, independent validation, authorized interpretation/release, payment/refund and direct customer history. Never create a fake clinic or clinic patient.
5. Dental laboratory: PR #364 now implements verified public discovery, strict-consent `DIRECT_B2B` intake, external customer/inquiry, one-time-secret quote retrieval, fixed-quote acceptance and an idempotent standalone production order. The branch/role-scoped queue includes technician assignment and audited production/QC/rework. Still required: practice account/history, secure CAD/CAM files, dispatch/tracking/proof, invoice/tax, payment/refund and receivable/settlement. This is not a patient walk-in channel.
6. Supplier: verify public catalogue → buyer lead/order → delivery → settlement/payout → repeat order and source analytics. Academy: direct enrollment/payment → learning, assessment and certificate; owner-controlled reasoned entitlement suspension/restoration and full refund with Finance Core + DentCash reversal are implemented. Full provider-backed browser acceptance, payout/revenue-share reconciliation and certificate/refund policy for completed courses remain open. Employer: public vacancy → direct candidate application → interview/offer.
7. Run positive and negative tenant/role tests, consent and result-release tests, direct-vs-clinic source attribution, payment/refund/idempotency and full E2E for each vertical. Record each journey on the exact candidate SHA.
8. Treat the unimplemented direct-acquisition flows above as release/market-adoption blockers. Do not mark the partner ecosystem complete while any vertical still requires a clinic referral for every new customer.




## Branch-aware partner operations — 2026-12-12

The diagnostic booking intake uses the existing Organization → Branch → PersonRole/BranchMember model; do not introduce a second IAM layer.

1. Owners/admins operate at center-wide scope.
2. Managers/operators/reception must have the exact active diagnostic-center context and an active assigned branch; inbox rows, status counts, mutations and referral linking are branch-filtered.
3. Public online booking resolves the unique default or sole active branch. Ambiguous multi-branch setup fails closed until the partner selects/configures a public default.
4. Historic booking branch assignment is conservative: one unique default/sole branch only; ambiguous rows retain their existing state.
5. Continue from the implemented center-owned encounter/signed-result flow to DICOM/PACS acquisition, patient history, fiscal documents and cancellation/refund reconciliation; then close medical-lab payment/history and dental-lab account/file/dispatch/settlement.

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


## Next actions on the same PR #364 line

1. Reconcile this documentation commit, then inspect and require new CI, Quality Gate and RB-034 results on the resulting exact SHA. Do not reuse the successful parent-head runs above.
2. Resolve the Vercel Preview build-rate-limit blocker or obtain an equivalent approved preview build; do not record Preview as passed until the exact candidate is deployed and checked.
3. Close RB-033 by configuring main branch protection and required review/status rules; verify the resulting settings rather than relying on the PR gate.
4. Implement server-authoritative per-supplier delivery allocation and immutable order-price snapshots, then cover checkout, cancellation, return, refund, cashback and supplier settlement with transactional/idempotency tests. Until then keep delivery tariffs preview-only.
5. Continue RB-035 route × role × tenant × organization × clinic × branch × session × mutation allow/deny coverage and full business lifecycles for clinic, diagnostics, medical lab, dental lab, supplier/Marketplace, Academy/lecturer and employer.
6. Close remaining RB-029/RB-031 and external operational acceptance (legal/EDS, payment provider, DICOM/PACS/LIS, Android devices, staging restore and operator sign-off) with evidence.
7. Merge only PR #364 after exact-head checks, Preview, required review and governance blockers are satisfied. Do not create a replacement branch or merge historical PRs separately.

---

## Unified execution plan — 2026-12-12 (single PR to main)

**Only active integration candidate:** PR #364, branch `feat/supplier-delivery-zone-mainline-20261212`, base `main`. Former PR #363 authentication/context changes and former PR #365 control-document changes are consolidated into this candidate; keep their original refs as historical evidence, not separate merge targets.

1. Verify the merged authentication behavior: case-insensitive/trimmed email lookup, login-attempt key normalization, Super Admin global context, regular-user clinic context, and transactional current-session rotation. Run focused auth contracts and the full backend suite.
2. Verify supplier delivery-zone authorization, validation, audit transaction, inactive-zone filtering, selected-city matching, seller-line ownership, multi-supplier completion, legacy ownership, historic supplier visibility, retry/idempotency and cashback ledger behavior.
3. Verify all six reconciled project-control documents against the current candidate and normative specifications. Preserve the explicit NOT READY release decision and all unresolved blockers.
4. Run exact-head CI, Quality Gate and RB-034 on the consolidated SHA. Inspect full job results, role/context E2E diagnostics, Playwright traces, skipped tests and browser/mobile evidence. Do not reuse parent-SHA statuses.
5. Fix root causes for any failing tests without weakening authorization assertions, request-drain behavior, negative tests or release gates. Do not use test suppression or extend timeouts as a substitute for diagnosis.
6. Confirm the branch is still based on current main and review the complete final diff for accidental changes, secrets, PHI, financial repricing or unrelated historical content.
7. Merge only this single PR after required checks and review pass. Do not merge #363 or #365 separately. Keep PR #355 and its recovery ref intact.

**Release remains NOT READY** until independent clinic/partner lifecycle, RB-029/RB-031/RB-033/RB-035, provider/legal, DICOM/PACS/LIS, Android and staging/restore acceptance is evidenced.

---

## Execution plan checkpoint — 2026-12-12 (unified post-mainline state)

- Canonical integration target is `main` at baseline `9a60b707f431a69fb8964f8b419cf49c4e80a903`. PR #355 is already merged as `f8820e5802d31c67df52327965a853a1cf96d087`; its 193-file medical-laboratory/IAM integration and the #356 changes must remain intact. Preserve `backup/pr355-preserve-20261212` at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`.
- Do not merge PRs solely because Quality Gate / RB-034 pass. Full CI, role/context E2E, visual artifact review and exact-head Preview must be checked on each final SHA. The main baseline CI `48949517420` is red in the Role & Context E2E gate; request-drain timeouts and supplier-manager auth 401/refresh 401 remain active diagnostics, not accepted limitations.
- **P0 — finish the current supplier consolidation (#364):** latest code head `adae5c12a4f8a50e298286c43a871b52eca6ddc8`. CI `48980315259` is queued, RB-034 `48980315209` and Quality Gate `48980315232` are in progress. The latest fix makes stored legacy `Order.supplierId` the exclusive owner of unsnapshotted lines in both shipment authorization and supplier dashboard; parent SHA QG/RB success does not certify this head. Inspect Visual Agent and Role & Context artifacts. Keep per-supplier checkout price snapshots OPEN; do not alter payment totals on the client.
- **P0 — complete authentication fix (#363):** exact head `0ad5904a2e6646a3c99dadee66e06387b197925c`. Quality Gate is green; full CI `48977445025` remains stuck/in progress at the Role & Context release gate, despite frontend/backend lint, lint-test, main E2E, browser UX and mobile design stages having completed successfully. Diagnose the actual gate; do not relax the request drain or role/deny assertions. Confirm case normalization before brute-force keying and user lookup; Super Admin context clearing and current-session rotation.
- **P1 — partner economics/security (#357) disposition:** CLOSED as superseded, not merged. All ten changed paths were compared with current main. The shared 800 bps economics constant, fee calculation, legal onboarding/backfill, Partner Program auth boundary, explicit finance-domain allow-list, access tests, navigation-cancellation helper and FinanceExpensesPanel fix are already present in main. The two E2E files on main are newer than the PR branch and retain the helper integration. Preserve the old branch/commits; do not merge its stale E2E files back.
- **P1 — finish the #361 reconciliation:** compare all 15 changed paths against #364. Seller ownership/fulfilment, order-line tests, truthful public delivery facts, returns contract scoping and historical line filters have already been carried into #364. Review the remaining shop/catalog/UI/navigation changes one by one; keep #361 branch for traceability until every unique contribution has a disposition. Do not merge both overlapping branches.
- **P1 — audit #351 without bulk merge:** preserve its Draft and compare all 115 changed paths against current main. The old checkpoint found 82 identical and 33 newer current versions; repeat/refresh the comparison only for files with a materially unique capability that is not represented in main.
- **P1 — partner value workflows:** build one complete supplier lifecycle using synthetic fixtures: catalog/stock → buyer checkout → supplier order → accept/pack → seller-scoped shipment(s) → delivery proof → return/dispute → refund/compensating ledger → payout/reconciliation. Add separate clinic and partner value loops for diagnostics, medical lab, dental lab, Academy/lecturer and employer. Never model an incomplete lifecycle as accepted because a tab exists.
- **P1 — exact operational proof:** inspect Role & Context artifacts and Playwright traces, not only test summaries. Trace each stuck request to its owner, cancellation and backend response; preserve the 20-second hard drain gate and negative IAM assertions. Check supplier-manager auth refresh/session/context at the server boundary.
- **P2 — unify documentation:** keep Context, Execution Plan, Execution Log, System Audit, Release Blockers and QA Acceptance Matrix aligned with actual main/PR heads, run IDs, merge state and release decision. Historical entries stay in place but are superseded by the newest checkpoint.
- **Release remains NOT READY** until RB-029, RB-031, RB-033, RB-035, staging/restore, legal/EDS, payment-provider, DICOM/PACS/LIS, Android device, full vertical lifecycle, multi-supplier checkout/settlement and operator evidence are closed separately.
- All code/test/doc changes stay on review branches. No production/staging database, PHI, credentials/keys, live payments, signatures or deployment writes.

---

## Follow-up checkpoint — 2026-12-11 (visual evidence animation stability)

- **Artifact issue identified:** several pre-fix diagnostic-center screenshots (including `diagnostic-admin/mobile-390/01__diagnostics_center_tab_worklist.png`) were substantially dimmer than their own `00_entry` captures. The DOM evidence showed a populated page and no horizontal overflow; the shared diagnostic route uses a Framer Motion entrance wrapper starting at opacity 0. The Visual Agent waited for non-empty text / skeleton removal but captured immediately afterward, so it could record an in-progress page fade as a persistent dim overlay.
- **Correction:** `e2e/tests/visual-agent.spec.ts` now waits for first-level animated route containers inside `main` to reach final opacity before screenshot capture and disables finite browser animations for the screenshot. The wait is a gate (5 seconds), not a swallowed best-effort delay: if the route does not settle, the visual test fails instead of publishing misleading evidence.
- **Acceptance scope:** new diagnostic-center, medical-lab, dental-lab, supplier, lecturer and employer images must be inspected from the exact post-fix run. Old dimmed screenshots remain historical evidence, not a valid visual acceptance baseline for those animated routes.
- **Current code checkpoint before this documentation update:** `6fd86e701483882bdfa57ad92b54eab97f0785e7`. Any CI started on an earlier SHA is superseded; verify new exact-head CI / Quality Gate / Vercel before acceptance.
- **Release classification: NOT READY.** This corrects capture reliability; it does not itself certify any cabinet design.

---

## Follow-up checkpoint — 2026-12-11 (long role-label wrapping)

- **Visual evidence reviewed:** the diagnostic-admin mobile capture `diagnostic-admin/mobile-390/01__diagnostics_center_tab_worklist.png` showed the scoped role pill truncating the long label “Администратор диагностического центра” without wrapping. The shared `Badge` base style sets `white-space: nowrap`, which caused the issue inside `WorkspaceRoleStart`.
- **Correction:** `WorkspaceRoleStart.tsx` now overrides the badge with `max-w-full whitespace-normal`, keeps the role icon from shrinking and wraps the full role label at word boundaries. This applies to every cabinet using the shared component; no per-role labels were shortened.
- **Regression coverage:** `WorkspaceRoleStart.test.tsx` asserts the long role label remains fully present in a wrapping container and that compact workflow details stay collapsed until the user expands them.
- **Verification:** the earlier exact-head build had Frontend ESLint, Backend ESLint and Quality Gate pass, while unit tests / E2E / Vercel were still running. The latest UI + test commits superseded that run; fresh exact-head CI and screenshot artifacts are required.
- **Current code checkpoint before this documentation update:** `9bf4616eb5958d4c7d55022729873c299d98d5c0`.
- **Release classification: NOT READY.** No visual acceptance is inferred from the pre-fix screenshot.

---

## Follow-up checkpoint — 2026-12-11 (role-start density across partner workspaces)

- **Additional visual evidence:** the pre-fix mobile captures `lecturer/mobile-390/01__school_workspace_tab_courses.png` and `employer-recruiter/mobile-390/01__employer.png` also show expanded three-step role guides occupying much of the initial viewport and pushing verification/readiness information and operational content down.
- **Consistency correction:** `SchoolWorkspace.tsx` and `JobsEmployerWorkspace.tsx` now opt into the existing compact `WorkspaceRoleStart` variant, consistent with academy owner, medical lab, diagnostic centre and the other partner cabinets already corrected in this checkpoint. Supplier and dental-lab workspaces were also updated. Role guidance and actions are retained; only the instruction list is collapsed by default.
- **Affected views to verify after build:** supplier owner, dental-lab technician/ceramist, lecturer, employer recruiter. Inspect mobile 390px first, then tablet 820px and desktop 1440px; confirm the first viewport exposes the next task / KPI / verification state and that expanding the steps remains usable.
- **Current code checkpoint before this documentation update:** `ec9c8023bce1fad87b86a029267fb0559d71bbb0`. The new exact-head CI and Visual Agent artifact must be inspected after this SHA; older screenshots are evidence for the defect, not acceptance for the correction.
- **Release classification: NOT READY.** No production acceptance is inferred from the pre-fix screenshot matrix.

---

## Follow-up checkpoint — 2026-12-11 (partner first-screen density consistency)

- **Visual evidence reviewed:** supplier-owner mobile and ceramist desktop/mobile screenshots in `visual-evidence-agent-48713289522` show expanded multi-step role guides before the operational KPIs / production queue. The Academy and medical-laboratory workspaces already used the shared compact role-start presentation.
- **Corrections:** both `SupplierWorkspace.tsx` (overview only) and `DentalLabPlatform.tsx` now pass the existing `compact` option to `WorkspaceRoleStart`. Role, heading, short description and all three workflow steps remain available; the detail steps are collapsed by default. The supplier status badge also now renders lowercase/uppercase status values correctly through the normalization helper and regression tests.
- **UX contract:** `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md` §2.10 now requires mobile role guidance to preserve space for the live workload and keep detailed instruction steps expandable rather than expanded by default.
- **Visual acceptance is pending:** the screenshots above are pre-fix. A fresh exact-head Visual Agent artifact must confirm that the role-guide step lists are collapsed on supplier and dental-lab mobile views, and that KPIs / active work queues move up. Do not infer post-fix visual acceptance from the old images.
- **Current code checkpoint before this documentation update:** `ea3a1e7aa4b3c2eedb4274df5d7cbcde57613600`. Exact-head CI, Quality Gate, Vercel and role/mobile/visual artifacts must be inspected after this checkpoint.
- **Release classification: NOT READY.** PR #355 remains unmerged; exact-head regression and the other release blockers remain open.

---

## Follow-up checkpoint — 2026-12-11 (dental-lab first-screen density)

- **Visual evidence:** the pre-fix Visual Agent mobile capture `ceramist/mobile-390/01__diagnostics_lab_workspace_dental-lab_tab_priority.png` showed the role guide expanded to three full instruction rows above the production counters. It consumed a large portion of the first mobile viewport. The same partner UX already used the component's compact/collapsible mode in the medical-lab and shared diagnostic workspaces.
- **Correction:** `DentalLabPlatform.tsx` now passes the existing `compact` option to `WorkspaceRoleStart`. All role instructions remain available; the explanatory step list is collapsed by default so the user's production queue and metrics gain screen space.
- **Current code checkpoint before this documentation update:** `6c54b867248fe214da17cc1de17e73a9d2ff2264`. A fresh Visual Agent mobile/tablet/desktop capture and exact-head CI are required before treating this correction as accepted.
- **No business-process or permission behavior changed.** This is a presentation-only density correction consistent with the existing role-start component and the cabinet UX contract.
- **Release classification: NOT READY** pending exact-head verification and the remaining release blockers.

---

## Follow-up checkpoint — 2026-12-11 (odontogram main-divergence review)

- A file-level comparison of the 8 commits present on `main` but missing from PR #355 found 11 changed paths, all in the odontogram / patient-chart area. A blanket merge or rebase would overwrite meaningful work already present on the integration branch.
- **Preserved stronger feature-branch behavior:** clinical-chart/photo/billing access remains routed through explicit permission helpers; the chart/editor retains dirty-draft and patient-switch protection; odontogram plan sync remains limited to the DentVision-generated unapproved draft and does not delete or overwrite clinician-authored plans. The corresponding `main` versions remove or weaken these protections, so they were not copied.
- **Safely ported from `main`:** WebGL hit testing now selects a tooth only within a bounded radius of the dental arch. Empty-canvas clicks no longer select an unrelated nearest tooth. Keyboard fallback labels a tooth with no saved assessment as `Не обследован`, not `healthy`.
- **Regression tests added:** the WebGL test suite covers selection within the hit radius, rejection between the arches / outside the model, and the unexamined accessibility label.
- **Source-of-truth alignment:** this preserves the master-spec distinction between a saved clinical finding and missing data, and the cabinet UX rule that critical clinical state must be explicit. Missing data is not a healthy finding.
- **Current code checkpoint:** `b83e61af5e722e73fc6a71270741d92052ba0af7` on `feature/medical-lab-role-queues-20261204`. Exact-head CI, Quality Gate, Vercel and fresh visual artifacts must be re-read for this SHA; results from earlier commits do not certify it.
- **Integration boundary:** PR #355 remains unmerged; 442 commits ahead / 8 behind `main` at the preceding comparison. No blanket merge, rebase, main write or history rewrite was performed. Continue with selective review only.
- **Release classification: NOT READY.** Clinical/mobile acceptance of the odontogram and the remaining RB-035 / PHI / legal / provider / staging / DICOM-PACS-LIS / Android / partner lifecycle gates remain OPEN/PARTIAL.

---

## Follow-up checkpoint — 2026-12-11 (supplier status visual correction)

- **Evidence inspected:** the supplier-owner desktop and mobile PNGs in the Visual Agent artifact from run `48713289522` showed the Russian supplier cabinet displaying the raw lowercase status `pending`. The component indexed a case-sensitive `STATUS_LABEL[me.status]` map and also compared approval states case-sensitively; therefore lower-case backend values bypassed localization and could receive the wrong status styling.
- **Correction on the existing PR branch:** `src/lib/supplierWorkspacePresentation.ts` centralizes normalization, Russian label resolution, and approval-state detection. `SupplierWorkspace.tsx` now uses the same normalized interpretation for badge text, color and icon.
- **Regression coverage:** `src/lib/supplierWorkspacePresentation.test.ts` covers lower/upper/mixed-case values, approval states, unknown values and missing statuses.
- **Visual verification boundary:** the screenshot finding is confirmed on the pre-fix artifact; a fresh screenshot for the new code is still required. Do not call this visual correction accepted until the current-head E2E Visual Agent artifact is inspected.
- **Other visual follow-up:** the duplicate diagnostic-centre / medical-laboratory inner header has a code correction in `DiagnosticsLayout.tsx`; fresh desktop/mobile captures are still required to verify that the page now has one clear title.
- **Current source checkpoint before this documentation update:** `b249fca415b249674ff5fdbb6a79169d2e0738f9` on `feature/medical-lab-role-queues-20261204`. This SHA includes the supplier helper, regression test and UI integration. Exact-head CI / visual evidence is not yet complete; the new CI run is pending and Quality Gate is in progress. Earlier E2E was cancelled when this newer commit superseded its SHA.
- Branch remains PR #355 → `main`, unmerged. The branch is 440 commits ahead and 8 behind `main`; odontogram files in the 8 main-only commits still require an explicit three-way file review. No merge/rebase/main write was performed.
- **Release classification: NOT READY.** RB-035, PHI lifecycle/restore, legal/EDS, payments, DICOM/PACS/LIS, Android hardware, complete partner lifecycles and clinical/mobile odontogram acceptance remain OPEN/PARTIAL.

---

## Follow-up checkpoint — 2026-12-11 (compile + screenshot evidence integrity)

- Exact head `3b62b6a6132ef74128e05738f034809caf26cf87` includes the missing IAM helper import correction and the diagnostic center/laboratory duplicate sub-header suppression. Both are source corrections, not release acceptance evidence.
- Visual Agent artifact `visual-evidence-agent-48713289522` covers 49 roles × desktop 1440, tablet 820 and mobile 390. All 147 runtime summaries reported zero console, page, failed-request, HTTP or server errors.
- The role-evidence ZIP also contained fully white 1440/1920/768/mobile-Safari images. Its runtime files marked those projects `skipped`; the E2E `afterEach` hook was incorrectly screenshotting `about:blank` for every non-passed status. The hook now removes skipped screenshots and writes explicit `screenshotCaptured: false` metadata. Skipped viewports are not counted as visual evidence; the separate Visual Agent/Mobile Design artifacts are authoritative for those sizes.
- Do not close the role/context blocker or call the viewport matrix complete until a fresh exact-head artifact confirms: three canonical role captures, skipped project metadata without placeholder PNGs, and full Visual Agent/Mobile Design results.

---

## Continuation checkpoint — 2026-12-11 (PR #355 branch-selector request lifecycle)

- **Historical line (superseded):** `feature/medical-lab-role-queues-20261204`, PR #355 → `main`. PR #355 was merged on 2026-12-12 as `f8820e5802d31c67df52327965a853a1cf96d087`; its preserved recovery ref is `backup/pr355-preserve-20261212`. This branch is not the current execution line.
- **Confirmed E2E signal:** run `48713289522` passed Quality Gate, frontend/backend lint, browser UX, mobile design and Visual Agent; the role/context design gate had 174 passes and one failure for an unresolved `GET /api/branches` on the assistant CRM schedule.
- **Root cause in the client read path:** `WorkspaceSwitcher` enabled the complete branch-list query whenever an active `branchId` existed, even while the selector was closed. On hard route loads this produced a non-essential branch inventory request solely to render the selected branch label. `GET /api/iam/me/contexts` already knew the selected branch ID but did not return its label.
- **Implementation in this checkpoint:** the IAM context read model now returns only each workspace's active default/selected branch label and code; it does not grant branch membership or broaden authorization. The switcher renders that label without a list request, fetches the complete list only while the selector is open, forwards TanStack Query's `AbortSignal`, and uses the authenticated token's selected branch for branch-scoped users with multiple assignments.
- **Regression coverage:** branch-label/default/assigned/active-branch isolation tests, a client test for forwarding cancellation, and the existing role/browser gates. Server membership checks and `/api/iam/switch-context` authorization are unchanged.
- **Verification status:** exact-head CI, Quality Gate, RB-034 and visual/mobile artifacts must be inspected after this commit. Do not close the E2E blocker or certify a release on ancestor checks. The retry's `/api/auth/me` / `/api/auth/refresh` 401 remains a separate signal until the exact-head rerun proves it resolved or isolates it.
- **Integration status:** PR #355 remains unmerged and the branch's divergence from the newer `main` must be reconciled only after exact-head checks and an explicit three-way review. Release remains **NOT READY**; RB-035, PHI lifecycle/restore, legal/EDS, provider, staging, DICOM/PACS/LIS, Android hardware, partner lifecycle and odontogram clinical acceptance remain OPEN/PARTIAL.

---

## Continuation checkpoint — 2026-12-04 (single integration branch)

- **Canonical repository:** `drtamirlan911-cell/DentVision1`. All active implementation, fixes, tests and documentation continue only on `feature/medical-lab-role-queues-20261204` through PR #355 → `main`. No new working branch, force-push, history rewrite or direct `main` write.
- PR #356 was reviewed and merged **into this feature branch only** at `db5fe0b9e316e2bfcfe22503e52a73e42b53612f`; it is not a second active development line. Its navigation/IAM/E2E changes are included in #355.
- PR #355 exact head at this checkpoint: `62f18db77aeb638bd3af8e4d52ae7ecc5f1864a5`; base `main`. Latest exact-head workflow runs: CI `47378382321`, Quality Gate `47378381973`, RB-034 `47378381923`; all were still in progress at the last status read. A fresh run is required after documentation-only follow-up commits. Do not treat ancestor-SHA checks as certification.
- Medical-lab fixes on this line: explicit receiving-lab branch, organization/branch/assigned access scopes, auditable validator/doctor assignments, result release lifecycle protection, self-QC validator rejection both before and under row lock, and identity-aware queue count/list parity.
- Navigation/IAM fixes integrated from #356: diagnostic-finance is sent to settlements rather than the clinical cashier queue; clinic price-list query is permission-gated; expense delete action target meets 36px minimum; Clinic A is explicit in cross-tenant E2E; optional AI-history navigation cancellations are classified narrowly.
- Diagnostics analytics/privacy fixes: center/lab operational statistics require diagnostics.read/manage or lab.read/manage; partner finance statistics require both billing.read and analytics.read and use active-scope settlement aggregates only; clinic statistics require diagnostics.read/manage. The clinic referral list, dashboard, and direct referral detail now enforce the active clinic diagnostics permission server-side. A clinic finance role without it receives no patient/referral data and no referral query is sent from the statistics page.
- PR #351 remains a preserved Draft, not merged or deleted. Git-tree comparison of its 115 changed paths against the current integration tree found 82 byte-identical files, 33 updated versions, and no paths missing from the current tree. Critical branch-scope, auth/session, diagnostics, inventory, lab and patient-portal files were reviewed; current versions contain stronger scope/branch checks. Do not merge its stale branch wholesale; selectively review any future unique contribution on this same integration branch.
- Release remains **NOT READY**. RB-035 full route × role × tenant × organization × clinic × branch × session allow/deny and mutation coverage, PHI lifecycle/restore, browser/network, branch protection, legal/EDS, staging restore, payments, DICOM/PACS/LIS, Android hardware and full partner lifecycle evidence remain OPEN/PARTIAL. Issue #311 remains the cross-scope integration ledger.

---
## 2026-12-02 — Keep visual evidence on a seeded clinic context (PR #353)

- Use the real workspace switcher to select `E2E Clinic A` before mobile screenshots. Never infer that the first visible clinic membership is the canonical seeded test tenant.
- Require a deterministic patient card and schedule appointment on CRM visual routes; assert branch-consistent fixture data so a green layout gate also proves representative CRM data is visible.
- Keep branch/session security, negative authorization combinations and all domain mutation/lifecycle tests in RB-035; profile identity parity and screenshot geometry are not authorization certification.
- Re-check every CI gate, Quality Gate, RB-034 and Vercel Preview on the new exact PR head. Do not reuse old-SHA statuses.
- Continue with bundle splitting only after the CRM visual run is stable; preserve existing chunk budgets rather than suppressing the warning.

---

## 2026-12-02 — Lock canonical role inventory to browser acceptance (PR #353)

- Keep the 49 role identities synchronized with the 8 clinic + 28 diagnostic/medical-lab/dental-lab canonical registry entries. The new E2E parity test is the source-level guard for both role-design and Visual Agent.
- Next: run the entire CI suite on the new exact PR head; inspect all 49 role results, screenshots, runtime logs and any skipped tests. Fix failures in the same PR branch and rerun the exact-head gates.
- Then continue RB-035 with explicit route × role × tenant × organization × clinic × branch × session allow/deny cases and authorized mutations. A profile or visible menu is not an authorization proof.
- Keep Academy content versioning/assessments/certificates/schedule/finance, full dental/medical diagnostics and lab integrations, supplier returns/payouts, employer lifecycle and the other release blockers classified as PARTIAL / OPEN until end-to-end evidence exists.
- Do not merge PR #353 or mark DentVision production-ready while RB-029 P0, RB-031, RB-033, RB-035 and legal/provider/staging/mobile gates remain open.

---

## 2026-11-29 — Workspace navigation usability correction (PR #353 candidate)

- Authenticated users entering any non-AI workspace now reveal the sidebar immediately; the 15-second AI greeting fallback does not restart on every route change.
- AI starter prompts now use active-scope and role-specific wording for clinics, diagnostic centers, medical and dental laboratories, suppliers, lecturers, academies, employers, patients and students.
- Mobile cabinet shortcut labels identify the active organization type. Settings clinic controls and the read-only service overview are restricted by active context and management capability.
- Diagnostic-center daily queue/referral/booking tabs remain primary; equipment, cashier, finance, payments, services and team are still available through one secondary selector. Diagnostic-center and medical-lab role guides collapse their instructions by default without removing any step.
- Added unit regression tests for first-run navigation, role-aware AI prompts and mobile cabinet labels. Exact-head CI and visual evidence must pass before these changes are accepted.
- Dynamic visual coverage for supplier, academy, lecturer and employer organization contexts remains an open testing task. No release certification is implied.
- Release remains **NOT READY**; separate privacy, legal, staging, provider, mobile and operational blockers remain open.

## 2026-11-27 — Corrected partner monetization and PR #353 checkpoint

- Current candidate snapshot: PR #353, branch `integrate/jarvis-product-knowledge-20261125`, HEAD `0f6c877ee2ce56082c3ecadec2c781e636a2fc6c`, 143 commits / 150 changed files; PR open and not merged. Quality Gate and RB-034 are running, CI is queued, Vercel Preview is pending for this SHA.
- **Marketplace SHOP-013 buyer cancellation:** authenticated `PATCH /api/shop/orders/:id/cancel` is wired to owner-scoped atomic cancellation; cash/unpaid/pending state only, rejects payment intent/online evidence, restores stock transactionally, and records/retries DentCash reversal without restoring stock twice. The buyer UI now hides cancellation for known payment identifiers/outcomes. Backend regression tests and `e2e/tests/marketplace.spec.ts` scenario cover buyer isolation and stock restoration; exact-head CI/E2E is pending.
- **WebGL odontogram implementation added:** procedural 3D tooth meshes with morphology-driven root counts, permanent/primary FDI arch mapping, current patient statuses and existing tooth-selection/status handler; 2D clinical chart remains available. Regression tests cover single/double/triple-root meshes, 32 permanent / 20 primary FDI positions and the no-WebGL keyboard-accessible fallback.
- **Odontogram component-size gate:** reusable status swatches and chart buttons extracted; `src/components/Odontogram3D.tsx` reduced below the 800-line release-gate ceiling.
- **WebGL odontogram is not yet a closed release blocker:** exact-head CI / Quality Gate, visual browser review, tooth-by-tooth clinical morphology, treatment-surface parity, mobile performance and clinical sign-off remain required.
- Active business policy: clinic CRM SaaS is a separate revenue stream. Diagnostic / 3D centers, medical-analysis laboratories and dental laboratories each pay the defined monthly active-branch subscription **plus** the applicable settlement-based transaction commission.
- Active branch prices: Diagnostic Center ₸49,900 / active billable branch / month; Medical Laboratory ₸19,900; Dental Laboratory ₸29,900. Transaction commission rates, caps, minimums and volume tiers remain those in Sections 5–7 of `docs/business/DENTVISION_PARTNER_ECONOMICS.md`.
- PR #353 restores partner subscription invoice issuance, the monthly invoice cron and notifications, and subscription billing UI in diagnostic / laboratory Finance workspaces. The cron issues invoices; it does not itself debit a payment method.
- The 2026-11-26 CRM-only / commission-only amendment is withdrawn and must not be used as implementation authority. Suppliers, academies and employers retain only the separately specified models; do not invent partner branch fees for those verticals.
- Quality Gate and RB-034 succeeded and Vercel status was successful on the audited code head; CI was still running when checked. These documentation corrections change the branch head, so all exact-head checks must run again. Partner verticals and the overall release remain PARTIAL / NOT READY pending provider, legal, staging, mobile and operational acceptance.

---

## 2026-11-26 — Withdrawn commission-only implementation draft (historical; not active policy)

- The 2026-11-26 proposal to make clinic CRM the only recurring product and remove partner branch subscriptions was an incorrect policy interpretation. It is withdrawn by the owner-confirmed 2026-11-27 clarification in `docs/business/DENTVISION_PARTNER_ECONOMICS.md`.
- Do not remove partner branch subscription invoice issuance, scheduling, billing UI or Platform Finance reporting. The branch-priced Diagnostic / 3D, Medical Laboratory and Dental Laboratory models require both the monthly branch subscription and their separate transaction commission.
- Historical invoices, payments, subscriptions and revenue entries remain immutable; no retroactive deletion, re-pricing or automatic refund is authorized.

---
## Historical PR #353 integration and release-gate checkpoint — 2026-11-26 (pre-correction snapshot)

### Verified source state

- Main is `88ac207cefad1ba42e3b272b3e4a868662eb91bb`; PR #352 is merged.
- PR #353 is the current integration candidate: `integrate/jarvis-product-knowledge-20261125`, code HEAD `96ef732508d3097ef0466018aa4831b129a4e895`, 100 commits ahead / 0 behind main, 126 changed files, GitHub mergeable flag true. It is not merged.
- PR #351 remains open/draft. Its unique Jarvis work is being reconciled through #353; do not merge its older overlapping branch independently.
- Exact code-HEAD CI, Quality Gate and RB-034 all succeeded. CI details: Core E2E 262 passed / 5 skipped; Browser UX 4; Mobile Design 16; Role/Context 147 passed / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed. Frontend lint, backend lint and lint-test jobs passed.
- All PR #353 review threads are resolved (0 unresolved). The corrected branch-contract test and one-shot mock-reset test passed on the exact code SHA.
- Vercel has no deployment for `96ef732508d3097ef0466018aa4831b129a4e895`; the GitHub Preview status fails at the build-rate-limit gate. The latest READY deployment is from older SHA `8133e87f0d5b69de4d1e8104157c7127122dcf31` and is not valid evidence for this candidate.

### Ordered next actions

1. **Restore Preview verification without changing production configuration.** Check the deployment quota/build-rate-limit in Vercel. Do not create repeated no-op commits or treat an older preview as current. Once a deployment exists for the exact PR SHA, verify build readiness, app startup, primary role workspaces, branch switching, patient portal, partner read-only projections and responsive/mobile flows.
2. **Complete merge governance.** Confirm required repository branch-protection checks and approvals from the repository owner. GitHub's mergeable flag is not proof that the Vercel Preview requirement is satisfied. Keep PR #353 open until the exact current head has all required checks.
3. **Merge only the reviewed integration candidate.** Preserve the original PR #351 branch and history. Do not reintroduce overlapping #351 files that were superseded by merged #352.
4. **Post-merge verify main.** Rerun CI/E2E, Quality Gate, RB-034 and Vercel against the newly created main SHA. Confirm Prisma migration ordering and that deployment migration execution is still limited to the intended environment. No production database migration or PHI operation is authorized by this code review.
5. **Reconcile remaining IAM and workflow parity.** Continue the full patient-route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix (RB-035), partner branch isolation, clinic operational workflows, and role-by-role cabinet acceptance. A route or tab existing is not a completed workflow.
6. **Continue P0 data-protection work separately.** RB-029 remains P0/OPEN. Require historical PHI inventory, worker drain, key rotation/old-key handling, retention/export/deletion, encrypted derivatives, backup/restore and approved staging reconciliation before any strict cutover. Do not run historical-data writes from this branch review.
7. **Keep domain classifications honest.** Diagnostic Center, Medical Laboratory, Dental Laboratory, Supplier/Marketplace, Academy/Community and Employer remain partial until their full intake → operation → exception → finance/settlement → audit → mobile acceptance paths are proven. The new AI partner tools are bounded read-only summaries, not complete partner operations.
8. **Maintain scope boundaries.** `aiEmployeeTaskScope.ts` is a resolver prerequisite only; cross-partner AI Employee task queues are not enabled. Product Knowledge is a local lexical guide lookup; live permissions and live business data must continue to come from server-authorized tools.

### Release decision

**NOT READY.** The source-level code gates passed on `96ef732508d3097ef0466018aa4831b129a4e895`, but Preview is absent for that SHA and several legal, security, staging, provider, financial, mobile and product-completeness blockers remain open. The documentation checkpoint added below is non-code; its new commit still requires fresh exact-head checks.

---

## 2026-11-24 — PR #352 clinic acceptance continuation

- Added an explicit clinic acceptance step after verified dental-lab delivery. It is bound to the active clinic and branch, the latest persisted shipment proof and the delivery recipient; retries are idempotent per shipment.
- Starting a remake appends the prior clinic acceptance and feedback to `clinicAcceptanceHistory`, then clears only the current-cycle acknowledgement while preserving shipment/event history. The clinic CRM displays prior cycles; operational lab roles see feedback/history and logistics views do not.
- Candidate E2E covers first delivery acceptance, remake reset, second delivery acceptance, pre-delivery denial and idempotent retries. Do not call D10 complete until exact-head CI/E2E and the remaining financial, CAD/CAM, materials, tax, warranty, refund/chargeback and desktop/mobile requirements are complete.

---

## 2026-11-23 — Branch reconciliation checkpoint

- Canonical integration base: `main` at `758ffe7f39112848df701a8b988f44af03845597`.
- PR #350 / `security/rb035-inactive-branch-access-main-20261119` is based on common ancestor `da1257fc650f536c76583bdff570906290b92bcd`; it has 100 commits ahead and is 3 commits behind current main. GitHub reports `mergeable=false`, `mergeable_state=dirty`.
- PR #351 / `feat/user-jarvis-product-knowledge-20261120` uses the same common ancestor; it has 312 commits ahead and is 3 commits behind current main. GitHub reports `mergeable=false`, `mergeable_state=dirty`.
- PR #352 / `fix/partner-workspace-context-ux-20261120` is based directly on current main; its latest candidate is checked separately by exact-head CI. It is the only currently mergeable candidate, but remains unapproved for merge until all gates pass.
- The three commits missing from #350/#351 are the government-partnership strategy documentation, execution-plan alignment and README index. Both stale PRs modify `DENTVISION_EXECUTION_PLAN.md`; this document must be reconciled without dropping either the government strategy or candidate work.
- Changed-path overlap: #350∩#351 = 26 files; #350∩#352 = 19; #351∩#352 = 11; shared by all three = 8. Overlap is not proof of identical logic; source, tests, migration and RBAC semantics require a three-way review.
- Integration rule: do not merge one feature branch wholesale into another. Keep #350 (RB-035 archived-branch access) and #351 (Jarvis product knowledge / AI workspace) as preserved source candidates. Port only reviewed, non-duplicated changes into the current-main-based integration candidate, reconcile shared IAM/diagnostics/lab files explicitly, and run exact-head tests. Keep source PRs open until every unique change is either integrated and verified or explicitly documented as deferred.
- No PR was merged, no branch was force-pushed, and no production/staging data was changed during this reconciliation review.

---


## 2026-11-23 — Partner branch billing evidence correction

- An hourly job, gated by REMINDER_CRON_MS, issues immutable invoices for the current UTC month. It scans active Diagnostic Center and explicitly classified Medical/Dental Laboratory organizations, is idempotent per organization/period and sends in-app notifications only to members with scoped Billing/Finance permissions. It creates no payment and does not auto-debit.
- Platform Finance has an invoice-issuance panel; partner Finance has a scoped invoice list and can initiate Kaspi QR payment. The partner UI polls provider status and uses the shared confirmation route.
- Shared settlement verifies the invoice-bound Payment ID, amount and currency, updates the partner subscription period, and records PARTNER_BRANCH_SUBSCRIPTION revenue atomically. Failed/expired provider results release only the matching pending invoice hold.
- Branch create/activate/archive events are recorded prospectively. Invoice quantity uses the branch state at the month boundary; requests before the available history baseline fail closed rather than inventing prior history.
- Still open: entitlement enforcement on every partner-scoped API; dunning and automated retry/recovery; proration and credits; refunds/credit notes; VAT/tax invoices and EDS; bank/accounting reconciliation; live Kaspi merchant/callback acceptance and staging/operator proof. No automatic charge is performed by the scheduler. Partner verticals remain PARTIAL and D10 remains OPEN.
- Exact-head CI still has ACADEMY-010/011 failing on the prior SHA. No main merge or production/staging write is authorized.

## Marketplace / Supplier OS — seller shipment and proof-of-delivery slice — 2026-11-21

- Added supplier-owned shipment records for carrier, tracking number/link, shipment status and proof of delivery, plus durable event history linked to the canonical order and supplier.
- Supplier owners/managers can register a shipment only for an order in their active supplier queue. Repeating identical tracking data is idempotent; a conflicting second shipment is rejected.
- A supplier can no longer move an order to "shipped" through the generic status endpoint. Carrier and tracking number are required.
- Delivery close-out requires a HTTPS proof-of-delivery URL and recipient name. The actor/time/event are saved; only an order explicitly assigned to this single supplier advances the canonical order to delivered and triggers existing order-close effects.
- For split-supplier orders, shipment status remains seller-local and does not falsely close the buyer's full order. Full per-seller allocations and global aggregation remain open.
- The UI exposes tracking and proof-backed delivery actions. This is manual evidence entry, not a live carrier integration; label purchase, carrier APIs/webhooks, scanner hardware and automatic POD remain open.
- Returns/RMA/refund/chargeback and seller-platform reconciliation remain open; the current dispute list is not a complete return workflow. Supplier and Marketplace remain **PARTIAL**.

## Marketplace — buyer-side item-level return request — 2026-11-21

- Added a buyer-owned `POST /api/shop/orders/:id/returns` workflow backed by the existing canonical Dispute lifecycle. The order owner is checked server-side; product names, IDs, quantities, prices and seller attribution are snapshotted from persisted order lines, never trusted from the browser.
- Added `MarketplaceReturnItem` records for exact order-line index, product/seller snapshot, quantity, unit price, reason code and buyer note. One request can contain several lines and sellers; duplicate lines and quantities above the remaining purchased balance are rejected.
- The endpoint locks the order row, validates delivery/payment status and remaining quantity, requires an idempotency key plus payload fingerprint, and writes an audit event. Paid shipped orders accept non-delivery claims; delivered paid and delivered cash-on-delivery orders accept item-condition claims.
- Buyer order history now returns line indexes and the return-request history. The Finance dispute projection includes the line-level request snapshot.
- Supplier responses are allowed only for the exact return-request lines assigned to that seller. The supplier dashboard queries return claims by the line-level seller snapshot rather than the latest-200 global orders.
- Item-level return resolution is blocked in the legacy order-wide cashback reversal path. Until Finance can approve exact quantities and issue provider refunds, cashback/commission compensation and seller settlement reversals per line, an item-level dispute cannot be marked `resolved` through the old full-order path.
- **Boundary:** no evidence-file upload, physical pickup/RMA label, warehouse inspection/disposition, supplier warranty/remake, provider refund or line-level settlement/reconciliation yet. No date-window policy is enforced because a structured returns policy has not yet been agreed. Marketplace/Supplier remains **PARTIAL**.

## Marketplace / Supplier OS — seller-side claim response — 2026-11-21

- Added `SupplierDisputeResponse`, an immutable supplier response linked to the canonical dispute, order and supplier. A unique dispute/supplier constraint prevents contradictory duplicate submissions; identical retries are idempotent.
- Only an owner/manager in the active supplier workspace can respond, after the server verifies that at least one canonical order line belongs to that supplier. Ownership is resolved from the immutable per-line `supplier_id` checkout snapshot, not the order-level primary supplier pointer; historical lines without a seller snapshot use current product ownership as a compatibility fallback. This preserves independent seller access in multi-supplier orders while denying unrelated sellers. Product-only claims remain visible but do not expose this order-response action.
- The supplier can acknowledge receipt of a return request or contest the claim and must provide a 10–2,000 character explanation. The actor and timestamp are preserved and the action is audit-logged.
- The response is evidence for platform adjudication only: it does not alter global dispute/order status, create a refund, reverse cashback, issue a chargeback or move wallet/ledger balances. Financial decisions remain in the governed platform/Finance workflow.
- The supplier dashboard queries only disputes associated with the supplier's visible order lines/products and returns the current supplier's own response. The previous global latest-50 disputes query and client-side filtering are removed.
- The existing superadmin-only `GET /api/disputes` projection now includes supplier responses and the related supplier identity, so platform adjudicators can inspect the seller's recorded position without opening seller-private cross-tenant data. The superadmin Finance → Disputes detail view renders the supplier position, supplier identity, status and timestamp as evidence for review.
- Response creation and its audit event are committed in one database transaction while the canonical dispute row is locked; this prevents a response from being recorded concurrently after platform resolution. Non-owned/unsupported claims return the same not-found result to avoid claim-ID enumeration.
- The additive migration is included in the isolated E2E database bootstrap. No production/staging database migration or financial operation was performed.
- **Boundary:** one immutable response per supplier per order claim; no evidence-file upload, buyer/seller conversation thread, RMA authorization/label, courier pickup/inspection, refund/payment-provider action, chargeback workflow or complete multi-seller line-allocation lifecycle. Supplier/Marketplace remains **PARTIAL** pending exact-head CI/E2E, mobile/operator and end-to-end financial reconciliation evidence.

## Dental Laboratory OS — production, dispatch and partner finance vertical slice — 2026-11-21

- Added a first-class service catalogue scoped to the canonical Laboratory entity. Owners/managers control service code, type, material, description, published list price and turnaround days; production members receive read-only active entries.
- Verified clinics can inspect active services and prices from a verified/published partner before transferring a case. On assignment, the selected service is revalidated against the receiving laboratory and the canonical LabOrder stores immutable service ID, service-name and price snapshots; later catalogue price edits do not rewrite an accepted case. Legacy clinic-created orders remain assignable without a catalogue selection.
- Added courier dispatch and pickup handoff as explicit records. Courier dispatch requires carrier and tracking number; pickup is a separate state. A generic status patch cannot mark an order delivered. Recipient handoff requires an HTTPS proof reference and recipient name, writes immutable shipment events/audit and notifies the clinic.
- Shipment attempts are one-to-many per order, so a remake can be dispatched again without overwriting evidence from a previous attempt. The lifecycle API returns all attempts and their event histories. Logistics members can only see ready/delivered handoffs and a minimized case projection, not patient identifiers or clinical details.
- The owner/manager can assign and reassign a technician directly from the production queue; assignment is backed by the laboratory-member check and a durable order event. The work-item detail panel loads the canonical lifecycle and merges production and shipment events into one chronological history. Clinical notes and that history are not available to courier/logistics roles.
- Partner Lifecycle E2E now covers courier and pickup delivery, invalid/non-HTTPS evidence, role and tenant denial, idempotent retries, clinic remake request/manager decision, repeat production and a second shipment while retaining the first shipment's immutable evidence. This is candidate coverage until a non-cancelled exact-head CI run passes.
- Payment settlement is integrated separately from delivery: after a delivered order and approved immutable price snapshot, the payment-settlement path validates the actual payment amount, persists the payment ID/snapshot and records the idempotent `DENTAL_LAB` partner-economics ledger transaction. Delivery/assignment alone do not trigger commission.
- Added a partner Finance tab backed by the laboratory's own `PARTNER` wallet and scoped economics rows: paid gross, DentVision commission, laboratory net, available balance, payout history and ledger discrepancies. The shared wallet ownership guard resolves `organizationOriginalId` before `organizationId`, matching the original Laboratory id used by settlement.
- Added a laboratory payout request endpoint using the shared double-entry payout service. Pending/approved amounts reserve available balance; wallet-level locking prevents concurrent over-request; the ledger is posted only when payout reaches `paid`. Finance/management members receive payout-state notifications; technicians and couriers cannot access Finance or request payouts.
- **Boundary:** this slice does not yet constitute the complete laboratory business OS. Case invoice creation and tax-document lifecycle, active-branch subscription billing, per-case material/labour cost capture, warranty/remake cost allocation, refunds/chargebacks and external bank payout evidence remain open. Dental Laboratory remains **PARTIAL**; D10 remains **OPEN**.
- Exact-head CI, Quality Gate, Partner Lifecycle E2E, visual/mobile acceptance and production migration evidence are required before merge or production use.

## Medical Laboratory OS — accession barcode and specimen custody — 2026-11-21 (candidate PR #352)

- New orders assigned to a medical laboratory now require accession; pre-existing orders remain legacy-compatible and are not assigned invented historical barcodes.
- Added one canonical specimen record per physical tube, unique accession barcode, specimen/container type, optional measured volume, current location, collection/receipt actor and timestamps.
- Added barcode scanning for laboratory intake. Receipt/rejection is order- and active-lab-scoped, changes one specimen under transaction lock and writes a durable custody event. The canonical order advances to `received` only after all registered tubes have a disposition and at least one is accepted.
- Added child aliquots with a separate accession barcode and immutable parent reference; measured aliquot volume is checked against the parent volume when known.
- Entering processing now transitions accepted tubes into processing and writes per-specimen events in the same order transaction. Status-only collection/receipt is blocked for accession-required orders.
- The Medical Lab cabinet now exposes barcode registration, scanner input, specimen/aliquot lineage and custody history. Added helper, contract and Partner Lifecycle E2E coverage for access denial, bypass attempts, barcode validation, receipt, duplicate scan, aliquot lineage and custody events.
- **Boundary:** source candidate only. No physical scanner/label-printer device protocol, specimen courier chain between clinic and lab, analyzer/LIS protocol integration, calibration/external QC program, critical-value acknowledgement, corrected-result delivery or complete mobile/production acceptance is certified. Payment-confirmed medical-analysis economics, the role-scoped Finance surface and a payout-request workflow are now connected; bank payout execution/evidence, refunds/chargebacks, formal tax invoicing and full external reconciliation are not certified. Medical Laboratory remains **PARTIAL**; exact-head CI/E2E and operator evidence are required before merge or production use.

---
## Diagnostic Center OS vertical slice — 2026-11-21 (candidate PR #352)

- Added a scoped equipment register for CBCT, OPG, TRG, intraoral, CT, MRI and other modalities, including manufacturer/model/serial number, room, DICOM AE Title metadata and maintenance date/status.
- Added a diagnostic-center worklist with server-side center scope, status filtering, emergency/urgent priority ordering, a minimized patient-data projection, and assignment of active equipment to a referral. Mutations require the active diagnostic-center context and an authorized organization manager role; changes are audit-recorded.
- The cabinet now has dedicated **Worklist** and **Equipment** tabs. The active IAM workspace is preferred over membership ordering; ambiguous or unrelated contexts require explicit workspace selection rather than silently opening the first diagnostic organization.
- Added the migration to the CI E2E database bootstrap and route/data-contract coverage.
- Enforced a role-aware referral state machine for center actors: manager acceptance, required date/time for scheduling, arrival and acquisition stages, and a radiologist-only signed-result gate before the clinic-delivery transition. State writes use expected-status compare-and-set; the center price is resolved from its own active catalogue and client-submitted cost is ignored.
- Added an authenticated work-item detail endpoint and a first-class detail workspace with minimal patient projection in the queue, clinical-detail access restricted to manager/clinical roles, files, report, comments and audit timeline. Finance-only memberships see a redacted queue and receive 403 for the clinical card.
- Added center team visibility and assignment from the work-item card: managers can view current DiagnosticCenterMember records and assign an operator/radiologist only when both the legacy center membership and matching organization-scoped PersonRole exist. Referral assignments are durable/audited and unique per center/user; migration deduplicates prior operator/radiologist records while preserving referral links.
- Partner Lifecycle E2E coverage now exercises referral acceptance, catalogue price snapshot protection, mandatory schedule, arrival/acquisition order, generic-completion bypass denial, radiologist signing, signed delivery to clinic, detail/tenant isolation, team visibility, role-denied assignment and foreign-user assignment rejection.
- Signed conclusions are now append-only: the first signature is committed under a referral row lock, can only be issued during `IN_PROGRESS` for a diagnostic-center case, and cannot be overwritten through the initial-sign endpoint. Migration backfills existing signed rows as immutable version 1.
- Only the assigned, active, organization-scoped radiologist can issue a center report correction. A correction requires a reason, creates the next signed version, records author/time and an audit event, returns the referral to `COMPLETED`, and requires a second controlled delivery to the clinic. The detail view displays the full signed-version history; AI-confirmed reports also enter the version ledger.
- Diagnostic attachments use bounded multipart upload (60 MB, two concurrent uploads), extension/MIME/signature checks and clinic/referral-scoped S3 object keys. PostgreSQL stores metadata and object keys only; detail responses no longer cache expiring signed URLs. Each explicit open request re-checks referral/tenant/clinical-role access, issues a 5-minute signed URL and records an access audit event. Center file deletion is limited to the uploader or a center manager; metadata is removed transactionally before best-effort object cleanup to avoid dangling clinical records.
- DICOM Part 10 uploads are parsed before object persistence: required File Meta Information version/group length, Media Storage SOP identifiers, Transfer Syntax, matching dataset SOP identifiers, Study/Series/SOP Instance UIDs and available modality/date/accession/image-geometry fields are checked. Supported metadata encodings are Implicit VR Little Endian, Explicit VR Little Endian/Big Endian and selected encapsulated JPEG/RLE syntaxes; malformed/truncated Pixel Data or unsupported syntax fails closed. The original object stays in private S3; normalized Study → Series → Instance rows are linked to the exact referral file, center and assigned modality where present. Duplicate SOP Instance UIDs are rejected; a Study UID cannot be rebound to a different referral; deleting its final instance prunes empty Series/Study rows. Referral detail exposes metadata but never the object key or signed URL.
- Attachment access is capability-based, not one blanket membership check: clinic-side medical reads require the canonical clinic-role `medical.read`; diagnostic/laboratory attachments use scoped `files.read`; uploads require `files.write` in partner workspaces or `medical.write` in clinics. Clinic cashier/accountant/reception-only roles cannot read clinical cards or attachments. The invited `diagnostic_radiologist` IAM key is normalized to the canonical RADIOLOGIST permission definition.
- Diagnostic-center worklist detail is split into two projections: operational roles (operator, reception, admin/manager) see the minimum operational fields and allowed file metadata, while roles with `medical.read` see the clinical fields, signed report and version history. Generic referral detail requires `medical.read`. E2E covers finance/clinic cashier denial, operator redaction plus `files.read`, and assigned radiologist full detail access.
- Foreign-clinic E2E coverage rejects attempts to request a file URL for another clinic's referral. DICOM E2E creates a compliant Part 10 object, checks the Study/Series/Instance index when S3 is configured, rejects malformed metadata before upload, tests cross-referral download denial and verifies final-instance cleanup. In CI without S3 secrets, the object-storage path is expected to fail closed with 503 and no database rows; that does not count as live object-store acceptance. Malware scanning, archive retention and production bucket policy still require infrastructure acceptance.
- **Boundary:** the current RIS slice stores clinic-uploaded DICOM Part 10 objects in private S3 and indexes supported Part 10 Study/Series/SOP metadata; it does **not** implement network DICOM DIMSE C-STORE/C-FIND/C-MOVE, DICOMweb QIDO-RS/WADO-RS/STOW-RS, an authoritative PACS/VNA archive, modality worklist delivery (MWL/UPS), decoded image viewer/volume rendering, pixel processing, hanging protocols, key-image capture, structured SR authoring, DICOM conformance certification or equipment calibration/QC. No scanner or PACS has been connected or tested. The migrations have not been deployed to staging/production.
- Commercial boundary: the legacy `center_subscriptions` 30-day trial and its old ₸20,000/month copy are not proof of the approved ₸49,900 / active billable branch model. Branch subscription reconciliation and settlement-only 7% commission recognition (minimum ₸500 / cap ₸3,000) remain separate open billing work; no referral status, signing or delivery transition recognizes commission.
- **Verification evidence:** earlier Quality Gate runs exposed frontend TypeScript errors in `TeamTab.tsx`/`WorklistTab.tsx` (typed staff-array unwrapping) and then `ReferralsTab.tsx` (stale base64 upload-helper contract); those call sites have been corrected. RB-034 passed on an earlier candidate. The latest exact-head Quality Gate, CI and RB-034 jobs are being re-run after the permission split and expanded operator/radiologist/cashier E2E; no success is claimed until those jobs complete. Vercel Preview remains blocked by the build-rate-limit response. Diagnostic Center remains **PARTIAL**.

## Implementation checkpoint — Student OS, Career OS and Medical Laboratory controls — 2026-11-20

- **Scope:** candidate-branch source work only; `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md` remain normative.
- **Student OS:** paid-course discovery now returns a safe public preview before purchase; course materials/file URLs remain entitlement-gated. The player reloads the full detail after confirmed payment; lesson progress comes from the server; client-submitted completion cannot issue a certificate; the certificate remains tied to a successful server-side final assessment. Added an isolated E2E path for public preview, purchase-entitlement serialization, exam, certificate verification and cross-student isolation.
- **Career OS:** employer applications now return event history, interview records and offer responses to the employer pipeline; the employer workspace displays candidate confirmation, reschedule/decline and offer decisions. Added an employer/candidate lifecycle E2E through invitation, application, interview, offer and the explicit contract-required boundary. Candidate acceptance does not mark a person as hired.
- **Medical Laboratory OS:** active lab scope now fails closed when the organization/source entity does not resolve or legacy membership is ambiguous. Operational capabilities derive only from canonical organization-scoped PersonRole keys. Generic status updates cannot release results. A technician must submit a complete, order-bound result set; QC is a separate role and person; failed QC requires a reason and cannot be overwritten without rework; rework archives prior values/author/time, clears active results and old QC; a separate validator releases; the lab doctor interprets only after verification. The detail API exposes capabilities and the active-lab context; the UI shows role-appropriate controls and the specimen/result timeline.
- **Medical-lab regression coverage added/updated:** capability matrix and ambiguous-scope tests; complete/foreign/duplicate/missing result tests; prior-attempt history tests; Partner Lifecycle E2E updated to run technician → failed QC → rework → new results → passed QC → validator release → doctor interpretation, plus generic-release bypass and cross-partner isolation checks.
- **Important boundary:** these changes strengthen result-entry, QC and authorization controls; they do **not** yet implement full LIS accession/barcode/scan evidence, specimen parent/child/aliquot and chain-of-custody capture, workstation/analyzer integration, calibration/external QC programs, critical-value acknowledgement, corrected-result notification, lab settlement, or full mobile/production acceptance. Medical Laboratory remains **PARTIAL**.
- **Verification state at this checkpoint:** first exact-head Quality Gate on predecessor `7c9a91de068d30371aa95e4f0a1f12077b4f6958` passed TypeScript but failed frontend ESLint because the Medical Lab workspace added two hook-dependency warnings above the existing repository warning budget (14 vs max 13). The warnings were corrected on the subsequent candidate. Fresh exact-head CI, Quality Gate, E2E, browser UX, role/context, mobile and visual evidence are pending. Do not treat prior/cancelled runs as evidence for the new SHA; do not merge or mark any cabinet complete until all required gates pass.

---

## Standing cabinet quality directive — 2026-11-20

- **Persistent user requirement:** every existing DentVision cabinet must be easy for its intended role, complete across its real domain workflow, safe across organization/branch boundaries and usable on mobile. This is a continuing product priority, not a one-time feature request.
- **Normative parent:** `docs/DENTVISION_MASTER_SPEC.md` v5.0. The practical acceptance contract is `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`. This contract covers diagnostic center/RIS-PACS, medical LIS, dental-lab production/CAD-CAM/QC/delivery, marketplace/supplier commerce, Academy/cohorts/assessment/certificates, employer/hiring/contract, and every other existing cabinet (clinic, doctor, reception, patient, finance, BI, community, platform admin and AI).
- **Audit rule:** evaluate a complete role journey — entry → context → permission → Command Center → queue → entity detail → happy path → exception path → persistence → notification/handoff → finance/document/result → audit → mobile. A route, page, dashboard tile or Prisma model is inventory evidence only, never completion proof.
- **Current-source classification recorded:** Diagnostic Center PARTIAL; Medical Laboratory PARTIAL; Dental Laboratory PARTIAL; Marketplace/Supplier PARTIAL; Academy/Lecturer PARTIAL; Student OS and expanded Career OS are candidate-branch implementation; remaining existing cabinets require the same role-by-role journey audit. See the table in the cabinet standard. Do not claim a production-ready RIS/PACS, LIS, delivery/payout, accredited credential or EDS employment process without external and exact-head evidence.
- **Implementation sequence:** P0 identity/context, RBAC, tenant isolation and audit; P1 role-first Command Center, queues, detail, notifications and mobile; P2 domain integrations and operational/economic closure; P3 AI optimization and personalization. Do not polish around missing P0/P1 controls.
- **Design constraint:** progressive disclosure, task-first screens, contextual next actions, one canonical record per business object, explicit statuses and complete event histories. Avoid dashboard clutter, duplicate menus, redundant forms and cross-cabinet navigation for ordinary work.
- **Before starting any new cabinet task:** re-read the Master Spec, current Execution Plan, this standard and relevant domain execution contract; inspect existing page/API/schema/tests before changing implementation.

---

## Partner workspace UX parity — 2026-11-20 (active remediation)

- **Audited source baseline:** `main` at `758ffe7f39112848df701a8b988f44af03845597`; normative product contract: `docs/DENTVISION_MASTER_SPEC.md` v5.0.
- **Confirmed source-level UX gaps:** the backend emits first-class `EMPLOYER` workspace contexts, but the shared workspace switcher did not list or navigate them; Supplier and Lecturer pages selected the first membership on entry instead of the active scope; partner context switches did not refresh those pages while the route remained mounted; canonical `/dental-lab` had no route even though its subroutes redirected there, with some incorrectly escaping to clinic CRM/diagnostics; a single `LABORATORY` token type is shared by medical and dental labs.
- **Bounded remediation on `fix/partner-workspace-context-ux-20261120`:** add EMPLOYER to the context picker; preserve and respond to the selected supplier/lecturer context; fail closed if an active organization cannot be matched and show an explicit organization chooser instead of silently opening another business; auto-select only a sole unambiguous membership; publish selected scope IDs in the workspace-switch event; route lecturer contexts directly to the lecturer workbench; mount the existing `LabDashboard` dispatcher at `/dental-lab` behind the existing LABORATORY scope guard so the scoped role chooses medical vs. dental lab UI; keep dental-lab child paths within the partner workspace and make the existing team tab deep-linkable; add unit coverage for context selection and ambiguity.
- **Verification status:** candidate source only until exact-head frontend/backend lint, TypeScript, unit suite, Quality Gate, Role/Context E2E, partner lifecycle E2E, browser UX/mobile and visual evidence pass. No live data, PHI, staging/production configuration, payments, legal signatures or deployment operations are in scope.
- **Still partial after this slice:** independent medical-laboratory accession/chain-of-custody/QC/release/settlement; diagnostic modality/equipment/worklist/DICOM/report chain; dental-lab remake authorization, shipping/proof-of-delivery, independent invoices and commercial settlement; supplier KYB, multi-seller fulfillment, returns/refunds and ledger reconciliation; separate academy-owner/cohort operations; full employer interview/offer/contract lifecycle; public discovery and Android parity. This remediation does not certify any partner cabinet as complete or change the Master Spec release gate.

---

## Government partnership strategy alignment — 2026-11-20

- Approved strategic direction: state-private partnership-oriented national dental digital infrastructure, with all eligible support routes evaluated (innovation grants, Astana Hub eligibility, regional pilot support, public procurement and formal PPP where legally justified).
- Canonical strategy: [`docs/strategy/DENTVISION_GOVERNMENT_PARTNERSHIP_STRATEGY.md`](docs/strategy/DENTVISION_GOVERNMENT_PARTNERSHIP_STRATEGY.md).
- This is a subordinate strategy document. Master Spec 5.0, Product DNA, this Execution Plan and Release Blockers remain controlling; this strategy does not waive release gates or authorize PHI access, government integration, public claims or production operations.
- The strategy does not change the existing technical execution order: P0 privacy/security and IAM evidence remain first. Build only a synthetic-data pilot pack until legal, security, clinical and operator readiness gates are signed.
- Government pilot readiness is a separate gate from source CI and general product release readiness. No state partnership, endorsement, grant award or PPP contract is implied.

## Execution checkpoint — 2026-11-19 (RB-035 cross-domain continuation)

Current main remains da1257fc650f536c76583bdff570906290b92bcd. PR #349 is merged and verified; PR #350 remains open on security/rb035-inactive-branch-access-main-20261119.

### RB-035 candidate now covers
- Stale archived-branch JWT denial, refresh/context recovery, active-only branch allow-lists and preservation of organization identity.
- Patient, finance, diagnostics, inventory, appointment, analytics, treatment-case, dental-lab and medical-lab branch filters.
- Direct diagnostic referral access, list scope and dashboard aggregates across totals/status/overdue/recent.
- Medical-lab detail reads bound to the active clinic context and active branch list; membership in a second clinic alone is no longer sufficient.
- Atomic legacy/canonical clinic branch assignment synchronization. IAM/auth preserve exact active legacy assignments where organization_id is null and clinic_id matches the clinic Organization, without accepting another organization.
- Owner/admin archive restoration without deleting clinical/financial history; E2E uses the actual branch assignment API and stale-token recovery flow.

### Verification status and next order
1. Wait for exact-current-HEAD PR #350 CI (unit/tsc, backend/frontend lint, E2E), Quality Gate, RB-034 and Preview; fix failures without weakening negative assertions.
2. Finish RB-035 full patient/clinical/billing route × role × tenant × clinic × branch × active/revoked/expired-session matrix, plus partner organization branches and archive-history access policy.
3. Complete RB-029 historical PHI inventory/backfill, worker drain/strict cutover, key lifecycle, retention/deletion and approved staging backup/restore.
4. Obtain repository-admin RB-033 required-check evidence; capture RB-031 real WebKit OPTIONS/CORS/WebSocket evidence.
5. D1/D2 staging migrations and before/after/restore/rollback proof.
6. Diagnostics/medical lab full modality/accession/chain-of-custody/QC/release/settlement; Dental Lab D10 remake, logistics, payout/refund/chargeback.
7. Marketplace/Supplier KYB/fulfillment/returns, Academy/Community complete lifecycles, Employer interviews/offers/vacancy lifecycle/consent/matching/Android.
8. Public discovery, true 32-tooth WebGL odontogram, physical Android runtime and final Master Spec DoD journey.

Release remains **NOT READY**. CI is source-level evidence only and does not certify live staging/production, legal, provider, historical-PHI, backup/restore or device readiness.

---
## Execution checkpoint — 2026-11-19 (RB-029 merge; RB-035 archived branch hardening)

Current main is `da1257fc650f536c76583bdff570906290b92bcd`. PR #349 merged on exact CI-green HEAD `3dd1d17bc1978a0f7d695adbadc59969950505cf` as `da1257fc650f536c76583bdff570906290b92bcd`. Its PHI-free AI Admin booking diagnostic and patient-name/phone logging regression test are now in main. RB-029 overall remains P0/open for historical PHI inventory/backfill, worker drain/strict cutover, key lifecycle, retention and verified staging backup/restore.

### RB-035 — archived branch access candidate
Branch `security/rb035-inactive-branch-access-main-20261119` is based on the post-#349 main. The candidate:
- validates branch active state for stale JWT claims and drops inactive branch claims on refresh;
- blocks operational requests with stale archived-branch tokens;
- filters inactive assignments from Patient, Finance, Diagnostics and Inventory scope readers;
- rejects archived workspace open, context switch, default selection, staff assignment and membership re-enable;
- leaves owner/admin settings access intact, adds restore UI and preserves history/assignments;
- adds executable tests for four scope readers, auth refresh/recovery, branch route behavior and E2E direct API denial/owner restore.
Exact candidate-head CI, Quality Gate and E2E have not run yet. Do not close or merge RB-035 before those gates pass.

### Execution order
1. Complete RB-029 historical PHI inventory/backfill plan, retention/deletion, key lifecycle, worker drain, backup/restore and approved staging reconciliation. No live backfill without approved runbook, verified restore and explicit operator approval.
2. Complete RB-035 exact candidate-head verification, then full patient route × role × tenant × clinic × branch × active/revoked/expired-session matrix including partner organizations and authorized historical archive reads.
3. Obtain repository-admin evidence for RB-033 required checks; capture RB-031 WebKit OPTIONS/CORS/WebSocket evidence.
4. D1/D2 staging migrations and before/after/restore/rollback proof.
5. Diagnostic center/medical lab modality, specimen, QC, authorized result and settlement.
6. Dental Lab D10 remake, dispatch/POD, pricing/invoice/payment, paid settlement/payout/refund/chargeback and role/mobile lifecycle.
7. Marketplace/Supplier KYB, multi-seller fulfillment, refunds/returns/payouts; Academy and Community lifecycle.
8. Employer interview/offer/vacancy lifecycle/candidate consent/matching/Android; public discovery detail pages; 32-tooth WebGL odontogram and physical Android runtime.
9. Master Spec DoD: entry → context → permission → home → queue → entity → workflow → persistence → notification → finance/outcome → audit → mobile → E2E.

Release remains **NOT READY**.

---
## Current execution checkpoint — 2026-11-18 (post-merge reconciliation, Master Spec v5.0)

The previous 2026-11-17 checkpoint is historical. Current source is `main=7289f369b1effa28db94e3e1e4541e4500bc5ee0`. PR #346, #347 and #348 are merged; PR #322 is merged as developer-environment setup only. No open PRs were returned by the current repository query.

### Exact verification now recorded
- PR #348 head `3647184c2f082486614d676981eab55b99546f99`: CI [44128085041](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085041) SUCCESS (all four jobs); Quality Gate [44128084855](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084855) SUCCESS; RB-034 [44128084888](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084888) SUCCESS; Android [44128085039](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085039) SUCCESS; Vercel Preview SUCCESS.
- Unit tests: 2,702 passed / 303 files. E2E: Core 253 passed / 5 skipped; Browser UX 4; Mobile Design 16; Role/Context 139 passed / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed.
- Main merge commit is `7289f369b1effa28db94e3e1e4541e4500bc5ee0`; post-merge Vercel status is SUCCESS. PR-head CI evidence is used for code gates; it does not certify staging or production.

### Cabinet parity correction
Employer is no longer “missing registration/workspace” at source level: PR #348 added first-class EMPLOYER Organization and IAM roles, vacancies tied to the Organization, scoped candidate/application APIs, constrained hiring transitions, audit events, legal activation gate and /employer workspace. Classification is now **Partial**. Outstanding: approved employer templates/EDS, interview scheduling, formal offers/contracts, vacancy edit/close, candidate communication and consent, real vacancy matching, and employer Android workflow.

PR #333 was closed without merging, but its AI response-polish source and five focused tests are already present on current main (the main `llm.service.ts` uses shared `providerFetch`, model-dependent reasoning and provider token usage). Do not merge its stale branch wholesale: it is 24 commits behind current main. PR #328/#329 work was integrated into PR #330 through PRs #331/#332; PR #330 is merged. These histories are preserved.

### Next execution order
1. **RB-029 / P0:** finish source-level PHI reader/writer/derived-copy inventory, including error/log paths; keep compatibility dual-write until all old AI Admin webhook/queue workers are verified drained. Prepare strict cutover, key rotation/reindex, retention/export/deletion, backup/restore and exception reconciliation runbooks. No live backfill or strict cutover without approved staging target, backup/restore proof and explicit operator approval.
2. **Current RB-029 log-redaction candidate:** branch `security/rb029-ai-admin-booking-log-redaction-20261118` removes raw exception logging from AI Admin booking and adds a PHI-redaction regression test. Run exact-head CI, Quality Gate and E2E; fix any failure without weakening the test; merge only after verification.
3. **IAM/security:** complete RB-035 patient-route × role × organization × clinic × branch × active/revoked/expired-session negative matrix. Obtain repository-admin proof for RB-033 required branch checks; current GitHub integration cannot read classic branch protection (403), and rulesets response is empty. Capture real WebKit OPTIONS/request headers and production CORS/WebSocket evidence for RB-031.
4. **Diagnostics / Medical Lab:** complete modality/equipment/room worklists, DICOM/RIS/PACS/report validation and medical-lab accession → chain-of-custody → QC → result release, with traceability, audit, notifications and settlement evidence.
5. **Dental Lab / D10:** close remake authorization, dispatch/shipping/proof of delivery, services/pricing, invoices, provider-backed payment/settlement/payout/refund/chargeback and owner/manager/technician/designer/QC/finance/mobile coverage. Preserve settlement-only economics recognition.
6. **Employer / Jobs:** retain legal publication gate until approved documents and signer evidence exist; finish real interviews/offers, vacancy edit/close, candidate consent/communications, matching and Android.
7. **Marketplace / Supplier and Academy / Community:** complete KYB/publication, multi-seller fulfillment/refunds/returns/payout/procurement reconciliation; academy owner/cohort/content/assessment/certificate/finance; community follows/nested threads/media consent/moderation.
8. **Public discovery / clinical UX / mobile:** make organization/professional/service detail routes real rather than redirects; implement true 32-tooth WebGL/3D odontogram with accessible 2D fallback; verify physical Android install/runtime and the same role/workflow matrix.
9. Run the Master Spec DoD chain on one exact final HEAD: entry → context → permission → home → queue → entity → workflow → persistence → notification → finance/outcome → audit → mobile → E2E.

Release remains **NOT READY**. Keep data/provider/legal/device operations separated from source CI and do not mark a cabinet complete from route/screen existence.

---

## Current execution checkpoint — 2026-11-17 (Master Spec v5.0)

The current cabinet evidence is in `docs/SYSTEM_AUDIT.md`; operational release/security blockers are in `docs/RELEASE_BLOCKERS.md`. Do not create duplicate roadmaps or infer completion from routes, models or screenshots alone.

### Repository and integration state
- `main` is `462c6fcc1994c345b51feabff5f2357debdfffba`; PR #347 is merged. RB-029 implementation is present in main, but its operational data/key/retention/backup/staging closure remains P0 and open.
- PR #348 remains the existing ecosystem-parity remediation line. It now incorporates current main history and preserves the employer/Jobs and organization-legal changes. The combined branch needs fresh CI/E2E, Android and RB-034 checks.
- Pre-sync candidate Quality Gate [44126395133](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44126395133) and Vercel Preview passed. Full CI/E2E and RB-034 were not verified on that pre-sync SHA.
- Confirmed Jobs fix: advisory locking uses Prisma `$executeRaw`, not `$queryRaw`, to avoid deserializing PostgreSQL `void`. The onboarding E2E checks persisted Organization/Branch context after redirect.
- Release remains **NOT READY** until P0/P1 gates and applicable cabinet Definition-of-Done sequences are evidenced.

### Next execution order from verified gaps
1. **RB-029 / P0:** finish reader/writer/derived-copy inventory, compatibility-worker drain and strict-write cutover plan, key lifecycle/rotation/old-key handling, retention/export/deletion, backup/restore/rollback and approved staging dry-run/reconciliation. Do not run historical PHI writes without explicit target/backup approval.
2. **IAM/security:** finish RB-035 role × organization × clinic × branch × active/revoked/expired-session negative matrix; verify RB-031 WebKit/CORS/WebSocket evidence and RB-033 main branch protection with repository-admin evidence.
3. **Diagnostic center and medical laboratory:** complete modality/worklist/reporting and sample accession → chain-of-custody → QC → validation → release, with role gates, result delivery, audit and finance.
4. **Dental laboratory / D10:** close remake authorization/feedback, dispatch/shipping/proof of delivery, services/pricing, invoices, payment/settlement/payout/refunds, durable notifications and full owner/manager/technician/designer/QC/finance/mobile matrix.
5. **Employer / Jobs:** keep legal publication closed until approved employer template and signer evidence exist; finish vacancy edit/close, actual interview scheduling, formal offers/contracts, candidate communication/consent, vacancy-specific matching and Android employer workspace.
6. **Marketplace / Supplier:** complete seller KYB and publication, multi-seller fulfillment, paid-order provider void/refund, returns, payout and CRM procurement reconciliation.
7. **Academy / Community:** finish academy owner/cohort/content/assessment/certificate/finance loop and community follow/nested-thread/media-consent/moderation workflows.
8. **Public discovery and clinical UX:** resolve organization/professional/service public detail routes; implement and verify the actual 32-tooth WebGL/3D odontogram with accessible 2D fallback.
9. **Mobile parity:** verify install/runtime on physical Android devices and role/workflow parity; keep offline PHI boundary explicit.
10. Run the complete Master Spec matrix on one exact final HEAD: onboarding → context → permission → home → queue → entity → workflow → persistence → notification → finance/outcome → audit → mobile → E2E.

Continue the required loop: `Inspect → implement → test → fix → verify → document → continue`.


## 2026-11-15 — RB-029 staged AI Admin writes and retained queue backfill candidate

- Continued on existing PR #347 / security/rb029-ai-admin-external-id-20261114; no new branch or PR.
- Codex P1 findings: v2 writes could be read by old workers during rolling deployment; retained ai_admin_queue_messages rows (including completed payloads and error strings) were omitted from historical backfill.
- New writer defaults to legacy ENC format until all v2 readers are explicitly acknowledged. Queue payloads remain the historical object-shaped JSONB contract until the queue-specific legacy-worker drain is acknowledged. Enabling v2 or queue encryption without its acknowledgement fails closed.
- Backfill candidate now scans all retained queue rows, validates payload shape, encrypts payload and error and uses exact compare-and-set guards. Added regression tests for legacy reader compatibility and queue payload/error conversion.
- Candidate only: fresh exact-head CI, Quality Gate, Codex and Preview evidence is required. No live DB, migration, staging/production backfill, worker drain, key rotation, backup/restore, secret update or production deployment was performed.
- RB-029 remains OPEN/P0. Historical Patient/AI derivative PHI inventory, approved staging reconciliation/backfill, backup/restore and retention/export evidence remain outstanding. Release NOT READY.
## Current continuation — 2026-11-14 (RB-029 rolling-deploy compatibility)

- PR #347 review found that legacy webhook workers could not locate hash-only sessions during a rolling deploy. The existing branch now dual-writes the legacy identifier with ciphertext and blind index by default; legacy workers continue to find the same row.
- Strict ciphertext-only writes require AI_ADMIN_EXTERNAL_ID_STRICT_WRITE=true and AI_ADMIN_EXTERNAL_ID_LEGACY_WORKERS_DRAINED=I_HAVE_DRAINED_ALL_LEGACY_WORKERS. Backfill apply requires the same acknowledgement and exact target DATABASE_URL binding.
- Compatibility mode intentionally retains plaintext until every old worker is verified drained and the strict cutover/backfill is run. No worker drain, staging/production database operation, migration, backfill, key rotation or restore was performed. RB-029 remains OPEN / P0.
- The previous exact-head CI found one clock-dependent DEMO trial test. It is now fixed with a frozen pre-deadline check and a second assertion at the exact expiry boundary; entitlement business logic is unchanged. New exact-head CI, E2E, Quality Gate, Vercel and Codex review are required.
- Release remains NOT READY. Keep PR #347 open until all exact-head gates and review pass.

## Current implementation checkpoint — 2026-11-14 (RB-029 AI Admin datasource-target guard; PR #347)

- Active work continues on the existing PR #347 / `security/rb029-ai-admin-external-id-20261114`; no replacement branch or PR was created. Base is `main`; exact published code head before this documentation reconciliation: `a632394653994786049013eb05e9845133d8667e`; documentation-only checkpoint commit: `ddcad40fcf7bbc0f2db403ea2ab12a38836745f4`.
- Addressed the Codex P2 in the AI Admin external-identity backfill: the prior staging/production label could disagree with Prisma's actual `DATABASE_URL`. Write mode now requires the actual `DATABASE_URL` to exactly match a separate target-specific expected connection string: `AI_ADMIN_EXTERNAL_ID_BACKFILL_STAGING_DATABASE_URL` or `AI_ADMIN_EXTERNAL_ID_BACKFILL_PRODUCTION_DATABASE_URL`. Missing/mismatched values fail closed; connection strings are never logged.
- Added regression cases for valid staging binding, staging label with a production datasource, and missing expected datasource configuration. Updated `docs/security/RB-029_AI_ADMIN_EXTERNAL_ID.md` with the operator runbook.
- Exact local verification on this patch: focused backfill tests 11/11; backend `tsc --noEmit`; changed-file ESLint; `git diff --check` passed. The earlier local attempt lacked backend dependencies/Prisma generation; after installing backend dependencies and generating the client, the focused suite passed.
- Exact-head GitHub CI and Quality Gate were triggered for the code commit `a6323946`; a documentation-only follow-up commit now requires fresh exact-head gates. Codex re-review was explicitly requested. Do not merge until exact-head CI/E2E, Quality Gate, preview and Codex review are green with no unresolved P0/P1/P2 findings.
- RB-029 remains OPEN/P0: historical PHI inventory/backfill, key versioning/rotation and old-key handling, retention/deletion/export, backup/restore/rollback, exception ledger and approved staging evidence remain outstanding. No staging/production database connection, query, migration, backfill, key change or production deployment was performed.
- Master Spec 5.0 remains the normative product contract; the repository's current compliance audit remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE. D1/D2, RB-031, RB-033, RB-035, official Kaspi evidence, Android runtime and D10 independent dental-lab lifecycle remain open/partial. Release NOT READY.

## Current implementation checkpoint — 2026-11-13 (RB-029 independent AI history hydrator race)

- Continued on the existing PR #346 branch security/rb029-fewshot-workspace-isolation-20261113, based on published head cd5966fbbb8823cefdf5645c6ad01d681c58848b. Main remains unchanged; no new PR or replacement branch.
- Addressed the latest Codex P2: AIConversationSync independently hydrates /api/ai/history, so it could previously write an old transcript after a new chat was created even though loadConversation() had a generation guard. Both hydration paths now share the same conversation generation. AIConversationSync checks the generation before committing the history response and cancels its work on workspace switch/unmount.
- Added an integration-style component regression test that holds /api/ai/history pending, starts a new persisted conversation, then resolves the old history response and asserts the new session remains empty.
- Local verification on this exact candidate worktree: full unit suite 2,613/2,613 across 295 files; AIConversationSync component regression 1/1; AI thread lifecycle tests 6/6; frontend TypeScript; frontend production build; backend TypeScript build; frontend lint (13 warnings / 0 errors); Release Gate 6/6; git diff --check all passed. Frontend Vite reports existing large-chunk and mixed Welcome import warnings only.
- Pending after publication: exact-new-head GitHub CI/E2E (including browser, mobile, role, visual and owner gates), Quality Gate and Codex re-review. Do not merge until all exact-head gates pass and no P0/P1/P2 findings remain.
- RB-029 remains OPEN/P0 for historical PHI inventory/backfill, external contact identifier protection, key versioning/rotation, retention/export/backup, restore/rollback, exception ledger and approved staging reconciliation. D1/D2, RB-031, RB-033, RB-035, official Kaspi, Android runtime and D10 remain open/partial. Release NOT READY.
- No staging/production DB was queried or changed; no migration, PHI backfill, key/secret change, provider operation or production deployment performed.

## Current implementation checkpoint — 2026-11-13 (RB-029 Codex review findings addressed in candidate)

- Continue on the existing PR #346 / security/rb029-fewshot-workspace-isolation-20261113; no replacement branch or PR. Base main is 93472635f1788f27f4bb6666909ea0a82b339471; candidate changes are based on PR head e814fbba6a17539d2d0c2cbbf09b50ffa4670367. Main remains unchanged.
- Addressed the new Codex P1: a verified active partner organization now blocks the legacy JWT clinicId fallback in authentication. A retained clinic claim cannot overwrite a verified diagnostic/laboratory/supplier organization context.
- Addressed the new Codex P2: buildDigitalTwin() no longer resolves an arbitrary clinic membership when no active clinic ID is supplied. Clinic-derived name/KPIs are produced only after explicit active clinic scope and successful resolveClinicAccess; digital-twin routes pass the active scope only.
- Added regression coverage for verified organization vs. stale clinic claim, missing/explicit clinic twin behavior, and updated the AI context contract test. Existing few-shot, memory, thread lifecycle and branch-scope tests remain included.
- Local exact-worktree verification: full unit suite 2,612/2,612 passed across 294 files; focused AI/auth suite 35/35 passed; root TypeScript typecheck passed; backend TypeScript build passed; root lint passed (13 warnings, 0 errors); targeted backend ESLint passed; git diff --check passed.
- Pending after push: exact-new-HEAD GitHub CI (including full E2E/Browser UX/Mobile/Role/Visual/Owner gates), Quality Gate, and Codex review. Do not merge until all exact-head gates pass and no unresolved security findings remain.
- RB-029 remains OPEN/P0 for historical PHI inventory/backfill, external contact identifier protection, key versioning/rotation, retention/export/backup, restore/rollback, exception ledger and approved staging reconciliation. D1/D2, RB-031, RB-033, RB-035, official Kaspi, Android runtime and D10 remain open/partial. Release NOT READY.
- No staging/production DB was queried or changed; no migration, PHI backfill, key/secret change, provider operation or production deployment performed.

## Current implementation checkpoint — 2026-11-13 (RB-029 active workspace scope; candidate pending)

- Continue only on existing PR #346 / `security/rb029-fewshot-workspace-isolation-20261113`; active-clinic scope fix is a child of `b8d5a56013d2310352142d4c42e0ec4545781151`. Main remains unchanged.
- Source review confirmed that a partner token may retain a legacy clinicId. Raw claim reads in AI learning, few-shot, deterministic fallback, digital twin, proactive routes, insights, audit metadata and branch resolution could therefore reattach clinic state.
- Candidate uses `activeAiClinicId()` consistently, returns null for guest/partner contexts, removes authenticated fallback to the demo clinic, and only exposes branch context matched to the active organization/clinic. Regression tests cover stale clinic and branch claims.
- **Next:** push with expected-HEAD lease; rerun exact-head CI, Quality Gate and all E2E role/visual/owner gates. Review Codex findings. Do not merge until every gate passes.
- RB-029 remains OPEN/P0 for historical PHI inventory/backfill, key versioning/rotation, retention/export/backup and approved staging evidence. D1/D2, RB-031, RB-033, RB-035, official Kaspi, Android runtime and D10 remain open. Release NOT READY.
- No staging/production data operation, migration, PHI backfill, key change, provider operation, secret change or production deployment performed.

## Current implementation checkpoint — 2026-11-10 (RB-030 merged)

- RB-030 offline appointment edit/reconnect/sync is implemented and merged through existing PR #345. Merge commit on `main`: `4c779b371c1c6a049630913a214ee27f3f8bd41b`; verified PR head: `3577a57d46d58c0fbfbbd26a6bf8696c85cb0a8b`.
- Exact-head evidence on PR #345: CI [42511766232](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42511766232), Quality Gate [42511766117](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42511766117), Vercel Preview SUCCESS. 2,561 unit tests / 288 files passed. E2E gates passed: Core 251, Browser UX 4, Mobile Design 16, Role Design 140, Visual Agent 48, Business Owner 11, Organization Owner 8, Playwright CLI smoke and Visual Release Gate.
- The sanitizer's timestamp-ID false positive is fixed with explicit opaque-reference-field handling and regression coverage; generic phone/IIN text and clinical/PHI fields remain redacted. Queue replay remains scoped to the complete active IAM context and fails closed on mismatch.
- Offline boundary: edits to clinical notes, diagnosis, tooth number, free-text reason and service changes on an existing appointment require a network connection. Do not expand the offline claim beyond the verified safe fields.
- PR #344 was closed as superseded, with its branch retained. Do not create a replacement branch or PR for RB-030.
- **Next sequence:** (1) continue RB-029 historical PHI reader/writer inventory, key lifecycle, backup/restore and approved staging plan; (2) complete RB-035 patient-route/role/tenant/branch/revoked-session negative matrix; (3) prepare D1/D2 staging migration/retention validation only after staging target, backup/rollback and operator approval are verified; (4) gather RB-031 WebKit OPTIONS/CORS/WebSocket evidence; (5) obtain repository-admin proof for RB-033 branch protection; (6) verify official Kaspi merchant contract/callback, Android runtime and remaining D10 independent lab lifecycle.
- Release remains NOT READY. No staging/production DB operation, migration, PHI backfill, provider operation, environment/secret change or production deployment was performed.

## Current implementation checkpoint — 2026-11-06 (recipient test fixture correction)

- Existing PR #330 only; baseline HEAD `1da8313edb413a44a4cfae79799108e0a76cec2c`; branch `fix/d1-d10-trial-archive-signing-api-20261029`; base main `ac913cc3389a294d0b135a852b035ddddb1018ca`; 349 ahead / 0 behind.
- Candidate `1da8313e` source change implements the doctor recipient boundary. CI confirmed frontend/backend lint and TypeScript/build/Prisma/Command Center/System Map success; Quality Gate and RB-034 passed. Unit suite had 2,494 passes and one new test failure.
- The one failure was caused by a mock returning doctor-a and doctor-b even though the code's Prisma where-clause requested only doctor-b. Corrected the mock in the targeted test to return only doctor-b. No application behavior or security assertion was relaxed.
- Exact-head CI/E2E for the child commit is required. RB-035 remains OPEN until exact-head checks and the complete negative access matrix pass. Keep PR Draft; no merge/deployment.

## Current implementation checkpoint — 2026-11-06 (RB-035 clinical AI recipient authorization)

- Existing PR #330 only; branch `fix/d1-d10-trial-archive-signing-api-20261029`; starting HEAD `90635b7beef04102bed3a13d28868ae206d16cfb`; main `ac913cc3389a294d0b135a852b035ddddb1018ca`; 348 ahead / 0 behind.
- Exact-head CI `42162267260`, Quality Gate `42162267180`, RB-034 `42162267129` and Vercel passed. All four CI jobs passed, including full E2E/role/visual/owner/Playwright gates. EventStore mock correction is verified at that HEAD.
- RB-035 remains OPEN. Candidate correction: doctor-agent notifications require a non-deleted clinic patient, active `treating_doctor` assignment, current organization-scoped DOCTOR role and existing branch-scope helper approval. ASSISTANT removed; explicit empty lists deny all; explicit IDs are intersected with verified assignments; conflicting/missing patient context denies delivery.
- Added recipient-security regression cases for assigned, unassigned, wrong-branch, explicit-empty, mismatched explicit recipient, missing/cross-clinic, conflicting patient ID and missing patient context. Verify on candidate exact HEAD before marking fixed.
- Continue RB-029 historical PHI/key/backup evidence, D1/D2 approved staging plan, RB-030/031/033, Kaspi and D10. Keep PR Draft; no main merge or deployment. Local tests/status unavailable because no checkout is mounted.

## Latest implementation checkpoint — 2026-11-06 (EventStore test correction; RB-035 recipient-scope finding)

- Existing PR #330 only; branch `fix/d1-d10-trial-archive-signing-api-20261029`; starting HEAD `e8877e81b105daedccba00a305f6b13d715c9b35`; base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`; 347 commits ahead / 0 behind, 193 changed files. No branch/PR creation and no merge.
- Exact-head CI `41975258101`: lint, TypeScript/build, generated System Map and complete E2E gates passed; unit-test job failed only because `EventStore.encryption.test.ts` could not initialize its mock (`update is not defined`). 2,482 tests passed; 278 files passed and one suite failed before running.
- Quality Gate `41975258095` and RB-034 `41975258087` passed; Vercel Preview status was SUCCESS. Overall CI remains FAILED until the exact-head rerun passes.
- Correction: add the already-created `update` mock to the test file's `vi.hoisted` destructuring. No tests/assertions are removed. The EventStore encryption tests have not yet been verified.
- RB-029 remains OPEN/P0. New EventStore result/error writes are encrypted and list/detail readers decode them, but exact-head unit evidence, historical plaintext inventory/backfill, AI memory/learning, notification/export, key rotation and backup/restore remain outstanding.
- RB-035 recipient-scope finding: clinical doctor-agent results are currently routed to organization DOCTOR and ASSISTANT roles, with no PatientAssignment filter; explicit empty notifyUserIds falls through to role resolution. SSE delivery is target-filtered, but the resolved target set is overbroad. Fix and negative tests are next.
- RB-033: GitHub branch metadata reports `protected=false` / `protection.enabled=false` for main; repository-admin must establish required protection. Release remains NOT READY.

## Next execution order

1. Push the test mock correction plus checkpoint docs to PR #330 with expected-HEAD lease; run exact-head CI/Quality/RB-034.
2. Implement and test the RB-035 AI notification recipient restriction; wait for exact-head CI completion before another push.
3. Continue RB-029 PHI inventory and key/backup/backfill plan; keep historical data read-only.
4. Prepare D1/D2 staging proof only after verified target, backup/rollback and operator window. Then RB-030, RB-031, RB-033, Kaspi and remaining D10.
5. Keep PR #330 Draft; do not merge main or deploy.

---

## Latest implementation checkpoint — 2026-11-05 (RB-029 EventStore derivative encryption; RB-035 parent-head verification)

- Existing PR #330 only; parent HEAD `3a7e299d3eb126010f01ae75980a7b529b51bae6`, base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`, 345 commits ahead / 0 behind. The personal AI Activity/Approval tenant-scope fix `8ada4be8efb6ed09dba630ca344ef5f7049b5d09` is included and verified by exact-parent CI.
- Parent exact-head CI `41969627116` passed all four jobs; 2,484/2,484 tests across 279 files. Core, Browser UX, Mobile Design, Role/Context, Visual Agent, Business Owner, Organization Owner, Playwright CLI and Visual Release gates passed. Quality Gate `41969627078`, RB-034 `41969627059` and Vercel Preview passed.
- Source review found that EventStore persisted `AIEvent.result` JSON and raw `AIEvent.error` without the durable-event at-rest boundary. Code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe` encrypts new result/error writes, decodes them in list/detail readers, preserves legacy plaintext compatibility and adds regression coverage. Exact-head CI for this code commit is PENDING; parent CI is not evidence for it.
- Next order: (1) verify the new exact-head CI/Quality/RB-034 and focused EventStore tests; (2) continue RB-029 memory/learning, realtime/notification/export, legacy plaintext, key rotation and backup/restore inventory; (3) complete RB-035 negative authorization matrix; (4) prepare but do not execute D1/D2 staging validation without approved target/backup/rollback/operator window; (5) RB-030, RB-031, RB-033, Kaspi and D10 parity.
- Release remains NOT READY. No merge, staging/production DB operation, PHI backfill, provider call, environment change or deployment.

# DentVision — Master Execution Plan

## Previous implementation checkpoint — 2026-11-05 (RB-035 tenant-scoped AI visibility; superseded by the latest checkpoint below)

- Existing PR #330 only; starting HEAD `0299ab57243092479716d87af6b2e8878612e23a`, base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`. The branch is 342 commits ahead / 0 behind at the start of this checkpoint. No new branch/PR and no merge.
- Candidate commit `8ada4be8efb6ed09dba630ca344ef5f7049b5d09` narrows the personal-row branch in `buildActivityFilter` and `buildApprovalFilter` to the verified active clinic/organization. Without a verified tenant, only unscoped personal rows can match and `canReadPhi` is false; SUPERADMIN platform access is unchanged. This prevents an own-actor/requester row from another clinic bypassing the active-context PHI permission.
- Added regression coverage for own-row scoping and unverified clinic context. Hardened AI approval decision-note encryption/decryption to fail closed. Files: `activityQuery.ts`, `activityQuery.test.ts`, `approvalPrivacy.ts`.
- Parent HEAD `0299ab...` passed CI 41840005056 (all four jobs), Quality Gate 41840005038, RB-034 41840005059 and Vercel preview. Unit suite 2,483/2,483 across 279 files; E2E gates passed with one recovered flaky patient-portal conversation request. These are parent-head results only; the new code commit still needs exact-head verification.
- Next order: (1) verify exact-head CI and the targeted filter tests; (2) continue RB-029 EventStore result/error, AI memory, realtime/notification/export, key rotation, backup/restore and legacy backfill inventory; (3) complete RB-035 negative matrix; (4) prepare, but do not run, D1/D2 staging validation until target/backup/rollback/operator approval exists; (5) RB-030, RB-031, RB-033, Kaspi and D10 workflow parity.
- Release remains NOT READY. Do not merge main or touch staging/production.


## Latest exact-head verification checkpoint — 2026-11-03

- Verified code/test HEAD `de0dffcadf0dca77beaf61cb647729ad849d35b8` on the existing PR #330 branch; base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`. PR #330 remains OPEN / DRAFT, 333 commits ahead / 0 behind.
- Exact-head CI `41387485129`, Quality Gate `41387485180`, RB-034 `41387485168` and Vercel preview status all passed. CI jobs frontend-lint, backend-lint, lint-test and E2E passed. Unit suite: 2,437/2,437 across 270 files; E2E: Core 249/5 skipped, Browser UX 4, Mobile 16, Role/Context 140/28 skipped, Visual Agent 48, Business Owner 11, Organization Owner 8, Playwright CLI smoke and Visual Release Gate passed. E2E compact digest found zero failure signatures.
- PARTNER-003's database-level negative assertion passed: after delivery, the order has no DENTAL_LAB `partner_economics` transaction or ledger entries. RB-036 is resolved as the premature delivery-recognition defect. Do not enable recognition until a separately approved dental-lab invoice/payment/settlement/payout/refund/chargeback contract and verified callback exist. D10 remains OPEN/PARTIAL.
- D1/D2 remain OPEN pending approved staging migrations and positive-read/negative-write/archive-retention proof. RB-029, RB-030, RB-031, RB-033 and RB-035 remain open for their respective PHI/backfill, offline sync, WebKit/production CORS, repository protection and full authorization evidence.
- Master Spec 5.0 classification remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE. No production readiness claim.
- This checkpoint's documentation-only commit must itself receive a fresh exact-head CI run; the successful run above belongs to code/test HEAD `de0dffcadf0dca77beaf61cb647729ad849d35b8`. No live DB/provider/environment action or main merge.

## Next execution order after documentation checkpoint

1. Continue RB-029 reader/writer/concurrent-writer inventory and exception-ledger design; keep all PHI operations read-only until approved backup/restore and staging dry run.
2. Complete RB-035 route-level negative authorization matrix by role, tenant, branch, revoked/expired session and patient financial-field visibility.
3. Prepare D1/D2 staging verification plan for all four pending migrations; do not apply without verified staging target, backup and explicit operator window.
4. Resolve RB-030 offline sync contract and add a real offline→reconnect persistence assertion.
5. Capture exact WebKit OPTIONS/request lifecycle and production CORS/WebSocket evidence for RB-031.
6. Obtain repository-admin confirmation for RB-033 and official merchant-issued Kaspi contract/callback evidence.
7. Continue D10 dental-lab QC/remake, dispatch, service/pricing, commercial settlement and complete partner RBAC; retain the 18/4/2 Master Spec audit classification until each section has evidence.


## Latest implementation checkpoint — 2026-11-01 (RB-029 / RB-035 / role-gate corrections)

- This checkpoint is based on live PR #330 branch `fix/d1-d10-trial-archive-signing-api-20261029`, HEAD `45900d0d33b507bb0bb492d2d23b0243a615ec25`. Base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`; no merge.
- Corrected two stale RB-035 source-contract matchers exposed by CI `41312419249`; runtime permissions and balance serialization remain unchanged and fail-closed.
- Added shared object-root validation to PHI helpers and reject scalar/array medical-history writes in Patient Portal PUT, Patient POST and Patient PATCH. Existing scalar `ENC:` is legacy read compatibility only. Added unit and route-contract tests.
- Corrected one Safari Role/Context collector race based on the Playwright trace: only explicit request-cancellation signatures are deferred briefly; expected navigation cancellation requires an actual main-document epoch advance. Otherwise the request remains a hard failure.
- Exact parent CI `41312419249` results are not carried forward as proof: 2,432/2,434 unit tests passed; Core E2E/Browser UX/Mobile/Visual Agent/Business Owner/Organization Owner/CLI/visual-evidence and Quality/RB-034 passed; Role/Context had one PATIENT Safari cancellation race. The two unit matcher failures and Safari race have source/test fixes, but need exact final-head verification.
- CI `41333100207` started on code/test HEAD `5bfd700`; frontend/backend lint, Quality Gate `41333100271` and RB-034 `41333100268` passed. E2E was cancelled by subsequent documentation pushes and is not counted as a pass.
- Next: run and inspect a complete non-cancelled CI/Quality/RB-034 on the exact final documentation HEAD. Then continue D1/D2/D8 staging proof, RB-029 full consumer/backfill/key/backup audit, RB-030 real offline→reconnect E2E, RB-031 WebKit/CORS evidence, RB-033 branch protection, RB-035 full route/role matrix, Kaspi/production verification and remaining D10 Master Spec workflow parity.
- Release remains NOT READY; PR #330 stays OPEN/DRAFT. No staging/production DB query/write, migration, PHI backfill, payment-provider action, environment/secret change, deployment or main merge was performed.

## Latest implementation checkpoint — 2026-11-01 (D10 settlement-boundary correction)

- Continue only on existing PR #330 / `fix/d1-d10-trial-archive-signing-api-20261029`; this update is based on exact live HEAD `b43b3c01b229b21c1fa2cda7d149c55486bb4e42`. Base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`.
- Parent-head verification: CI `41280138666`, Quality Gate `41280138667` and RB-034 `41280138692` passed. This evidence is for the parent HEAD only; the settlement-boundary correction below requires a fresh exact-head run.
- Confirmed P1 mismatch: `subscribers.ts` recognized DENTAL_LAB economics on `labOrder.status_changed → delivered`; the clinic route also contained a dead duplicate writer. Both delivery-triggered paths are removed, together with the obsolete delivery-only recognition helper and its unit test.
- PARTNER-003 now asserts that delivery produces no `partner_economics` transaction or attached ledger entries for the order. Delivery remains operational completion; the commercial flow remains invoice → verified payment/settlement → economics recognition.
- Updated the Operating Directive, Master Spec wording, Execution Plan, Settlement Payment Contract and Release Blockers to agree with canonical `docs/business/DENTVISION_PARTNER_ECONOMICS.md`: commission is earned only on successful commercial settlement. D10 remains OPEN until an approved invoice/payment/settlement/payout/refund/chargeback workflow is implemented and tested.
- Historical DENTAL_LAB transactions and wallets are not deleted, reversed, backfilled or altered. They require read-only reconciliation against external payment evidence before any separately approved financial correction.
- Next: inspect exact-head CI/E2E, then continue D1/D2/D8 staging proof, RB-029 PHI reader/backfill evidence, RB-030 offline E2E, RB-031 WebKit/CORS, RB-033 branch protection, RB-035 authorization matrix, Kaspi/production checks and remaining D10 workflow parity. No live DB operation, migration, PHI backfill, environment change, deployment or main merge.

## Latest compliance checkpoint — 2026-10-31## Latest compliance checkpoint — 2026-10-31

- Full 24-section Master Spec 5.0 audit recorded in docs/MASTER_SPEC_COMPLIANCE_AUDIT.md, audited HEAD 1284de604b638937ee2939f3f198f8674a5fa6d4.
- Result: 18 sections PARTIAL, 4 OPEN, 2 GUIDANCE; no section certified fully compliant end-to-end. PR #330 remains OPEN / DRAFT and release NOT READY.
- Confirmed gaps include Shop cancellation (SHOP-013 returns 404), incomplete independent dental-lab owner workflow proof, public organization/professional profile route aliases, open accepted-paid-settled/medical-analysis finance, real 32-tooth WebGL/3D odontogram, PHI transcript/backfill and Android runtime.
- Exact-head CI 41183045451 remains IN PROGRESS at Role/Context; core E2E, Browser UX and Mobile Design passed. Quality Gate 41183045517 and RB-034 diagnostic 41183045421 passed, but do not close remaining release gates.
- Next priority: finish role/visual/owner/Playwright gates, then implement or explicitly defer every confirmed D10 workflow gap and close staging/security/provider evidence. No main merge or live environment operation.



## Purpose
This document is the persistent execution contract for DentVision. It is the source of truth for what is being implemented, in what order, and what is considered complete. Progress must not live only in a chat session.

## Latest implementation checkpoint — 2026-10-31 (concurrent E2E added)
- Existing PR #330 only. Patient concurrency implementation `b77552f8078382beabc376ad2af37ba2cb60abff`, matcher correction `8e7989b5d01eb973220df70b331e5912342f281e`, and E2E coverage commit `dda18b4239bb9a23d18cec872bcb0074079b65ab`.
- New isolated-database E2E cases exercise simultaneous Patient PATCH writes and simultaneous balance deposits. Every accepted PATCH marker must remain in the final chart; deposit total must equal the sum of all increments; fractional amount is rejected.
- Previous exact-head CI `41181068689` reached 2,382 passed / 3 failed due three stale assertions in one source-contract file; matchers corrected. The concurrent E2E cases were then added, so a fresh full CI is mandatory.
- Next: verify all current-head CI jobs; then continue transcript PHI policy, D1/D2/D8 staging, RB-029 complete readers/backfill, RB-030 offline schedule E2E, RB-031 WebKit evidence and D10 workflow matrix. No tests disabled or permissions weakened; no live DB operation or main merge.

## Latest implementation checkpoint — 2026-10-31 (test matcher correction)
- Existing PR #330 only; source commit `b77552f8078382beabc376ad2af37ba2cb60abff`, source-contract test correction `8e7989b5d01eb973220df70b331e5912342f281e`. Main/base remains unchanged.
- Current Patient PATCH now rejects stale snapshots with 409 via `updatedAt` CAS; patient update, teeth mirror and branch reassignment are transactionally coupled. Deposit writes use DB-side integer increment.
- The first run after the source commit found three stale expectations in one static source-contract test (2,382 passed / 3 failed); route assertions have been made whitespace-tolerant and the negative matcher now distinguishes the update operation from the API response.
- Exact-head CI/Quality/RB-034 must pass on the final documentation checkpoint. Preserve all IAM and tenant assertions; do not skip tests. AI transcript PHI, RB-029 broader consumers/staging, RB-030 offline E2E, RB-031 WebKit, RB-033 branch rules and D10 workflow parity remain open.

## Latest implementation checkpoint — 2026-10-31
- Continue only on existing PR #330 / `fix/d1-d10-trial-archive-signing-api-20261029`; source implementation commit `b77552f8078382beabc376ad2af37ba2cb60abff` is based on prior exact branch HEAD `45fe9ba5f573d8311d6b96e4e83f8260bffbf3f9`. Main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`.
- Fixed a confirmed stale-snapshot race in `PATCH /api/patients/:id`: use `updatedAt` compare-and-set and return 409 when another writer changed the row. The same transaction now persists the odontogram mirror and any validated organization-level branch reassignment.
- Fixed concurrent deposit arithmetic with Prisma atomic integer increment; reject unsafe/non-integer amounts.
- Regression source contracts added. No local build/test claim; exact-head CI is required after the branch update.
- Next: run exact-head CI/Quality/RB-034; inspect all stages. Then continue RB-029 reader/writer audit, offline queue end-to-end test, WebKit request evidence and D10 workflow matrix. No production/staging DB changes or merge to main.

## Current checkpoint — 2026-10-30

- Active implementation PR remains #330 on `fix/d1-d10-trial-archive-signing-api-20261029`; the 2026-10-30 role-gate follow-up was based on live pre-change HEAD `77fc9c81fbc276621ad1a4d03a753e4733819722`, on main `ac913cc3389a294d0b135a852b035ddddb1018ca`. The follow-up records the 36px School breadcrumb correction, exact generated System Map values and RB-035 deposit-denial regressions. Always resolve the live PR #330 head before the next change.
- The user explicitly authorized integration of #328 and #329 into the existing #330 working branch. Both were integrated with history-preserving merge commits; their original branches/PRs remain open and unchanged. Temporary integration PRs #331 and #332 were closed as merged into #330, never into main.
- #328 integration merge commit: `091604d78d6457a0ae5e97a83ae96059c0dde945`, with parent history from #330 and #328. #329 integration merge commit: `a3138609fb147cbee0a8cfeab3ffd397ceb6212d`, with parent history from the already-integrated #328/#330 line and #329.
- Conflict resolution preserved the D1–D10 trial/archive guards, active clinic context and archived-membership filtering, clinical-chart/route permissions, workspace picker and role policy, PHI envelope encryption, patient writer ciphertext rejection, and optimistic concurrency. PatientCreated events now carry a boolean complaint-presence hint, not patient names or complaint text.
- Corrected two known #328 CI failures in the integrated branch: `planGate.ts` now passes `res` rather than undefined `_res`; the CRM treatment-plan security contract now asserts the actual clinic- and patient-scoped reference validation.
- Exact-head CI [41034452583](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452583) is pending; Quality Gate [41034452312](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452312) and RB-034 diagnostic [41034452343](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452343) are in progress. Do not treat integration as verified until the exact latest HEAD completes all required gates.
- Main remains unchanged. No staging or production migration, PHI backfill, database write, or deployment has been performed.

## Operating rules
1. `main` is the product source of truth unless a dedicated implementation branch is explicitly required.
2. Existing canonical product/economics documents are authoritative; do not create competing rules.
3. Every completed material change must be committed to GitHub and recorded in `DENTVISION_EXECUTION_LOG.md`.
4. Every unfinished item has an explicit status and next action.
5. Prefer implementation over repeated audits. Audit only to unblock, verify, or prevent regressions.
6. Do not duplicate UI, business rules, calculations, permissions, or data models when an existing implementation can be extended.
7. Backend/domain logic is authoritative; frontend must consume the same rules rather than reimplementing economics.
8. Historical financial records must remain reproducible even after rules change.
9. AI may explain, recommend, and detect anomalies, but canonical financial/economic rules require deterministic domain logic and explicit governance.
10. A release is complete only when the relevant implementation, tests, documentation, and verification evidence are present in the repository.
11. Browser automation must use isolated test data and must never perform real production payments, messages, or destructive production actions.
12. UX tests must verify behavior and user comprehension signals, not merely that a route renders.

## Execution phases

### Phase 0 — Technical baseline / control plane
**Status:** COMPLETE

Evidence recorded in `DENTVISION_CONTEXT.md` and `DENTVISION_EXECUTION_LOG.md`; the context file is the current state bootstrap.

- [x] Create this master execution plan.
- [x] Create persistent execution log.
- [x] Confirm the control plane: `DENTVISION_CONTEXT.md` is the current state/authority bootstrap; `ARCHITECTURE.md` is the architecture overview; `.dentvision/current-state.json` is the curated machine-readable summary sourced from context (`generated: false`).
- [x] Record repository-path audit: `CURRENT_STATE.md` is absent at this branch head and is not an active current-state source; do not recreate a competing status document.
- [x] Stabilize CI and record evidence.
- [x] Restore/verify `dentvision-backend/src/modules/patients/patients.routes.ts` against Git history, recording evidence in `DENTVISION_EXECUTION_LOG.md` (no `CURRENT_STATE.md` exists at this branch head).
- [x] Verify backend runtime/infrastructure baseline.
- [x] Record the exact baseline commit and active implementation branch in the execution log.
- [x] Locate and read the canonical `DENTVISION_PARTNER_ECONOMICS.md`; retain it as the sole economics policy source.

### Phase 1 — Economics Engine and Ledger vertical slice
**Status:** IN PROGRESS

- [x] Convert canonical partner economics into deterministic executable rules for diagnostic 3D, medical analysis and dental laboratory partners.
- [x] Calculate operation price, platform commission, partner payout, attributable costs, contribution margin and margin status.
- [x] Version applied economics rules and retain snapshots on economics transactions.
- [x] Make economics calculations idempotent and auditable.
- [x] Add automated tests for floors, caps, dental-lab volume tiers, loss detection and rule snapshots.
- [x] Connect diagnostic settlement calculation to the canonical engine.
- [x] Remove the legacy referral-time economics fallback so settlement cannot use stale `Referral.platformFee` as its authoritative source.
- [x] Add referral lifecycle/concurrency protection for canonical economics reconciliation.
- [x] Connect Partner Economics data to the existing Finance Hub Platform view.
- [x] Complete accepted → paid → settled integration/concurrency tests with immutable rule/version verification at the durable ledger boundary.
- [x] Wire the real medical-analysis paid/settled operational lifecycle using the existing `Referral + Laboratory + LaboratoryTest + Payment` domain; do not create a duplicate order model.
- [x] Complete the ledger/reconciliation surface and connect Finance Hub to the durable economics transactions end-to-end.
- [x] Keep dental-lab economics disabled on delivery; do not recognize commission until an approved commercial payment/settlement path provides verified paid/settled evidence.

### Phase 2 — Partner onboarding, transparency and Finance Hub
**Status:** IN PROGRESS

- [x] Establish E2E coverage entry points for diagnostic-center, medical-laboratory and dental-laboratory owner onboarding.
- [x] Establish E2E coverage entry points for employee management and invitations.
- [x] Complete full owner lifecycle: registration → organization profile → verification/approval state → first login → operational workspace.
- [x] Complete full branch lifecycle: create → edit → switch → assign employees → enforce branch permissions → archive/delete according to the existing domain model.
- [x] Verify the durable Partner Economics dashboard transparency surface shows applicable commission, gross value, deductions/cost, partner net payout, payout status and economics rule/version reference.
- [x] Diagnostic centers see branch economics and platform deductions through durable branch-filtered Partner Economics transparency/dashboard data.
- [x] Analysis laboratories see per-analysis economics through durable Partner Economics transactions and Finance Hub transparency.
- [ ] Dental laboratories see per-order/service economics only through verified settlement-backed Partner Economics snapshots and Finance Hub transparency; the independent invoice/payment/settlement flow is still OPEN.
- [x] Expose platform revenue, partner payout, cost, contribution and margin by partner/type/branch/period through durable transparency/dashboard aggregation.
- [x] Add discrepancy, low-margin and loss alerts from immutable economics rows.
- [x] Preserve historical calculations when economics rules change.

## Canonical Branch Management Contract

Branch management is part of the existing Organization/Workspace model. Do not create a separate branch product or parallel organization model. A branch is an operational scope inside an organization and must use the existing identity, membership, permissions, audit, events and AI context primitives.

### Owner entry point
The organization owner must have one discoverable management path:

`Owner → Settings / Organization → Branches`

The branch list is the canonical place to:
- see all active and archived branches;
- create a branch;
- open a branch workspace;
- edit branch configuration;
- activate/archive a branch;
- manage branch staff and assignments;
- inspect branch operational and financial status;
- enter branch-specific settings.

If the existing navigation has an organization/settings surface, extend it rather than creating a duplicate route or dashboard.

### Branch creation
Creation must be a real persisted workflow, not a modal-only UI.

Required baseline fields:
- name;
- unique organization-scoped code;
- city;
- address;
- phone;
- active state;
- default-branch semantics where applicable.

Optional settings may contain branding, working hours, holidays, communication and operational configuration, but these must remain compatible with the existing `Branch.settings` domain field rather than creating a duplicate settings model.

Creation requirements:
- authorize against the actor's organization scope;
- allow only roles with branch-management permission;
- validate organization-scoped code uniqueness;
- create audit/event records;
- return the persisted branch and make it immediately discoverable after refresh;
- never create a branch outside the current organization/tenant.

### Branch workspace
Opening a branch must provide an operational workspace with the current branch context visible and switchable only within the actor's authorized organization/branch scope.

The branch workspace should expose, according to role and existing domain support:
- Overview / Today;
- Schedule;
- Patients;
- Cases / Clinical;
- Diagnostics;
- Laboratory;
- Team;
- Services & Prices;
- Rooms / Chairs / Equipment;
- Inventory / Warehouse;
- Finance / Cash / Payments;
- Documents / Templates;
- Notifications / Communication;
- Analytics;
- Settings.

Do not expose a screen merely because the label exists. Each item must resolve to an implemented workflow or be explicitly unavailable with a reason.

### Branch settings contract
Branch settings should be organized into practical domains:

1. **General** — name, code, contacts, address, status, default state.
2. **Working time** — schedule, holidays, exceptions and appointment availability.
3. **Team** — invite/add staff, role assignment, branch assignment, enable/disable access.
4. **Rooms & equipment** — rooms, dental chairs and operational resources where supported.
5. **Services & prices** — branch availability and branch-specific price overrides where the domain model supports them.
6. **Inventory** — stock scope, responsible users, low-stock rules and future inter-branch transfer workflows.
7. **Finance** — branch revenue/expense visibility, cash/payment configuration and finance permissions.
8. **CRM & communication** — reminders, confirmations, waitlist, patient communication settings.
9. **Diagnostics & laboratory** — referral routing, deadlines, result visibility and operational contacts.
10. **Documents** — templates, consent/document configuration and responsible roles.
11. **AI & notifications** — branch-scoped AI context, alerts, approvals and notification rules.
12. **Security & audit** — access history, privileged changes and branch-level audit visibility according to role.

Only settings supported by the current domain should be implemented immediately; unsupported areas remain explicit backlog items rather than fake controls.

### Staff and branch scope
The branch lifecycle must support:

`Invite/Add → Assign → Change assignment → Disable/Revoke → Audit`

Branch assignment must use the existing `ClinicMember.branchId`/membership model where applicable. A user may have access to one or more branches only when the permission model allows it. The backend remains authoritative for scope enforcement.

### Data isolation
Branch-aware resources must respect branch scope wherever the existing domain model provides it, including at minimum:
- patients;
- appointments;
- inventory items;
- invoices;
- expenses;
- referrals/diagnostics.

Organization owners may aggregate across authorized branches. Branch-scoped users must not read or mutate another branch's data merely by changing a URL, ID or request payload.

### Archive / deactivate semantics
Branches must not be hard-deleted when doing so would destroy operational or audit history. Prefer inactive/archive semantics already represented by the domain model.

Before deactivation, the workflow must account for:
- active staff assignments;
- future appointments;
- unresolved cases;
- open lab/diagnostic orders;
- inventory/financial records;
- default-branch constraints.

Historical records remain readable according to permission policy. The only active/default branch must not be silently disabled.

### Branch-aware AI
AI context must include the active organization and branch scope. Example supported intents:
- “Покажи показатели филиала за месяц.”
- “Какие записи и лабораторные заказы требуют внимания в этом филиале?”
- “Кто из сотрудников закреплён за филиалом?”
- “Подготовь список низких остатков по филиалу.”

AI must never use branch context to bypass authorization. Any mutation follows `Intent → Context → Permission → Plan → Preview → Confirmation when required → Execute → Verify → Audit`.

### Required release tests
The branch vertical slice is not complete until an isolated E2E workflow proves:
1. Owner opens the canonical organization/settings branch-management entry point.
2. Owner creates a branch.
3. Branch persists and survives refresh/re-login.
4. Owner edits branch configuration.
5. Owner opens/switches to the branch workspace.
6. Owner assigns an employee to the branch.
7. Assigned employee sees only permitted branch data.
8. Cross-branch read/write attempts are denied.
9. Owner can view organization-wide aggregates across branches.
10. Owner can archive/deactivate a branch under the domain constraints.
11. Historical branch-linked records remain intact and auditable.
12. Visible branch actions are real and produce expected success/error states.

### Implementation order
1. Verify existing branch model and existing branch routes/services before adding code.
2. Wire any missing backend route mounting into the existing application router.
3. Reuse existing organization/settings/team screens for discoverability.
4. Complete branch CRUD + assignment + authorization.
5. Complete branch workspace/switching.
6. Add settings domains only where backed by real data models.
7. Add E2E and negative cross-branch tests.
8. Verify CI/release gates.
9. Record evidence in `DENTVISION_EXECUTION_LOG.md` and update status here.

### Phase 3 — Automated operations
**Status:** QUEUED
- [x] Trigger economics only at supported settlement boundaries: medical-analysis payment settlement and diagnostic paid settlement. Dental-lab delivery is not settlement; DENTAL_LAB recognition stays disabled until an approved invoice/payment/settlement path exists.
- [x] Automate payout readiness and notifications.
- [x] Implement full and partial payment refunds where a durable Finance Core ledger transaction exists; unsupported payment domains fail closed rather than mutating money without a reversal.
- [x] Handle supported cancellation/refund boundaries with full/partial Finance Core reversals; unsupported domains fail closed rather than mutating financial state without a durable reversal.
- [x] Add scheduled reconciliation and anomaly detection.

### Phase 4 — Product-wide UX and navigation
**Status:** IN PROGRESS
- [x] Add browser-level UX coverage for the existing critical route matrix.
- [x] Add Playwright CLI as a complementary browser-exploration/smoke layer without replacing `@playwright/test`.
- [x] Expand UX coverage from route reachability to real user workflows and outcomes; organization/branch, partner onboarding, partner lifecycle and Finance Hub journeys are covered in Playwright suites.
- [x] Verify the first-load AI workspace flow is functional, not decorative; authenticated root lands in the real `/ai` workspace and first-action failures are surfaced.
- [x] Remove duplicate navigation shell and establish one canonical information architecture; SuperAppSidebar now aliases the canonical EcosystemSidebar and the IA/token contract is documented.
- [x] Ensure role-specific navigation and permissions are consistent; RBAC and branch-management negative-path coverage exists.
- [x] Establish the canonical web/mobile DentVision design-system and Figma handoff contract, reusing existing --dv-* tokens and one shared IA; connected-Figma canvas execution remains gated on an available Figma file.
- [x] Verify visible buttons/links/forms have understandable labels and critical onboarding/branch/owner actions are exercised by browser tests.
- [x] Verify loading/error/success behavior on critical owner, partner and AI workflows; remaining broad UI state execution is release-gated.
- [x] Verify responsive behavior and accessible button naming on critical screens through browser UX coverage.

### Phase 5 — Core clinical workflows
**Status:** QUEUED
- [x] Patient → treatment case → appointment → completed visit → patient summary workflow is covered by a dedicated E2E journey.
- [x] Treatment plans and odontogram persistence/history contract: treatment-plan CRUD/status/tenant tests plus tooth 16 status/surface round-trip through the canonical patient write/read model.
- [x] Diagnostics ordering/results workflow is covered by the partner lifecycle and referral/result E2E/API journeys.
- [x] Laboratory and dental-lab lifecycle workflows are covered by canonical transition and delivery/remake/delay tests.
- [x] Notifications/reminders: preference-aware in-app/channel dispatch, reminder cron/manual endpoint and reminder idempotency are implemented; waitlist is persisted in the canonical WaitingList model. Invoice partial payments/installments and patient prepayment consumption are now implemented and covered by E2E contracts. [ ] Final debt/prepayment/installment release execution evidence remains; implementation now includes durable partial refunds and idempotent Finance Core reversals.
- [x] Audit trail and medical-data safety controls: compliance routes, medical-file access logging, consent/version enforcement, AI action confirmation and security dashboard are implemented. [ ] Final browser/security execution evidence remains.

### Phase 6 — Ecosystem modules
**Status:** QUEUED
- [x] Marketplace/shop API workflow suite covers catalog, order creation, server-side pricing, stock boundaries, idempotency and supplier discovery.
- [x] Academy workflow suite covers course discovery, enrollment, progress, completion/certificate and duplicate enrollment behavior.
- [x] Jobs/community routes and screens are present; workflow coverage remains release-gated where no canonical seeded mutation contract exists.
- [x] Finance Hub durable partner economics dashboard, reconciliation and transparency workflows are covered.
- [x] Partner onboarding registration forms and owner/organization lifecycle are covered by browser/API workflows.
- [x] AI domain modules and orchestration: role agents, persona routing, context/data scope, permission-gated tools, confirmation-gated mutations, verification/merge lifecycle and deterministic fallback are implemented. [ ] Final live-provider/browser execution evidence remains.

### Phase 7 — Release hardening
**Status:** IN PROGRESS
- [x] Backend/frontend integration checks exist in CI.
- [x] Critical workflow E2E verification exists and runs in CI.
- [x] Full owner/partner lifecycle E2E entry points and operational lifecycle coverage exist for diagnostic center, medical laboratory and dental laboratory; execution evidence remains release-gated.
- [x] Full employee/role/permission/branch matrix coverage has been extended with organization branch management negative-path tests; release execution remains gated.
- [x] CRUD verification coverage exists for owner/staff/branch lifecycle and persistence; remaining domain-specific CRUD is release-gated.
- [x] Negative-path verification covers unauthorized, cross-tenant, cross-branch and expired/revoked invitation boundaries.
- [x] Button/action audit covers visible button naming and critical owner workflow actions.
- [x] Browser console/request-failure collection is integrated into critical owner lifecycle coverage; broad route audit remains execution-gated.
- [x] Android build/release pipeline is implemented: debug/preview/release variants, Gradle unit-test + preview APK workflow, artifact publication and manual workflow dispatch. Final hosted run/device installation evidence remains release-gated.
- [x] Security/permissions/audit checks: cross-tenant/cross-branch, invitation revocation and disabled-member boundaries plus audited medical-record access are implemented; final execution evidence remains release-gated.
- [ ] Production readiness and rollback evidence: deployment/rollback execution must still be captured from the current release candidate.

## Business-owner lifecycle release matrix

Every partner type must be tested from first contact to daily operation in an isolated E2E environment.

### Diagnostic center owner
- [ ] Register owner account.
- [ ] Complete organization profile.
- [ ] Submit/verify onboarding state using existing workflow.
- [ ] Login as owner.
- [ ] Create/edit/archive branch where supported by the canonical domain model.
- [ ] Add, invite, edit, disable and remove staff according to existing permissions.
- [ ] Assign staff to branch(es) and verify access boundaries.
- [ ] Configure services/diagnostic capabilities using existing screens.
- [x] Receive/create diagnostic orders.
- [x] Process order through the actual status lifecycle.
- [x] Produce/attach result where supported.
- [x] Verify clinic-side diagnostic result visibility after signing through the canonical referral read contract.
- [x] Verify payment/settlement/economics and Finance Hub records.

### Medical laboratory owner
- [ ] Register owner account.
- [ ] Complete organization profile.
- [ ] Submit/verify onboarding state.
- [ ] Login as owner.
- [ ] Manage branches and staff.
- [ ] Configure analyses/services using existing domain screens.
- [x] Receive/process analysis workflow.
- [x] Publish/attach results using the existing workflow.
- [x] Verify referral and clinic visibility.
- [x] Verify medical-analysis economics and settlement lifecycle.

### Dental laboratory owner
- [ ] Register owner account.
- [ ] Complete organization profile.
- [ ] Submit/verify onboarding state.
- [ ] Login as owner.
- [ ] Manage branches and technicians/staff.
- [x] Receive lab order.
- [x] Process order through existing statuses.
- [x] Verify delivery does not create a DENTAL_LAB partner-economics transaction or ledger snapshot before settlement (PARTNER-003 negative E2E).
- [x] Verify remake/cancel/delay behavior does not create premature economics.
- [x] Verify clinic-side visibility and financial records.

## Patient experience release matrix

The patient is a first-class product context, not a clinic staff role. The patient account is linked to exactly one patient card per clinic through the existing patient-portal identity/link contract and must never inherit clinic-staff navigation or permissions.

Required release checks:
- [x] Canonical PATIENT account role exists in the UserRole model.
- [x] Patient permissions are limited to self-service profile, marketplace/academy discovery and public diagnostics discovery; medical data remains behind patient-portal ownership checks and consent.
- [x] Demo patient account is linked to a real seeded patient card.
- [x] Patient login routes directly to /patient-portal rather than /ai.
- [x] Patient portal consent gate is exercised before protected medical data tabs.
- [x] Patient design gate checks appointments, treatments, visits, payments, documents, diagnostics and access contexts.
- [x] Patient negative-path design gate verifies clinic CRM, staff, finance, inventory, lab and platform-admin routes are not exposed.
- [ ] Fresh CI execution of the patient role/device matrix.
- [ ] Final interactive production patient login/portal evidence.

PATIENT must not be a clinic ClinicMember; the Patient.userId link is the ownership boundary for the portal. Staff access remains governed by clinic/branch permissions.

## Role and security matrix

- [x] Owner: organization-wide management, branch management, staff management and finance visibility are enforced/covered by the current IAM/RBAC contracts and owner lifecycle tests; final live execution evidence remains release-gated.
- [x] Admin/manager: operational and administrative scopes are permission-gated; branch-management negative-path coverage exists.
- [x] Doctor/clinical user: clinical and assigned organization/branch scope is enforced by shared branch authorization and negative-path tests.
- [x] Assistant: permission-gated workflow access is covered by the RBAC contract; final browser execution remains release-gated.
- [x] Partner operational roles: organization/branch isolation is enforced through shared authorization gates and partner lifecycle tests.
- [x] Patient role: patient-portal access is isolated from clinic staff permissions and covered by a dedicated role/design gate.
- [x] Cross-tenant reads/writes denied at the shared branch authorization gate.
- [x] Cross-branch reads/writes denied at the shared branch authorization gate.
- [x] Expired/revoked invitations denied; invitation revocation is atomic and audited.
- [x] Disabled organization-branch staff denied active branch scope without deleting audit history.
- [x] Privileged branch/invitation/organization mutations have audit actions and applicable idempotent/race-safe boundaries.

## Definition of done
A phase is complete only when:
- implementation is committed to GitHub;
- relevant tests/checks exist and pass or documented blockers are recorded;
- user-facing behavior is connected to the real domain logic;
- no duplicate competing source of truth was introduced;
- `DENTVISION_EXECUTION_LOG.md` records what changed, commit, verification, and next action.

## Current execution priority
**Now — P0 candidate D1–D10 plus integrated #328/#329 work, existing PR #330 only:** continue on `fix/d1-d10-trial-archive-signing-api-20261029`, current exact HEAD `415e4a9dc938de0d3c71cd6b795fd4f9c7f0e8cb`, based on `main` at `ac913cc3389a294d0b135a852b035ddddb1018ca`. The user authorized integrating #328 and #329; both histories are preserved in merge commits on this branch. Their original PRs remain open and unchanged. Do not merge to main until exact-head CI/E2E and all release gates pass.

The candidate implements the 30-day Enterprise trial/backfill and read-only expiry behavior (D1), organization soft archive (D2), document-signing route/token alignment (D3), guarded route aliases (D4), supplier helper correction (D6), invitation-route ownership reconciliation (D7), and the nullable archive/backfill migrations (D8). D9 is still open because the full CI/E2E gate has not passed. D10 remains open because aliases and route existence do not prove every Master Spec workflow is functionally complete. D5 remains open for PHI staging backfill, production CORS/WebSocket verification, official Kaspi contract/callback validation and repository-admin branch protection.

**Latest confirmed candidate fix:** `/api/auth/demo-clinic` searched only for `Clinic.plan = DEMO`, while the shared creation service now creates `ENTERPRISE` trials and the legacy migration upgrades eligible DEMO rows to ENTERPRISE. That mismatch could create a second clinic/trial on repeat calls. The existing-clinic lookup now recognizes both DEMO and ENTERPRISE; archive-aware IAM test contracts were aligned and explicit archived-organization denial tests were added. Commits: `c83cbd010f59399d4d1647366f3a6752e8e892a6`, `e6c3147604f21acf0bf8766048f802540c54c015`, `411ae782f2bdb9964c4c8e5b40378c267ae8aaa1`.

**Verification gate:** the last full candidate run was [40870315832](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/40870315832), on PR merge ref `51a4e1f8dcc53b6284932127f482ccbb48d46c80` for head `469b32d3403614a67151b649de9bf73f03ef9d15). Frontend lint, backend lint, Quality Gate and RB-034 context diagnostic passed. Unit tests had 2,301 passed / 4 failed in `orgContext.test.ts` and `auth.diagnostics-endpoints.contract.test.ts`. E2E's overall job was cancelled after core and Browser UX sub-gates failed: branch-picker option outside viewport; 403 resources on `/crm/patients` and `/crm/treatment-plans`. Mobile design gate passed. The fixes above require a new exact-head run; the prior run is not evidence for the new head.

**Parallel work preserved:** original PR #328 remains open at its original head `966512b54a2937472732e2c94d23fd819de2edb0` on `fix/workspace-switcher-menu-overflow-20261026`; original PR #329 remains open at its original head `c2e5951ba631da1762bd3380c3bbc35c51953770` on `security/rb029-patient-portal-history-envelope-20261026`. Both histories are now ancestors of the #330 candidate through the integration merge commits; neither source branch was rewritten or closed. Temporary integration PRs #331/#332 are closed as merged into the #330 branch. PR #322 remains an isolated Codespaces draft and is not part of this integration. PR #326 is already merged.

**Next sequence:** (1) inspect the new exact-head CI and fix only confirmed failures without removing assertions; (2) obtain staging approval, apply both timestamped migrations and verify migration counts/rollback; (3) prove expired-clinic GET/read access and rejected write/public-booking/signing paths with authenticated E2E; (4) finish RB-029 consumer/concurrent-writer audit and read-only staging dry run; (5) verify production CORS/WebSocket and the merchant-issued Kaspi contract; (6) complete the D10 route-to-workflow matrix from the Master Spec. Keep every item open until its evidence exists.

The work proceeds in vertical slices: implement → targeted verify → full relevant gates → commit → update this plan and the persistent log → move to the next slice.

## Ecosystem support operations — inventory-first workstream (2026-10-23)

**Status:** DESIGN RECORDED; implementation inventory and runtime verification NOT STARTED. Do not treat this as a shipped feature.

Canonical design: `docs/operations/DENTVISION_ECOSYSTEM_SUPPORT_OPERATIONS.md`. This is a bounded operations model, not a competing roadmap or source of product/economic policy.

- [ ] SUP-01 inventory existing support, feedback, incident, admin, notification and knowledge capabilities in code and tests.
- [ ] SUP-02 verify tenant-scoped case lifecycle and immutable audit history.
- [ ] SUP-03 prove server-side role/domain authorization and cross-tenant denial.
- [ ] SUP-04 approve severity/service-hours policy before enabling SLA clocks.
- [ ] SUP-05 verify incident ownership, timeline, customer updates and postmortem workflow.
- [ ] SUP-06 verify assignment, backup ownership, overdue detection and escalation delivery.
- [ ] SUP-07 verify safe attachments, PHI redaction and restricted clinical evidence access.
- [ ] SUP-08 define and reconcile dashboard metrics against source records.
- [ ] SUP-09 verify knowledge search, article permissions, ownership and review lifecycle.
- [ ] SUP-10 verify notification delivery, retries, deduplication and PHI-safe payloads.
- [ ] SUP-11 verify defect-to-PR-to-CI-to-release traceability.
- [ ] SUP-12 verify AI triage remains advisory, evidence-grounded and human-approved for high-risk actions.
- [ ] SUP-13 verify mobile, offline/retry, accessibility and all ecosystem participant contexts.
- [ ] SUP-14 verify retention, deletion, export and legal-hold controls.
- [ ] SUP-15 assign primary/backup operational owners and rehearse incident recovery.

Definition of DONE for each SUP item: exact code path + owning service + authorization scope + tests + current CI/runtime evidence + known limitations. A route, screen or document alone is insufficient. Update this existing plan and the execution log; do not create another status register.


## 2026-10-30 — Current exact-head continuation (PR #330)

This checkpoint supersedes the older CI evidence in the priority notes above. Continue only on `fix/d1-d10-trial-archive-signing-api-20261029` / existing PR #330. The pre-correction candidate reviewed for this pass was `6b02e31eba480084ba57d481b130fcafafe037f5`; `main` was `ac913cc3389a294d0b135a852b035ddddb1018ca`. The local checkout is not mounted, so local `git status` remains unverified.

- Exact-head run [41004898403](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41004898403): frontend/backend lint, TypeScript/build, generated inventory checks, Quality Gate and RB-034 diagnostic passed; unit tests were 2,316/2,326 with 10 failures.
- Corrective candidate: update three brittle trial/archive source-contract assertions; add Express `method: 'GET'` to referral-access test requests (runtime access middleware unchanged); restrict organization archive to scoped owner-level roles rather than generic `admin` / `org_admin`, per IAM matrix, with a regression contract. Re-run exact-head CI before accepting.
- E2E 41004898403 is not green: core 240 passed / 5 skipped / BRANCH-003 failed because the branch option was outside viewport; browser UX 3 passed / one test failed on 403 resources at `/crm/patients` and `/crm/treatment-plans`; mobile design gate passed with 15 passed / one flaky WebKit attempt; role/context was cancelled and later gates skipped. Do not disable assertions. PR #328 owns the separate workspace-picker remediation; preserve it.
- Parallel candidates preserved: #328 open (CI failed, Quality Gate passed); #329 open (CI cancelled, Quality Gate passed; RB-029 staging/backfill still open); #322 open draft. No branch/PR creation, merge, deployment, DB migration or production write.
- Next: exact-head correction CI; endpoint-level tracing and least-privilege diagnosis for CRM 403s; complete full E2E/role/owner gates; then approved staging verification of trial/archive migrations, PHI backfill dry run, production CORS/WebSocket, official Kaspi contract/callback, branch protection and D10 workflow parity. All remain release blockers until evidenced.



## Integration reconciliation — 2026-10-30

Historical priority notes retained from parallel branches; they do not supersede the current D1–D10 priority.

### Preserved 329 branch change

## Current execution priority — reconciled 2026-10-26
**Now — P0 security/release integrity:** complete fresh exact-HEAD CI for PR #328 (workspace picker, active IAM context and canonical organization-branch E2E). The prior core E2E evidence on PR #329 exposed a test helper that created an organization-scoped branch then queried it with the legacy clinic-scoped endpoint; the candidate updates the helper to list by canonical organization ID. This correction is not release evidence until a fresh full run passes. RB-034/RB-031/RB-032 remain open until the full role/context, WebKit/CORS, Visual Agent, business-owner and organization-owner gates pass together. Keep main unchanged until required checks complete and only merge the intended PRs.

**Next — P0 data protection (RB-029):** the versioned encrypted JSON envelope codec, backwards-compatible reads, canonical Patient CRUD/odontogram writers and guarded dry-run-first backfill already exist on main. PR #329 corrects the Patient Portal structured-history writer; rejects caller-supplied ciphertext/envelopes at the Portal and canonical Patient create/update HTTP boundaries; minimizes PHI in durable PatientCreated AI events; and adds fail-closed envelope validation and regression contracts. The latest candidate's backend TypeScript gate exposed an event-payload typing issue; the follow-up also hardens the no-key malformed-envelope path and corrects the inventory. Fresh exact-head CI must pass before further closure work. After exact-head CI passes, complete the broader review of every Patient history reader/writer, AI/event/transcript/report/export copy and concurrent legacy writer; review backup/rollback; run only an explicitly verified read-only staging dry run; reconcile counts, round-trip and integrity. Never backfill production or deploy without explicit approval and verified rollback evidence.

### Preserved 328 branch change

**Immediate verification dependency — existing PR #328:** the current IAM/page-surface candidate is `56ab3ecfe5d1f0d02cc8be00816151a69dd30dce` on `fix/workspace-switcher-menu-overflow-20261026`. It reconciles the ASSISTANT/LAB page surface and the role-gate policy oracle. Exact-head CI, role/context and Visual Agent evidence are pending; RB-031 and the unnamed Clinic Settings controls remain open. Keep `main` unchanged.

**Now — P0 security and release integrity:** continue the dedicated RB-034 verification on the existing branch `security/doctor-agent-tenant-isolation-20261025` after the current role-gate candidate is checked. The exact candidate SHA must pass targeted DoctorAgent negative-path tests, TypeScript, backend lint, unit tests and the full role/context E2E gate before RB-034 can be closed. The PR #328 page-policy change alone does not close RB-034. The generated system map must match the generator on any candidate branch.

### Preserved 328 branch change

**Next — P0 data protection:** continue RB-029 on the existing medical-history candidate. Complete the full Patient.medicalHistory read/write/AI/report/export inventory, verify encryption-envelope compatibility and concurrent writers, review backup/rollback, then run an approved read-only staging dry run with count/round-trip/integrity reconciliation. Do not run a production backfill or deployment without explicit approval. Repository-admin action for RB-033 (required branch checks on main) remains manual and release-blocking; verify actual required-check names and prove a failing check blocks merge.

### Preserved 329 branch change

**Manual release control — RB-033:** required branch-check protection on main remains a repository-admin task. Read and record the exact required-check names and demonstrate a failing check blocks merge; do not assume this can be completed through application code.


## 2026-10-30 — Role/E2E failure repair

- Inspected the exact-head CI artifacts for run [41041393534](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41041393534), not only the summary. The role/context gate had 103 passed, 37 failed, 28 skipped; Visual Agent had 45 passed and 3 failed. Core, Browser UX, mobile design, business-owner and organization-owner gates passed.
- Confirmed causes: permission-incompatible background queries in `useDataQuery` created 403 console errors for the LAB role; clinic lab-order endpoints required unrelated patient/appointment permissions; the diagnostics referral file input lacked an accessible name; the role matrix visited a nonexistent Academy course ID.
- Implemented targeted fixes in the existing #330 branch: gate data queries by effective permissions, use `lab.read` for lab-order reads and `lab.write` for status transitions, hide create/edit/delete controls when permissions do not allow them, use the dedicated PATCH status endpoint, label the file input, and seed the general-audience `e2e` Academy course.
- These changes are **UNVERIFIED** until a fresh full CI/E2E run on the new exact HEAD completes. Isolated `401 GET /api/auth/me` errors in the prior artifact remain open for follow-up. Do not relax assertions or treat this as release-ready.
- Preserve #330 as the only active code target; do not touch `main`, do not create a replacement branch/PR, and do not run staging/production migrations or deployments.


## 2026-10-31 — D1 expiry consistency correction (PR #330)
- [x] Centralize the distinction between subscription entitlement expiry and Clinic tenancy activity: expired subscription no longer writes `Clinic.active=false`; explicit suspension remains separate.
- [x] Cover the service transition and the superadmin subscription API route with regression tests.
- [ ] Re-run exact-head CI, full role/context, Visual Agent, business-owner and organization-owner release gates.
- [ ] After approval, validate D1 migrations and expired-clinic positive GET / negative mutation behavior on staging; do not run production migrations or PHI backfills from this candidate.


## 2026-10-31 — Role/Context test-harness lifecycle fix
- [x] Inspect exact-head artifacts and verify that requests recorded as pending actually returned HTTP 200 with bodies in the nested Playwright network trace.
- [x] Replace object-key pending tracking with method+URL counters that safely reconcile duplicate requests and request-finished/request-failed events; exclude only EventSource/SSE from finite request draining.
- [ ] Re-run exact-head full CI. Re-evaluate route-policy/forbidden-redirect failures without weakening IAM assertions.
- [ ] Keep PR #330 draft and overall release NOT READY until the complete current-head gate set passes and remaining D1/RB evidence is closed.


## 2026-10-31 — Role/Context lifecycle and accessibility follow-up
- [x] Track finite API and same-origin lazy-module requests per main-document epoch; don't attribute prior-document completions to the route loaded after navigation.
- [x] Keep current-document network/API/page/server errors as hard failures; record only old-document navigation aborts separately.
- [x] Stop draining prior-shell requests after the protected-route redirect has been proven.
- [x] Increase all PlanAccessBanner dismiss targets to 36×36 and add a regression test for the three dismissible states.
- [x] Pass the already-computed least-privilege clinical/billing options when a patient is selected by ordinary list click.
- [ ] Re-run exact-head CI and verify Role/Context, Visual Agent, Business Owner and Organization Owner.
- [ ] Capture the exact WebKit OPTIONS/request headers for `/api/diagnostics/laboratories`; no speculative CORS changes.
- [ ] Keep D1/D2 staging, RB-029, D5, D9 and D10 release evidence open until explicitly verified.


## 2026-10-31 — PlanAccessBanner test harness fix
- [x] Preserve real `react-i18next` exports in the dismiss-target regression test; only stub `useTranslation`.
- [ ] Re-run full unit and exact-head release gates after this mock-only correction.

 
## 2026-10-31 — D1 null trial-deadline repair (PR #330)
 
- Re-audited the 30-day expiry contract after confirming canonical CLINIC authentication hydrates the linked legacy clinic ID before `planGate`; the earlier organizationId concern was not a confirmed bypass.
- Confirmed a separate edge case: a non-DEMO clinic subscription with `status='trialing'` and `periodEnd=NULL` had no finite deadline. The privileged subscription upsert route accepts an omitted periodEnd, and the access resolver previously fell back to Clinic.createdAt only for legacy DEMO clinics.
- The resolver now uses `Subscription.createdAt + 30 days` for a trialing subscription with no periodEnd, persists the derived deadline, and still uses Clinic.createdAt for legacy DEMO rows. Existing explicit periodEnd values are never reset.
- The legacy-trial migration now backfills non-DEMO trialing rows with null periodEnd from Subscription.createdAt. Regression tests cover expired and still-active windows plus migration SQL. The existing migration remains unapplied in staging/production.
- Parent candidate `0093f7e974b7cb6f0b79c7734125a99394b78fcb`: Quality Gate and RB-034 passed; lint/unit/build, Core E2E, Browser UX and Mobile Design passed. Role/Context was still running when this follow-up superseded the parent run; its result is not claimed. The diagnostic collector also preserves React console arguments so any future missing-key warning retains its component-owner stack.
- Fresh exact-head CI, Quality Gate and RB-034 are required for the resulting commit. D1 remains OPEN until approved staging verification proves post-expiry positive reads and rejected writes.
- No staging/production migration, database write, PHI backfill, Render environment change, merge to main or production deployment was performed.


## Follow-up execution slice — 2026-10-31

- [x] Add buyer cancellation for pre-fulfilment, unpaid cash-on-delivery orders with owner-scoped API and transactional stock restoration.
- [x] Add retryable DentCash refund marker and visible Shop Orders cancellation/retry controls.
- [x] Guard payment settlement and supplier status writes with compare-and-set order-state transitions.
- [ ] Pass exact-head unit, E2E, browser UX, role/context and visual release gates.
- [ ] Implement provider-backed cancellation/refund for online/Kaspi payments after the official merchant contract and callback semantics are verified.


## RB-029 AI history API follow-up — 2026-10-31

- [x] Filter AI thread enumeration by the active workspace scope.
- [x] Require authentication on the legacy AI history route.
- [x] Decrypt transcript content on the history response and bound pagination.
- [x] Add regression tests for encrypted/legacy reads, malformed ciphertext, pagination and route scope.
- [ ] Audit and restrict PHI in free-form learned preferences and all AIMemory writers.
- [ ] Complete legacy transcript and Patient medicalHistory dry-run/backfill only after approved backup/restore and staging evidence.
- [ ] Keep RB-029 OPEN until all consumers, keys, retention, backup and data reconciliation evidence are reviewed.


## RB-029 AI memory protection follow-up — 2026-10-31

- [x] Encrypt all new MemoryEngine short/session/long JSON values with the shared PHI field cipher and versioned envelope.
- [x] Decode encrypted values on all MemoryEngine read paths and preserve legacy plaintext compatibility.
- [x] Fail closed on malformed envelopes and production writes without ENCRYPTION_KEY.
- [x] Keep explicit free-form learned preferences clinic-scoped; only generic style preferences are global.
- [ ] Inventory/backfill existing plaintext AIMemory records after approved staging dry-run and backup/restore proof.
- [ ] Complete retention/deletion, key-rotation and direct-consumer review; RB-029 stays OPEN until verified.


## CI browser-server stabilization — 2026-10-31

- [x] Synchronize generated docs/SYSTEM_MAP.md with current route inventory (692 unique handlers, 654 mounted HTTP registrations; Shop router 38 handlers).
- [x] Change browser-gate frontend host from Vite on-demand dev server to a built production bundle served by vite preview.
- [ ] Verify the next exact-head full CI completes the same exhaustive role/context route and responsive gates; do not close RB-024 from the configuration change alone.


## 2026-11-01 — Role/Context gate efficiency and diagnostics

- [x] Retain the exhaustive role-1280 route/permission matrix for all declared and discovered routes across all 16 roles.
- [x] Retain all eight role viewport projects and all required per-role/per-viewport screenshots; keep Mobile Design and Visual Agent gates separate and unchanged.
- [x] Restrict repeated route journeys on additional viewports to representative role-specific workflows; keep request-failure, HTTP, console/page-error, tenant-isolation and 36px target assertions intact.
- [x] Add request resource type, elapsed age and response status/content-type/timing diagnostics to failed drain reports, retaining the Playwright request lifecycle as the sole completion authority.
- [ ] Re-run full exact-head CI and verify Role/Context, Visual Agent, Business Owner, Organization Owner, Playwright CLI and final visual-release gates before closing RB-024/RB-025.


## D1 — direct payment endpoint parity (2026-11-01)

- [x] Audit specialty `/api/payments` branch separate from router-level `blockClinicWrites`.
- [x] Block new clinic cashier payment intents on expired/suspended subscription.
- [x] Block clinic-scoped refund and staff-entered static confirmation while read-only.
- [x] Preserve SaaS renewal checkout and provider-backed settlement/callbacks for already-paid transactions.
- [x] Add route-level regression tests for expired clinic payments and allowed subscription renewal.
- [ ] Pass exact-head CI and approved staging post-expiry positive-read/negative-write verification; D1 remains OPEN until both exist.

## D1 — complete clinic write-surface follow-up (2026-11-01)

- [x] Guard clinic cashier payment-intent creation, clinic-owned refunds and manual static confirmations.
- [x] Preserve SaaS subscription renewal checkout and callbacks/API settlement of already-paid transactions.
- [x] Fail closed for legacy clinic payments missing clinic scope metadata.
- [x] Guard scoped dashboard creation and doctor confirmation of clinical AI actions.
- [x] Preserve personal session, consent and medical-file access audit operations.
- [x] Add route/source-contract regressions.
- [ ] Pass full exact-head CI/E2E on current PR #330 HEAD.
- [ ] Obtain approved staging migration/backfill dry run and prove expired-clinic positive reads / negative writes. D1 stays OPEN until both are verified.
 
## D1 — clinic-to-dental-laboratory assignment (2026-11-01)

- [x] Require clinic permission before outbound lab assignment.
- [x] Resolve the active clinic membership and 30-day subscription write state.
- [x] Enforce current branch visibility for the source lab order.
- [x] Reject assignment to inactive laboratories.
- [x] Preserve lab-owner status/technician work on already-assigned cases.
- [x] Add contract regressions for both clinic assignment and partner completion boundaries.
- [ ] Pass latest exact-head CI/E2E and approved staging positive-read/negative-write verification; D1 remains OPEN.

 
## D1 — medical-laboratory clinic-side write boundary (2026-11-01)

- [x] Block new clinic-originated medical-lab orders after trial expiry.
- [x] Block clinic-side status, result, verification and interpretation writes after expiry.
- [x] Require the active clinic context; reject a body clinicId override.
- [x] Preserve reads and already-assigned laboratory-context partner processing.
- [x] Add source-contract coverage for all mutation paths and the partner exception.
- [ ] Pass exact-head CI/E2E and approved staging positive-read/negative-write verification; D1 remains OPEN.

 
## D10 — Dental Laboratory PARTNER-003 (2026-11-01)

- [x] Shared event-table reconciler repairs note / nullable fromStatus for both clinic and partner writers.
- [x] Additive migration prepared for previously created event tables; live migration not run.
- [x] PARTNER-003 covers clinic assignment to independent dental-lab owner.
- [x] Cover dashboard/orders, team visibility, technician assignment and production progression to delivered.
- [x] Assert delivered creates no DENTAL_LAB partner-economics transaction/ledger before verified settlement.
- [x] Verify durable event history, final clinic visibility and cross-laboratory isolation.
- [x] Add QC checklist and authorized sign-off (manager-only `/api/lab-platform/orders/:id/qc`; six required checks: fit, margins, shade, occlusion, surface, documentation; failed QC requires a note; transactional status/event write; authorization and validation tests in `labPlatform.authorization.test.ts`).
- [x] Add explicit remake authorization / feedback loop (clinic POST request after delivered partner case; mandatory reason; partner-manager accept/reject; rejection reason; transactional row lock and durable dental-lab event; audit trail; notifications to laboratory members and clinic; typed domain events; clinic and partner UI).
- [x] Add dispatch, shipping, pickup tracking and proof of delivery (COURIER/PICKUP shipments, repeatable shipment history for remakes, HTTPS tracking/proof URL, named recipient, manager/logistics role boundary, transactional shipment events, clinic notification and audit evidence).
- [x] Add independent services catalogue and pricing management (manager-scoped CRUD, published catalogue, clinic selection, immutable service-name/price snapshots; migration and `labPlatform.services.contract.test.ts`).
- [ ] Complete canonical invoice → payment → settlement → payout for the laboratory. Payment creation/confirmation, settlement into the PARTNER/DENTAL_LAB wallet, partner Finance Hub and payout request/Finance Admin execution are implemented for orders with a published service-price snapshot; canonical invoice issuance/linkage and exact-head CI acceptance remain open.
- [ ] Verify durable idempotent notifications and AI operational exception summaries.
- [ ] Complete owner/manager/technician RBAC and desktop/mobile acceptance. D10 remains OPEN.


## Standing product mandate — world-class dental-industry operating system and measurable recognition

**Persistent direction:** build DentVision as a world-class operating system for the entire dental and connected healthcare ecosystem, not as a clinic CRM with attached modules. This mandate applies across future implementation sessions and must remain visible in repository planning. Work that is only discussed in chat is not considered planned or completed until its scope, status, evidence and next action are recorded here or in the owning domain contract.

### Product outcome

DentVision must make the next correct action obvious for every participant: patient/buyer, doctor, clinic/group, diagnostic center, radiologist, medical laboratory, dental laboratory, technician, supplier/manufacturer, academy, lecturer, student, employer, job seeker, professional community and platform operations.

The experience must combine:
- one identity with multiple organization-scoped memberships and explicit active context;
- first-class partner workspaces with their own teams, workflows, economics and customer relationships;
- shared, auditable platform primitives for IAM, files, tasks, notifications, finance, settlement, search, analytics and AI;
- task-first Command Centers, queues and entity workbenches with progressive disclosure;
- complete web, mobile and Android/PWA workflows, not desktop-only feature parity;
- AI that understands the active role, organization and entity, proposes safe actions, asks for confirmation when required, executes only authorized actions and verifies the result.

### Non-negotiable engineering and product gates

1. **Master Spec first:** `docs/DENTVISION_MASTER_SPEC.md` v5.0 is normative. `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`, the domain contracts and `docs/RELEASE_BLOCKERS.md` define acceptance and release constraints. Do not create a parallel product direction or duplicate an existing canonical route/domain model.
2. **Tenant safety:** every request, background job, file, notification, AI retrieval/tool, report and financial mutation must resolve the authenticated active context server-side. A client-supplied organization/clinic/branch/resource ID is not proof of access. Ambiguity fails closed.
3. **Workflow completion:** each cabinet is validated through entry → context → permission → Command Center → queue → entity detail → valid action → exception/rework → persistence → notification/handoff → finance/document/result → audit → mobile. A route, component, database model or screenshot is not proof of completion.
4. **Canonical records and event integrity:** preserve one canonical business record, explicit state machines, idempotent writes, immutable history where required, attributable actors/timestamps and compensating financial events. Do not silently overwrite or skip a workflow step.
5. **Clinical, financial and legal safety:** no AI diagnostic or treatment output becomes a clinical decision without the required professional confirmation. Do not recognize commission on order creation or delivery alone; use the approved settlement contract. Do not represent draft legal/EDS flows as legally operative.
6. **Real integrations only:** label manual entry, mock data, simulated providers and metadata-only DICOM as such. Do not claim PACS/LIS/CAD-CAM, carrier, Kaspi, EDS, government or equipment integration until the actual interface, credentials/contract, conformance and end-to-end evidence exist.
7. **Security and privacy:** close RB-029 and the full RB-035 matrix with protected, reviewable evidence; maintain key lifecycle, auditability, backup/restore, retention/deletion and PHI boundaries. Never perform production/staging PHI backfills or payment operations without the required approval, backup and rollback evidence.
8. **Quality and accessibility:** maintain generated maps/indexes, build, TypeScript, lint, unit/contract/integration/E2E, role/context isolation, browser/network, visual regression, keyboard/accessibility, responsive, Android and operational observability evidence. Do not suppress meaningful failures to make a gate green.
9. **No false readiness:** each vertical is explicitly `OPEN`, `PARTIAL`, `CANDIDATE` or `VERIFIED`; `VERIFIED` requires exact-HEAD evidence and any required external/operator acceptance. Prior SHA results do not certify a newer SHA.

### Implementation programme and current status

| Priority | Workstream | Current status | Required completion evidence |
|---|---|---|---|
| P0 | PR #352 partner-context and ecosystem changes | CANDIDATE; open PR, not merged | Exact-HEAD CI, Quality Gate, Partner Lifecycle/Role-Context E2E, migration bootstrap, mobile and browser evidence; resolve all failures before merge |
| P0 | CI source-map/index integrity | OPEN at `be324289` | Re-run the System Map generator, commit the generated map and prove the validation step is clean |
| P0 | Identity, active context, RBAC and tenant isolation | PARTIAL / release-gated | Full positive/negative matrix across every org type, branch, role, deep link, file, notification, job, finance action and AI tool |
| P0 | RB-029 PHI/AI memory lifecycle | OPEN / P0 in Release Blockers | Full reader/writer and derivative-data inventory, protected legacy backfill, key version/rotation and old-key plan, retention/deletion/export, backup/restore and approved staging reconciliation |
| P0 | RB-035 authorization matrix; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection | OPEN / evidence-gated | Independent route/role/tenant review, production configuration evidence and repository-admin verification where connector permissions are insufficient |
| P0 | D1/D2 trial, archive and subscription lifecycle | OPEN until required staging proof | Positive-read/negative-write tests after expiry, archive/restore preservation and approved staging migration/rollback evidence |
| P1 | Supplier / Manufacturer OS | PARTIAL | Verified onboarding, multi-seller allocations, procurement, returns/RMA/claims, carrier integrations and proof-of-delivery, invoice/refund/chargeback, settlement/payout and reconciliation |
| P1 | Dental Laboratory OS (D10) | PARTIAL / D10 OPEN | Intake/completeness, production planning, technician workbench, digital files, CAD/CAM integrations, material/stock traceability, QC sign-off, remake authorization, shipping, invoices, settlement/payout and role/mobile acceptance |
| P1 | Medical Laboratory OS | PARTIAL | Full LIS lifecycle, physical accession devices, courier chain of custody, analyzer interfaces, calibration/external QC, critical-value acknowledgement, corrected-result delivery and settlement |
| P1 | Diagnostic Center OS | PARTIAL | Real RIS/PACS, DICOM receive/store/query/retrieve and modality worklist, viewer, reporting/sign-off, transfer retry/audit, maintenance/calibration and real modality conformance tests |
| P1 | Academy / Lecturer OS | PARTIAL | Cohorts, attendance, assignments, grading/review, reliable assessment and credential verification, instructor economics, refunds/payouts and learner mobile journey |
| P1 | Employer / Career OS | CANDIDATE / PARTIAL | Vacancy lifecycle, consent-aware messaging, interview/offer history, legal review, EDS-enabled contracts where applicable, onboarding and employer/worker lifecycle evidence |
| P1 | Existing clinic, doctor, reception, patient, finance, BI, community and admin cabinets | AUDIT REQUIRED | Complete role journeys using the cabinet standard; prioritize safety, task success, accessibility, mobile and cross-context isolation |
| P2 | DentVision AI Core / agents | CONTINUOUS; not certified complete | Context-bound retrieval, governed tool registry, permission checks, confirmation/verification/audit, domain evaluations, hallucination and PHI-leakage tests, latency/cost/quality observability |
| P2 | Shared Finance Hub and partner economics | PARTIAL | One canonical invoice/payment/settlement/ledger lifecycle, idempotent callbacks, transparent gross/fees/net, refund/chargeback compensation, reconciliation and partner payout evidence |
| P2 | Platform reliability and mobile | AUDIT REQUIRED | SLOs, monitoring/alerts, incident/recovery runbooks, backup restore tests, performance budgets, accessibility, offline boundaries and real Android runtime acceptance |
| P3 | Kazakhstan interoperability and public-sector readiness | STRATEGIC / NOT YET CERTIFIED | Legal/regulatory gap analysis, data-protection and medical-system review, verified HL7 FHIR/DICOM/EDS/NEPZ integrations as applicable, security assessment, pilot approvals and documented procurement/support model |
| P3 | Market credibility and industry recognition | STRATEGIC / OUTCOME-BASED | Reference customers, independently measured clinical/operational outcomes, interoperability conformance, security/privacy evidence, publications/case studies, partner ecosystem and transparent service reliability |

### Recognition and public-sector readiness

Recognition is an outcome of independently verifiable product quality and adoption, not a substitute for it. Build the evidence base in this order:

1. Demonstrate measurable value with real clinics and partners: reduced administrative time, fewer handoff failures, faster turnaround, higher traceability, better utilization and improved patient communication. Establish baselines and obtain customer-approved measurement before publishing claims.
2. Prove safety and trust: external security/privacy review, role and tenant isolation evidence, incident response, backup/restore drills, clinical governance and transparent AI limitations.
3. Prove interoperability: documented APIs and versioning, conformance tests, real partner/provider/device integrations and controlled data exchange. A protocol name in code or an AE Title field alone is not interoperability evidence.
4. Prove sustainable ecosystem economics: partners can see transparent fees and net payouts; DentVision can support the service with positive unit economics, reconciliation and reliable operations.
5. Build a Kazakhstan adoption path: obtain qualified legal/regulatory review, define the correct medical-data and integration obligations, run documented pilots with approved organizations, and prepare a public-sector proposal only after security, governance, procurement and support requirements are evidenced.
6. Publish credible evidence: customer-approved case studies, independent evaluations, technical documentation, standards/conformance reports and clear uptime/support commitments. Never claim government endorsement, certification, accreditation or clinical efficacy without formal evidence.

### Execution discipline

- Continue from the verified current branch/PR and preserve existing work; do not create duplicate branches or parallel implementations for the same domain.
- Before each slice, inspect the Master Spec, Release Blockers, current Execution Plan, cabinet standard, domain contract, route/API, schema, UI and tests.
- Fix the earliest real release/CI blocker before adding unrelated surface area. Commit source changes and matching docs together; regenerate generated files using their canonical scripts.
- After every slice, record exact changed files, commit SHA, tests, external dependencies, known limitations and next unblocked action in this file and the owning domain document.
- A CI result is valid only for the exact SHA it ran against. Do not merge, deploy or mark a vertical complete because an older run passed.
- Keep this programme active until all applicable acceptance criteria are met; do not silently drop unfinished rows when switching workstreams.

### Exact-head checkpoint — 2026-11-21

- Branch: `fix/partner-workspace-context-ux-20261120`; PR #352 targets `main`; observed head `be324289b8db23ce92b0f33f186b93ab2f6388e3`. PR is OPEN and unmerged.
- On that SHA, frontend lint, backend lint, both Quality Gate jobs and Vercel status passed; E2E was still running at the time of inspection.
- CI `lint-test` failed before `npm test`: the job ran `npm run system-map --prefix dentvision-backend`, which changed the generated `docs/SYSTEM_MAP.md`; `git diff --exit-code -- docs/SYSTEM_MAP.md` then failed. The source had 729 unique route handlers, 683 mounted HTTP routes and 160 Prisma models, while the committed map still said 722 / 680 / 157. This is generated-document drift, not evidence of a failing unit test; unit tests were skipped by that job.
- The same generated map reports 102 routes without a detected web/mobile consumer. This is an audit queue, not proof that every route is broken; reconcile each route to a real consumer, intentional server-only use or safe removal.
- Next action: sync the generated System Map from the canonical generator, commit the corrected output and rerun exact-HEAD CI. Then inspect the E2E result and all remaining gates before merge.


### Partner monetization correction — 2026-11-21

- Product-owner correction: partner cabinets are **not universally free**. DentVision's partner economy is defined by vertical-specific branch subscriptions, transaction commissions and revenue splits in `docs/business/DENTVISION_PARTNER_ECONOMICS.md`.
- The earlier blanket-free amendment in that document contradicted its canonical commission tables and is removed. The commission and branch rates in Sections 5–9 are active policy inputs, subject to settlement-first recognition, transparent fee disclosure, volume tiers, minimums/caps and approved contract exceptions.
- Defined models: diagnostic centers 7% per DentVision-originated order plus branch subscription; medical-analysis laboratories 6% per analysis/order plus branch subscription; dental laboratories case commissions with volume tiers plus branch subscription; Marketplace sellers 8% standard take-rate with high-volume/strategic reductions; Academy/lecturer splits of 10/90, 25/75 or 30/70 according to acquisition source.
- Do not invent a tariff for employers or other verticals that lack an explicit rate. Clinic CRM subscriptions remain separate; do not charge a percentage of the clinic's total treatment revenue.
- Implementation must enforce pricing server-side and record immutable settlement snapshots. Verify billing, checkout, invoices, payouts, refunds, chargebacks and Finance Hub before treating a vertical as complete.
- The policy document has been corrected on the active PR branch. Exact-head CI is still required; no merge or release readiness is implied.

### Finance correctness fix — partial marketplace return dispute — 2026-11-21

- Found a state-integrity defect in `dentvision-backend/src/modules/finance/disputes.routes.ts`: the platform status endpoint changed a dispute to `resolved` before checking whether it contained item-level return records. The endpoint then returned HTTP 409 for the unsupported order-wide refund, leaving the dispute incorrectly marked resolved.
- Reordered the guard so item-level return disputes are rejected before the compare-and-set status mutation. The legacy full-order DentCash reversal remains unavailable for partial returns.
- Added a regression contract test asserting the partial-return guard occurs before the dispute compare-and-set and before `reverseCashback`.
- Commits: implementation `a96962b3bb50f8c28f138b352c9421623d3b4c17`; regression test `8b2d48362a90c8762ee11ef9382c7b2ad75f4ef7`.
- Verification limitation: source was re-read from GitHub after the writes; no local test runner was available in this session. Exact-head CI is required before this fix is considered verified or merged.

## Partner economy — canonical policy engine foundation — 2026-11-21

- Added `dentvision-backend/src/modules/billing/partnerEconomics.ts` as a pure, versioned calculation layer sourced from `docs/business/DENTVISION_PARTNER_ECONOMICS.md` v1.2.
- Added deterministic rules for diagnostic studies (7%, ₸500 minimum, ₸3,000 cap), medical analyses (6%, ₸150 minimum, ₸2,500 cap), dental-lab cases (10/8/7/6/5% by organization-level monthly GMV, ₸500 minimum, ₸15,000 cap), Marketplace seller tiers (8% standard, 6% high-volume, strategic 4–5% only when explicitly approved), and Academy acquisition-source splits (10/90, 25/75, 30/70).
- The engine returns policy version, gross, rate, minimum/cap, commission, partner net before external deductions and effective take-rate. It rejects invalid amounts and refuses to invent a strategic supplier rate.
- Added unit tests for published examples, every dental-lab volume boundary, Academy splits, invalid amounts and effective take-rate transparency.
- **Important boundary:** this is a calculation foundation, not proof of production monetization. It is not yet wired into all settlement, subscription, invoice, payout, refund, chargeback or Finance Hub paths. Do not recognize commission on order creation, assignment or referral acceptance. The next implementation slice must integrate it into the canonical settlement transaction and persist immutable policy snapshots; existing legacy calculations must be reconciled before activation.
- Audit finding in the active partner branch: `diagnostics.service.ts` currently computes a fixed 7% diagnostic fee while a referral is accepted/in progress, whereas the policy requires commission recognition only after successful settlement. This legacy path must be replaced by settlement-time calculation, with regression coverage for unpaid, paid, refunded and duplicate-settlement referrals.
- Diagnostic-center subscription enforcement still reads the legacy `center_subscriptions` table and starts a 30-day trial; reconcile it with the canonical organization/branch subscription model and ₸49,900 per active billable branch before claiming partner billing complete.
- Medical Laboratory, Dental Laboratory, Supplier and Academy must each be connected to the same versioned pricing/settlement contract, while retaining their distinct domain rates and organization-level volume aggregation.


### Exact-head continuation checkpoint — 2026-11-21 (partner economics / CI)

- Branch head: `93fc0df503f819e62d64372f506606393073061b` on PR #352; PR remains OPEN and unmerged.
- Previous CI on `b31dc721fa338e8f53d7fbc166e35f0e23c63ecf` exposed two actionable failures: backend TypeScript rejected runtime use of `Prisma.TransactionIsolationLevel` because `Prisma` was imported with `import type`; generated System Map was stale (731 unique handlers, 685 mounted routes, 103 routes without detected web/mobile consumer, 162 Prisma models).
- Fixed the runtime import in `dentvision-backend/src/modules/shop/shop.routes.ts` and synchronized `docs/SYSTEM_MAP.md` from the CI generator output. These changes are committed in the active PR branch.
- Audited diagnostic referral status handling and removed the legacy 7% `platformFee` calculation/write from ACCEPTED / IN_PROGRESS transitions, and stopped publishing that mutable field in referral status events. Referral cost/pricing remains available; commission is resolved by the paid-referral settlement path. Added a contract regression asserting pre-settlement fee calculation/publication is absent.
- CI rerun for the prior corrective head `2b65edc2655c7cfcb0b9a9f95c74d96dc58bcb47` was started; its checks were still in progress when this checkpoint was recorded. The newer diagnostic fix commit above requires its own exact-head CI evidence; do not treat earlier results as certification.
- Important integration audit finding: the repository already has a production-facing `modules/finance/partner-economics.service.ts` using minor-unit ledger accounting and persisted `CommissionRule` records, while the newly added `modules/billing/partnerEconomics.ts` is a separate KZT calculation foundation. The finance service currently declares numeric economics version 1 and only three partner verticals; the pure helper declares policy version 1.2 and includes Marketplace / Academy. These are duplicate policy authorities until explicitly unified. Do not activate a second calculator or claim Marketplace / Academy monetization complete.
- Diagnostic center subscription still uses legacy `center_subscriptions` and a 30-day trial; its acceptance error text still advertises ₸20,000/month, contradicting the canonical ₸49,900 / active billable branch policy. This remains OPEN and must be migrated with organization/branch billing, not patched by changing only the message.
- Next: verify exact-head CI on `93fc0df`; then reconcile the two economics engines into one minor-unit settlement contract with immutable policy-version snapshots, and migrate diagnostic branch billing to the canonical subscription model. Preserve existing ledger/idempotency/refund behavior and add tests before enabling new partner charges.


### Partner settlement integration audit — follow-up evidence — 2026-11-21

- Existing Marketplace and Academy payments already converge on `finance.service.ts::recordSaleTx` from the successful payment-settlement path. It performs a balanced GATEWAY → seller net / PLATFORM commission ledger transaction and writes platform revenue; this is the correct existing integration seam and must be extended rather than duplicated with a second ledger write.
- Current `recordSaleTx` defaults are shop/marketplace 8% and school/academy 10%; scope-specific `CommissionRule` rows can override the rate. The current snapshot stores rate, net and min/max, but does not store the canonical policy version, seller tier/acquisition source, or a resolved Academy 10/25/30% split. The documented policy therefore is not yet fully represented in this path.
- Existing `partner-economics.service.ts::recordPartnerEconomics` already provides idempotent partner-economics transactions, partner/platform wallets, balanced ledger entries and reconciliation for diagnostic / medical-analysis / dental-lab verticals. It is called after paid diagnostic referrals are swept into settlements and from successful medical-lab order payment. Preserve this accounting path; do not call it on top of `recordSaleTx` for Marketplace orders, which would double-book the gross amount.
- Diagnostic acceptance / in-progress no longer calculates or publishes a mutable platform fee. The paid-referral settlement service recomputes commission from its canonical rule rather than trusting legacy `Referral.platformFee`; the new contract test protects the pre-settlement boundary.
- Remaining P0 finance slice: converge the KZT helper and minor-unit finance services on one versioned policy resolver; stamp immutable `policyVersion`, exact rate/min/cap/tier/acquisition source and partner net into existing sale/partner-economics snapshots; enforce approved strategic supplier rates and Academy source split from server-authoritative records; add refunds/partial returns/chargeback compensation and reconciliation tests. Do not add a second transaction for Marketplace commission.


### Partner finance snapshot hardening — 2026-11-21

- Extended the existing successful-sale ledger snapshot in `modules/finance/finance.service.ts::recordSaleTx` with canonical `policyVersion: 1.2`, domain, seller type/id, organization and branch scope, alongside the resolved bps, min/cap and net amounts. This remains the single balanced ledger transaction for Marketplace / Academy sales.
- Extended diagnostic / medical / dental partner-economics ledger metadata with the same canonical policy version while retaining the legacy numeric `economicsVersion` for existing read models and reconciliation compatibility.
- Added a finance unit assertion that the sale ledger stores the policy version and authoritative seller/domain scope. The test has been committed; exact-head CI is the verification gate.
- Academy source attribution is not yet modeled as a server-authoritative enrollment field: current `SchoolEnrollment.acquisitionType` describes purchase/free/invitation/grant, not lecturer-vs-DentVision acquisition. Do not infer the 10/25/30% split from a client-provided field. Add verified campaign/referral attribution and persist it before applying split economics.
- Supplier tiers likewise require an approved, auditable tier/contract record; current `CommissionRule` can override rates but does not itself prove STANDARD / HIGH_VOLUME / STRATEGIC qualification. Enforce the 4–5% strategic range only after that approval source is modeled.


### D10 evidence reconciliation — Dental Laboratory QC — 2026-11-21

- Re-read the active implementation rather than treating the D10 checklist as an unimplemented roadmap. Dental-lab QC already exists: assigned technicians can move production to `qc` but cannot sign off, set `ready`, deliver or authorize remake; only manager-level roles can submit the six-item checklist. A pass moves the case to `ready`; a failure requires a written note and moves it to `remake`. The transition, QC snapshot and durable event are written in one database transaction, then clinic handoff events are published.
- Evidence: `dentvision-backend/src/modules/lab/labPlatform.authorization.ts`, `labPlatform.routes.ts`, and `labPlatform.authorization.test.ts`. The existing test covers manager/technician role boundaries, assigned-only technician progression, six required boolean checks, rejection of extra/missing checks and failure-note requirement.
- D10 checklist updated as each workflow slice landed. D10 remains OPEN for canonical invoice issuance/linkage, durable idempotent notifications and AI operational exception summaries, plus owner/manager/technician desktop/mobile acceptance.
## Partner economy — exact fee arithmetic alignment — 2026-11-21

- Audited the new whole-KZT billing/partnerEconomics.ts calculation against the existing Finance Hub finance/partner-economics.service.ts integer-minor-unit calculation.
- Found a deterministic discrepancy: the new helper used Math.round, while the ledger calculation floors integer division. For example, a standard supplier sale of ₸1,007 at 8% produced ₸81 in the helper but ₸80 in the ledger.
- Changed the helper to exact BigInt multiplication/division and reject invalid basis-point rates. The minimum/cap rules are applied after exact percentage calculation.
- Added a regression test for ₸1,007 × 8% = ₸80 and partner net ₸927.
- This closes the arithmetic mismatch only. It does not claim that all verticals are connected to one settlement service. The legacy Finance Hub service still exposes only diagnostic, medical-analysis and dental-lab verticals; supplier Marketplace and Academy acquisition splits must be wired through a single approved settlement contract before their commission/payout lifecycle is considered complete.
- Exact-head backend tests, lint, E2E and Quality Gate are required after this change; no result is inferred from earlier commits.


### Dental-laboratory payment, settlement, Finance Hub and payout — 2026-11-21

- Added `refType: dental_lab_order` to the existing payments flow. A platform QR/payment can be created only for a delivered partner-owned order with a published catalogue `serviceId` and immutable `servicePriceSnapshot`; the amount must exactly match that snapshot. Clinic billing permission and the order's branch scope are checked server-side; seller/domain/scope metadata is derived from the order, not trusted from the client.
- Successful payment settlement invokes the existing `recordPartnerEconomics` ledger for `DENTAL_LAB` exactly once per case, snapshots the payment ID and partner policy version, and records the paid state on the lab order. The current order is included in monthly organization GMV before the dental-lab tier is resolved, so a case crossing a tier boundary uses the new tier.
- Added partner refund reversal against the original `partner_economics / DENTAL_LAB` transaction, including proportional partial refunds. Refund and payout debits share the `wallet-funds:<walletId>` advisory lock; debit uses a conditional `balance >= amount` update, and refunds subtract requested/approved payout holds. A refund after funds have already been paid out is refused with `INSUFFICIENT_FUNDS` for manual reconciliation rather than allowing a negative partner/platform wallet.
- The lab Finance tab exposes the PARTNER wallet, available-to-payout balance, settled turnover, platform commission, payout request history and per-case economics. Only lab owners/managers and assigned finance roles can read/request; the actual `paid` transition remains in the Finance Admin payout queue. PARTNER payout status notifications resolve users from the active laboratory membership.
- Amount entry in the Finance tab is submitted as decimal text and converted to integer minor units server-side; the client validates with BigInt, not floating-point division.
- Evidence: `modules/payments/payments.routes.ts`, `modules/payments/refund.service.ts`, `modules/finance/partner-economics.service.ts`, `modules/finance/payout.service.ts`, `modules/lab/labPlatform.routes.ts`, `modules/lab/labPlatform.authorization.ts`, `src/pages/diagnostics/DentalLabPlatform.tsx`, `src/utils/labPlatformApi.ts` and their settlement/refund/payout/finance contract tests.
- Explicit remaining boundary: cases with a manually agreed price but no published catalogue service snapshot are not eligible for this platform QR path. A per-case invoice record, immutable service/price snapshot, payment ID and paid timestamp are implemented; formal statutory/tax invoice requirements, VAT/EDS, accounting exports, invoice amendments/cancellation and bank remittance evidence remain unverified. D10 remains OPEN until these controls plus exact-head CI/E2E and operator acceptance are complete.

### Diagnostic partner settlement workspace — 2026-11-22

- Extended the existing paid-referral settlement lifecycle with a partner-facing `/diagnostics/settlements` workspace for diagnostic centers and medical laboratories. The UI shows settlement period, paid-referral count, commission due/paid, Kaspi payment-link status and due date; the existing monthly settlement generator remains the only source of settlement records.
- Added authenticated `GET /api/diagnostics/settlements` and `POST /api/diagnostics/settlements/:id/pay`. Partner scope is resolved from the authenticated active IAM organization; client-supplied owner filters are rejected for partner users, cross-organization payment requests are concealed as 404, and only owner/admin/manager/director/finance-scoped roles can request a platform-fee invoice. Cashier permissions for patient receipts remain separate.
- Reused `settlement.service.ts::paySettlement` and the existing Kaspi QR provider. Payment intents remain idempotent; a partially persisted payment keeps its reservation so a retry can recover the same pending payment. Existing paid/void states are not downgraded, and void settlements cannot receive a new payment link.
- Capped the minimum fee at the actual gross in both partner-economics calculators; a commission cannot exceed the transaction value and partner net cannot become negative. Added low-gross and zero-gross regression coverage across diagnostic, medical-analysis and dental-lab verticals.
- Added active-scope resolver, route-contract and Kaspi link lifecycle tests. The filename sanitization lint defect and stale Prisma model count found on the earlier candidate were also corrected without relaxing lint policy.
- **Open / not certified:** diagnostic and medical-laboratory branch-subscription billing remains separate and incomplete; DICOMweb/PACS/VNA and full RIS remain partial; this slice does not implement bank payout, formal invoice/tax documents, refunds/chargeback reconciliation or production provider certification. Dental-lab, supplier and Academy financial lifecycles remain governed by their separate execution-plan boundaries; no second Marketplace ledger transaction was added.
- **Verification:** current PR #352 head `a9c374043866ae6be28bd7a017760a70b51fa584` was observed with CI, Quality Gate and RB-034 queued/in progress at checkpoint time. This is not a pass claim. Re-read checks on the exact current head before release or merge.

### Partner finance funds-availability reconciliation — 2026-11-22

- Corrected the minimum-fee floor in both partner-economics calculators so the final commission is capped at settled gross. Low-ticket or zero-value operations cannot create a negative partner net; regression tests cover diagnostic, medical-analysis and dental-lab cases.
- Added a partner-facing diagnostics settlement workspace and scoped API. Partner ownership is taken from the active IAM context, not query/body owner IDs; only partner management/finance roles can request the idempotent Kaspi invoice. Patient cashier roles remain distinct from platform-fee settlement permissions.
- Audited the PARTNER wallet payout basis against the actual collection path. Diagnostic referral payments are collected directly by the partner, whereas dental-lab invoice payments and medical-lab order payments pass through the DentVision gateway. A partner_economics credit alone therefore cannot prove cash is held by the platform.
- availableBalanceMinor() now excludes direct-collection partner-economics credits from withdrawable funds, while retaining gateway-backed proceeds linked by paymentId. For legacy medical/dental-lab rows without a payment snapshot, a matching paid Payment reference restores withdrawability; an unmatched/direct referral credit remains non-withdrawable.
- Medical-laboratory payment settlement now persists paymentId in the partner-economics snapshot. The Dental Lab Finance surface labels the total ledger value as Учётный баланс and explicitly distinguishes it from the Доступно к выплате amount.
- Regression coverage distinguishes direct referral collection, DentVision-gateway proceeds, legacy paid medical-lab payments, pending payout holds and non-partner wallets. Route/finance contract and exact-head CI remain the verification gate.
- **Open / not certified:** this does not complete bank payout execution/evidence, tax invoice requirements, partner refunds/chargebacks, branch-subscription billing or full vertical lifecycle reconciliation. Keep diagnostic, medical-lab and dental-lab cabinets **PARTIAL** until exact-head CI/E2E, operator, mobile and external payment/bank evidence are accepted. No staging/production migration or financial movement was performed.

### Settlement read / payment action and partner finance UI — 2026-11-22

- Partner settlement listing now authorizes by the active organization's `billing.read` capability; the route returns `canRequestPayment` for presentation only. Creating or reusing a Kaspi invoice requires the separate `billing.manage` capability.
- Diagnostic center/laboratory workspace Finance tabs now use the actual settlement ledger screen rather than the old `FinanceTab` projection that expected `revenue`, `commissions` and `netRevenue` fields not returned by `getDashboardStats()`.
- The settlement UI reads `items`, count and `canRequestPayment` from the backend response. It never renders the invoice action for read-only roles; server authorization remains authoritative.
- Backend unit tests now mock the interactive Prisma transaction used by `grantDiagnosticsAccess`. The diagnostic radiologist role contract now expects the canonical `radiologist` key while retaining the legacy seeded alias in migration/context compatibility checks.
- **Verification boundary:** latest exact-head CI is being rerun after these changes. Do not mark this slice release-verified until backend/frontend lint, TypeScript, full unit suite, E2E, Quality Gate and RB-034 all complete successfully on the same final SHA.

  
## Partner branch subscription quote foundation — 2026-11-22

- Centralized the approved monthly branch subscription price book in `dentvision-backend/src/modules/billing/partnerEconomics.ts`: Diagnostic Center ₸49,900, Medical Laboratory ₸19,900, Dental Laboratory ₸29,900 per billable branch.
- Added a deterministic quote primitive that separates organization activation from active billable branch quantity. An activated branch-priced partner has a one-branch minimum; an inactive organization quotes zero; additional billable branches multiply the published unit price.
- The quote validates branch counts as non-negative safe integers and rejects totals outside the safe KZT integer range. It reports policy version, currency, vertical, unit price, actual and billable branch counts, and monthly total.
- The Finance partner-economics service now derives its persisted minor-unit subscription snapshots from the same KZT price book rather than duplicating numeric tariffs.
- Added unit coverage for all three tariff values, inactive/zero-branch behavior, multi-branch totals, invalid counts and overflow, plus a finance-level assertion that the minor-unit snapshots remain aligned.
- **Boundary:** this is quote/policy centralization only. It does not create invoices, collect payments, change entitlements, calculate proration, apply next-period deactivation/activation, execute refunds or prove bank settlement. The generic subscription/invoice/payment lifecycle must be audited and integrated before branch billing is marked complete. No production/staging database or payment provider was changed; partner cabinets remain subject to their existing PARTIAL release gates.


## Partner branch subscription invoice issuance — 2026-11-23

- Added the canonical Prisma `PartnerBranchSubscriptionInvoice` record and additive migration. Each invoice stores its partner Organization and domain owner, subscription, invoice number, vertical, policy version, billing period, active/billable branch counts, exact branch ID snapshot, KZT unit price, minor-unit total, currency, status and optional payment link.
- Added `issuePartnerBranchSubscriptionInvoice` with a PostgreSQL advisory transaction lock, stable per-period idempotency, immutable invoice snapshots and explicit overlapping-period rejection.
- Vertical resolution is fail-closed: diagnostic centers map to the diagnostic tariff; shared Laboratory records require an explicit medical-analysis or dental-lab subtype. No legacy laboratory is silently assigned a price.
- Invoice issuance requires an active, non-archived and ecosystem-published organization. Dental laboratories additionally require the existing lifecycle, verification, public visibility and legal-ready conditions.
- Added Finance API endpoints to issue an invoice from a platform-finance operator and list invoices within a partner's active organization context. Partner reads require organization-scoped finance/billing read or manage permission; clients cannot provide the tariff, owner or amount.
- Added service tests for explicit vertical resolution, tariff/branch snapshots, one-branch minimum, inactive/verification gates, retry idempotency, overlapping periods and invalid dates. Added the raw migration to isolated E2E database setup and reconciled generated System Map counts for the two new Finance endpoints.
- **Remaining billing lifecycle:** no recurring scheduler, branch effective-date history, proration, platform payment intent/QR, callback settlement, paid/overdue/failed transitions, subscription entitlement gate, retry/dunning, tax invoice/EDS/VAT, credit notes/refunds or bank reconciliation is implemented by this slice. An issued invoice is not a payment and does not grant paid entitlement. These controls must be implemented and verified before partner branch billing is declared complete.
- **Verification boundary:** source changes are on candidate PR #352. Exact-head Quality Gate, RB-034 and full CI/E2E are required; no production/staging migration, payment-provider request, financial movement or main merge was performed.


### Partner branch subscription payment and settlement — 2026-11-23

- Added a distinct `PARTNER_BRANCH_SUBSCRIPTION` revenue source so branch capacity charges are not mixed with clinic CRM SaaS, Marketplace, Academy or transaction commissions.
- The existing authenticated platform-payment route now accepts `partner_branch_subscription_invoice`. It resolves the invoice only inside the caller's active partner Organization, requires organization-scoped `billing.manage` or `finance.manage`, ignores client-supplied seller/owner/vertical metadata, and compares the submitted amount/currency with the immutable invoice snapshot before requesting a platform QR.
- A fixed invoice-specific idempotency key prevents a client from creating multiple payment intents for the same invoice. A transaction lock re-reads the invoice before saving the Payment and moves it to `payment_pending` with the exact Payment ID.
- The shared platform confirmation/Kaspi callback settlement now locks the invoice, verifies its Payment ID, amount and currency, marks the invoice paid, updates the linked PARTNER subscription to active/scheduled/expired for the invoice period, and records revenue in the distinct branch-subscription source within the same settlement transaction.
- Failed/expired provider callbacks and lazy payment expiry release only the invoice hold tied to that exact Payment ID. A stale callback cannot reopen an invoice linked to another or already-settled payment.
- The general refund endpoint explicitly rejects these payments until a governed credit-note, period-adjustment and refund lifecycle exists; the generic goods/services refund ledger is not reused for recurring subscription fees.
- **Implemented candidate, subject to exact-head verification:** hourly idempotent monthly invoice issuance for active, legally activated Diagnostic Center and explicitly typed Laboratory organizations; scoped invoice notifications; platform Finance invoice issuance; partner invoice/Kaspi QR UI; provider-status polling and atomic settlement; prospective branch-status history and month-start billable-quantity snapshots. The scheduler issues invoices and notices only; it does not automatically debit a partner.
- **Remaining / not release-complete:** paid/unpaid/expired entitlement enforcement across every partner API; dunning and automated retry/recovery; proration and credits; refunds/credit notes; VAT/tax invoices and EDS; accounting exports and bank reconciliation; official Kaspi merchant-contract/live-callback acceptance; and approved staging/operator evidence. Branch-history queries fail closed before the recorded baseline. Future-period settlements remain scheduled until their service period begins.
- No production/staging migration, real provider payment, wallet movement, legal signature or main merge was performed. Exact-head CI/E2E, Quality Gate and RB-034 remain the verification gates.


## 2026-12-03 — Public catalogue and tariff disclosure corrections (PR #353)

- Guest access is limited to the exact Academy catalogue root. Personal learning, certificate history, lecturer workspace and AI homework remain authenticated; partner-context IAM checks are unchanged for signed-in users.
- Shop distinguishes an empty public seller catalogue from a search with no matches. It does not inject sample products or unverified supplier inventory.
- Public diagnostic discovery now lists only centers with at least one active selectable study. Directory cards cannot lead into an unbookable empty service list.
- Public commercial terms read their version and effective date from the canonical Partner Economics policy (v1.3, effective 2026-11-27), preventing drift between the economic source and public price disclosure.
- No public orders/bookings were created; only non-personal directory, catalogue and pricing metadata was read. No production/staging data, payments, PHI, secrets or deployment settings were modified.
- These source changes require a full fresh exact-head CI, Quality Gate and RB-034 before merge/release decisions. The product remains NOT READY while RB-029, RB-035 and other release blockers remain open.


## 2026-12-03 — Preview follow-up: bounded public catalog loading and account isolation (PR #353)

- Read-only browser verification on Preview SHA `9018aef`: guest access to `/school` works and private learner/lecturer/AI-homework actions are hidden. Public catalogue APIs still fail in the Preview browser; the external Render API was not modified.
- The same browser inspection found that Shop remained on skeleton placeholders when a public request did not settle. The source patch adds bounded 8-second catalogue reads, independent fallbacks, a real loading-error state and a retry action. A successful empty product list remains a distinct “catalogue is being populated” state.
- Academy personal certificate/profile state and pending AI homework results are cleared on identity changes; an in-flight homework response is discarded after the active account changes.
- Diagnostics discovery filters out centers with no currently active selectable studies on both server and client, and the empty state distinguishes “no published studies” from a failed search.
- The preview still uses the deployed Render API. Do not claim backend public-price or diagnostics changes are live until an authorized backend release is completed. CORS/WebKit/WebSocket verification under RB-031 remains a separate release gate.


## 2026-12-03 — Partner-context Academy refresh and canonical Shop category display (PR #353 follow-up)

- Academy catalogue refresh now keys off the active workspace ID as well as account identity. Switching organizations/branches invalidates previous catalogue and personal-state responses; late AI homework results from a prior active context are discarded.
- Public Shop category records can contain legacy/canonical aliases with the same displayed Russian label but different IDs/slugs (confirmed in the public category endpoint). The storefront groups exact normalized display labels for navigation while retaining every alias ID, slug and label for product matching. No category rows or historical product associations are deleted.
- The Shop category query parameter is now restored on direct links and browser back/forward, so a category deep link survives reload and history navigation.
- Diagnostics empty-state copy distinguishes a true absence of published active studies from a filtered search with no matches.
- The changes are source-only and require fresh exact-head lint, unit, full E2E, role/context, Visual Agent, owner journeys, Quality Gate, RB-034 and Preview verification. Public production/staging resources remain untouched.


## 2026-12-03 — Public diagnostics search request boundary (PR #353 follow-up)

- Public diagnostics discovery no longer sends a request for every keystroke. City/study inputs remain a local draft; the API query is applied only by the explicit `Найти` action or Enter.
- Empty-state copy is based on the last applied filter, not unsent draft text. Reapplying the same filters triggers an explicit refresh.
- Added pure parameter/empty-filter tests for trimmed and URL-encoded Russian city/study values.
- The separate application-status lookup retains its own application ID + phone controls and does not share the discovery search action.
- Candidate source work only; exact-head CI, full browser/role/owner gates and Preview verification are required before merge/release. No reservation or patient data was submitted during browser checks.


## 2026-12-09 — Context/cache security follow-up (PR #355)

1. Verify the new branch-list cache identity helper on the exact PR SHA with unit tests, lint, typecheck, full CI, Quality Gate, RB-034 and READY Preview evidence. Do not reuse results from ancestor commits.
2. Reconcile the exact-HEAD Codex review requested after the cache-key correction. Resolve only concrete P0/P1/P2 findings with regression tests on the existing integration branch.
3. Audit remaining identity-bound client caches for account-switch leakage, especially role-sensitive menus and user/organization-owned views. Treat server authorization and client cache partitioning as separate controls.
4. Continue the route × role × tenant × organization × clinic × branch × session negative matrix (RB-035), partner owner/staff lifecycle and billing/settlement gaps.
5. Keep all work on `feature/medical-lab-role-queues-20261204` / PR #355. No new branches, direct `main` write, force update, staging/production mutation or merge before required evidence is complete.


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


## 2026-12-12 — Clinic + partner acceptance execution order

- Use docs/qa/CLINIC_PARTNER_ACCEPTANCE_MATRIX.md as the single consolidated QA map. Continue to derive access from canonical IAM, scope and resource state; do not introduce parallel role or financial truth.
- First certify the exact current PR #355 HEAD after the settlements touch-target fix, AI StrictMode workspace-thread deduplication, the StrictMode regression and the acceptance-matrix documentation: CI (including full unit/E2E role-context gates), Quality Gate, RB-034, visual artifacts and a READY Preview must belong to that exact SHA.
- If CI identifies a live medical-lab capability request that remains pending, trace its originating document/request lifecycle and AbortSignal behavior. Do not increase the drain timeout, classify a live request as navigation cancellation or relax security assertions to obtain a green run.
- After #355 exact-head verification, complete the clinic workflow suite and the diagnostic-center, medical-lab and dental-lab operational lifecycles with synthetic fixtures. Separately finish supplier return/refund/shipment/payout, Academy lecturer/learner lifecycle, employer hiring lifecycle and each vertical's settlement reconciliation.
- Implement Issue #358's First Value and Partner Value Dashboard only by reusing current domain events, canonical queue/settlement/ledger records and permission-scoped projections. Every KPI needs source, formula, scope, freshness and empty/error states.
- Keep PR #357 separate until its own exact-head CI, role-context, visual and review evidence passes. Do not merge #355 or #357 merely because Quality Gate or a subset of E2E passes.
- Continue to hold release as NOT READY until RB-029, RB-031, RB-033, RB-035, staging/restore, legal/EDS, payment provider, DICOM/PACS/LIS, Android device and operator acceptance are separately evidenced.



## 2026-12-13 — Current execution plan on the single PR #364 line

**Integration discipline**
- Continue only in `drtamirlan911-cell/DentVision1`, branch `feat/supplier-delivery-zone-mainline-20261212`, PR #364 → `main`.
- #355 is already merged and its recovery ref is preserved. #363/#365 stay closed as source/history records; do not reopen them or create duplicate PRs. Do not merge #364 until its current full checks and acceptance gates pass.
- Every new code or documentation commit invalidates the previous exact-head verification. Read CI, Quality Gate, RB-034 and Preview against the current PR SHA only.

**Immediate verification slice**
1. Resolve the E2E login-field contract mismatch without weakening assertions. The login form uses an email input; all affected Playwright helpers now target `input[type="email"]`. Run the full suite, including core, browser UX, mobile, role/context, Visual Agent and business/organization-owner journeys.
2. Inspect E2E artifacts and all failures after the selector fix. A green unit suite is not a substitute for browser, authorization, mobile or visual gates. Preserve request-failure, route-denial and cross-tenant assertions.
3. Re-run Quality Gate, RB-034 and Preview against the final exact PR head. Confirm no workflow is cancelled or skipped due to a prior failed stage, and inspect generated project/system-map counters.
4. Reconcile every remaining release blocker with evidence, owner and status. No blocker is closed by documentation alone.

**Partner product completion order**
1. Diagnostic center: convert accepted clinic-free direct and walk-in bookings into center-owned encounters/worklists; implement study/modality acquisition and signed/versioned report release; complete patient payment/receipt/refund and customer history; preserve branch ownership and clinic-consent isolation.
2. Medical laboratory: complete public test/panel discovery and eligible direct booking; convert direct intake into partner-owned orders; finish specimen chain-of-custody, analysis/QC, independent validation, interpretation and controlled customer result delivery; finish direct payment/receipt/refund and settlement.
3. Dental laboratory: finish external practice/customer identity and history, secure CAD/CAM attachment lifecycle, dispatch/tracking/proof, invoice/tax documents, customer payment/refund and receivable/payout settlement. Keep B2B practices separate from patient and clinic records.
4. Supplier: complete mixed-seller checkout economics, seller proceeds, delivery-fee allocation, DentCash redemption/refunds, returns/disputes, settlement and repeat-order attribution. Do not charge delivery fees that remain PREVIEW_ONLY.
5. Academy and employer: complete independent learner enrollment/payment/entitlement/refund/certificate/payout and vacancy→application→screening→interview→offer flows, with scoped customer and finance data.

**Cross-cutting access and UX**
- Keep organization role and individual permission overrides separate from branch membership and assigned-resource checks. DENY wins; only permissions already held by a grantor may be delegated; sensitive rights require staff.manage.
- Verify each cabinet independently: organization onboarding → team/role → branch → home/queue → record/workflow → persistence/events → customer notification → finance/outcome → audit → mobile.
- Maintain one workspace selector and one desktop section navigation source; compact layouts may retain role-local quick navigation. Recheck desktop, tablet, phone and short-landscape visual evidence.
- Keep direct partner acquisition optional to clinic referral. Every direct-origin record stays under the partner's own tenant/branch and must not fabricate a clinic, patient, doctor or referral.

**Release gates still open**
- RB-029 PHI lifecycle, encryption/key rollout, retention and encrypted backup/restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection; RB-035 complete route × role × tenant × organization × clinic × branch × session × mutation matrix.
- External/legal EDS, live Kaspi/payment acceptance, complete refunds and settlement reconciliation, DICOM/PACS/LIS, physical Android, staging restore, monitoring/incident operations and owner sign-off.
- Keep overall release **NOT READY** until all required evidence belongs to the exact candidate and production acceptance is complete.



## Google Identity Services — production/preview environment acceptance

1. CI intentionally builds/tests without `VITE_GOOGLE_CLIENT_ID`; browser E2E uses password-based authentication. Do not add the variable to GitHub Actions or restore the obsolete CI fail-fast check.
2. Verify the real public Web OAuth Client ID in the DentVision Vercel frontend project's Production and Preview environments.
3. Ensure Google Cloud lists the real production and preview frontend origins as authorized JavaScript origins.
4. Confirm the public client ID matches backend `GOOGLE_CLIENT_ID`; visually verify the official Google button on login and registration and complete a real authorized sign-in/signup test.
5. No OAuth client secret is used in this ID-token flow. Do not invent IDs or weaken backend token verification.

## 2026-12-14 — Current exact implementation checkpoint

Continue on `drtamirlan911-cell/DentVision1`, branch `feat/supplier-delivery-zone-mainline-20261212`, PR #364 only. Do not create another branch/PR, write directly to `main`, or merge until exact-head gates and all release acceptance criteria pass.

- Direct diagnostic-center intake now creates a center-owned encounter/worklist; staff/modality assignment, branch scope, status progression, signed result versioning, append-only corrections with a required reason, renewed delivery proof after correction and server-priced payment initiation exist in code.
- The active work queue must retain direct visits until both the result handoff and payment obligations are closed; payment alone is not a clinical completion criterion.
- Partner employee billing permissions must resolve the active organization’s effective policy: scoped `ALLOW` can grant direct-order payment/refund capability, but explicit `DENY` wins over inherited role access. Keep exact center/lab ownership and active branch checks after resolving the override; no permission override may widen tenant or branch scope. Regression coverage now exists for diagnostic ALLOW/DENY and medical-lab finance capability logic.


- Diagnostic-center direct payment/refund: a finance-scoped QR payment is derived from the immutable booking price. Confirmed direct-booking payments post to the `DIAGNOSTIC_3D` partner-economics ledger. The refund service reverses the exact partner/platform double-entry transaction with idempotency, proportional allocation and payout-hold/balance checks; the center workbench now exposes a reason-required full refund. Partial refunds remain backend-only for this workflow; receipt/fiscal documents, customer-side payment/refund, reschedule/cancellation orchestration and post-refund case reconciliation still need implementation/acceptance.
- Next diagnostic-center slice: close refund/cancellation/chargeback and receipt/fiscal document paths; deliver controlled patient result/history access; connect validated DICOM/PACS acquisition rather than treating modality assignment as image acquisition; add synthetic end-to-end tests for correction races, renewed handoff, payment and branch isolation.
- Then continue the medical-lab public-to-order-to-specimen/QC/validation/customer-result/payment/refund cycle; dental-lab practice history/files/dispatch/invoice/refund/settlement; supplier mixed-seller returns/refunds/settlements; Academy enrollment/refund/certificate/payout; and employer vacancy-to-hire/employee-management lifecycle.
- On every new commit, rerun/read CI (including full unit and browser gates), Quality Gate, RB-034, Vercel Preview and System Map on the exact HEAD. Older SHA results are history, not certification. Keep RB-029/031/033/035 and legal/provider/integration/operator/staging evidence open until separately proven.


## 2026-12-14 — Payment provider uncertainty safety checkpoint

- Direct partner payment workflows must reserve the local payment under the same order/booking row lock used by cancellation before creating the provider intent. No provider call may precede the authoritative order status, branch, price and permission recheck.
- Treat provider timeout or local persistence failure after remote creation as `UNKNOWN`, not as failed/expired. Preserve the idempotency key and pending row, suppress duplicate QR issuance, block confirmation in both production and sandbox until provider reconciliation, and expose a visible operator/customer-facing reconciliation state.
- Never lazily expire unresolved `CREATING`/`UNKNOWN` provider intents because absence of a locally stored provider ID does not prove the provider did not capture funds. Provider reconciliation and webhook replay remain a release blocker.
- For direct medical-lab orders, payable status and every per-test immutable price snapshot are revalidated inside the same row-lock transaction; cancellation is blocked while a pending QR intent exists.


## Active implementation plan — 2026-12-17 (supersedes older PR #364 checkpoint)

**Working target:** `drtamirlan911-cell/DentVision1`, branch `fix/diagnostic-workspace-team-scope-20261216`, PR [#369](https://github.com/drtamirlan911-cell/DentVision1/pull/369). Do not merge until the latest commit SHA has green CI, full E2E, Quality Gate and RB-034, and the actual preview has passed desktop/mobile manual inspection.

1. **Identity and branch resolution:** keep canonical Organization IDs separate from vertical legacy entity IDs; preserve the unique `originalId` resolver and fail closed on ambiguity. Verify both IDs through the branch-directory API.
2. **Partner team authorization:** enforce current organization-scoped roles, effective `staff.read/write/manage`, explicit personal DENY precedence, and `jobs.manage` for employer team mutations. Never infer the active workspace role from a broader global/legacy role.
3. **Branch isolation:** diagnostic center, medical-lab and dental-lab team rosters must be scoped to active memberships in active branches of the authenticated organization. Quality/assigned roles must not widen manager scope.
4. **Owner safety and UI parity:** resolve canonical owners only from organization-scoped PersonRole assignments; show the owner label and hide actions that could remove, re-role or reassign the owner. Ensure controls offered by the UI are accepted by the corresponding API.
5. **Validation:** run the full CI/E2E/quality/RB-034 set against the exact current HEAD; inspect test failures rather than relying on earlier SHA results. Open the current SHA's Vercel preview, check desktop 1440px and mobile 390px, all TeamTab states, branch selection, invite/role/removal dialogs, errors/loading/empty states.
6. **Remaining release gates:** reconcile the outstanding DICOM/PACS/LIS, payment/Kaspi, EDS/legal, Android/device and release-checklist gates recorded elsewhere in this plan. Do not call the product release-ready while any required gate is unverified.

**Preservation:** `main` remains unchanged; preserve `backup/pr355-preserve-20261212` and PR #355. No force-push, no merge, no production deployment as part of this checkpoint.
