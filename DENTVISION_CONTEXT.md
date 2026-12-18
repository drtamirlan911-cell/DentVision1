# Current checkpoint — 2026-12-18 — DentVision1 / PR #369

Canonical repo: `drtamirlan911-cell/DentVision1`. Continue only on PR #369, branch `fix/diagnostic-workspace-team-scope-20261216` → `main`. Main baseline: `c1fd82ac697537e358726b82b05950559dedc6b7`. Source HEAD for this checkpoint: `fb035cf85bc1e2052a30318116f33871fd598987`. PR #369 is OPEN / mergeable / unmerged. PR #355 and #364 are merged; preserve `backup/pr355-preserve-20261212` at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`.

## Delivered mobile correction and exact-head evidence

- Compact mobile shell omits `DentCashHeaderChip` from the top header; wallet access remains in Profile. Desktop and non-compact layouts retain the chip.
- Root cause was measured at 390px: old button x=392, width=44px, while `document.scrollWidth` did not expose the clipping. Visual Agent now asserts visible header buttons/links/role-buttons stay within viewport bounds.
- CI run `50356159707` on source SHA `fb035cf85bc1e2052a30318116f33871fd598987`: frontend lint, backend lint, lint-test/unit/static, Quality Gate and RB-034 all SUCCESS. Core E2E, browser auth, Browser UX and Mobile Design all SUCCESS.
- At the time of this checkpoint, Role & Context was still running. Do not claim the full E2E pipeline passed until Role & Context, Visual Agent, Business Owner, Organization Owner, CLI smoke and final visual validation complete.
- Vercel Preview `dpl_FcjqFub47454mLvFmVRFtmipU9Hw` is READY for exact source SHA `fb035cf85bc1e2052a30318116f33871fd598987`; `/login` returned HTTP 200.
- Mobile Design artifact `17254001613` contains 104 JSON reports: zero non-empty clipping reports and zero viewport-width violations. Representative 390px AI and Diagnostics screenshots were inspected.
- `main` and the #355 recovery ref were verified unchanged. No Production deployment, production/staging database, PHI, live payment or Android APK was touched.

## Dependency security audit — committed lockfiles

CI audit artifact `npm-audit-reports-50356159707`, generated from committed lockfiles at the source SHA above:
- Root: **29 findings** — 1 critical, 14 high, 14 moderate.
- Backend: **10 findings** — 6 high, 4 moderate.

Key findings:
- `vite@5.4.21`: critical GHSA-p4f5-76q4-ffq7 / CVE-2026-140097; Vite 6 fix starts at 6.4.6. Its exploit precondition is an exposed Vite development server. The repository's dev server binds to loopback and CI uses `vite preview`; Production serves a static build. This narrows exposure but does not close the locked dependency finding.
- `dompurify@3.4.16`: GHSA-hrxw-jjj6-2g2j; fixed from 3.5.0, target 3.5.1. Review sanitizer call sites/config.
- `happy-dom@20.10.6`: GHSA-834v-8h66-3h79; fixed at 21.0.4. Test dependency; retain strict untrusted HTML/module boundaries.
- `react-router-dom@7.18.4`: GHSA-2rq8-3rm6-2w8f; fixed at 7.18.5. Advisory targets SSR route-discovery/RSC modes; this is a Vite SPA, but patch locked version.
- Backend `multer@2.4.0`: GHSA-q7qp-rjg7-q26m; fixed at 2.5.0. Inspected upload route uses a synchronous `fileFilter`; its async-filter precondition is not present there. Apply compatible patch.
- Backend `zod@3.25.76` and root transitive `zod@4.4.3`: GHSA-mrhx-c7xc-m3w5; fixed from 4.6.6. Backend v3→v4 is a major migration and requires schema/error-contract tests.
- Prisma workspaces resolve `prisma@6.19.3`, `@prisma/config@6.19.3` and vulnerable `effect@3.21.0` (GHSA-7589-6fvf-x4pw; fixed in Effect 3.22.1). `@prisma/config` pins Effect exactly. Do **not** apply npm's suggested Prisma 6.12.0 downgrade; evaluate a compatible Prisma release or tested Effect override.
- Other transitive findings include `brace-expansion`, `browserslist`, `js-yaml`, `nanoid`, `source-map-js`, `ws` and backend `body-parser`.

No dependency versions or lockfiles were changed in this checkpoint. Remediation must regenerate lockfiles using npm and pass audit, lint, typecheck, Prisma generation, unit and full browser gates on one exact SHA.

## Release decision

**NOT READY.** RB-029 PHI/key/retention/deletion/encrypted backup-restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection/required checks; RB-035 full role × tenant × organization × clinic × branch × assignment × session × mutation matrix; staging restore; Kazakhstan legal/EDS; payment/Kaspi/webhook and fiscal/tax reconciliation; DICOM/PACS/LIS; physical Android; and complete clinic/partner financial and operational lifecycles remain open. Keep PR #369 open and `main` unchanged.

# Current continuation checkpoint — 2026-12-16 (DentVision1 / PR #369)

- Canonical repository: `drtamirlan911-cell/DentVision1`. Continue only on PR **#369**, branch `fix/diagnostic-workspace-team-scope-20261216` → `main`. Main baseline: `c1fd82ac697537e358726b82b05950559dedc6b7`. Source checkpoint before this documentation update: `c1aeb73bc47e4c6178462a1021036d9261348ab0`.
- PR #355 is merged and `backup/pr355-preserve-20261212` remains preserved. PR #364 is merged. PR #367 is stale; do not merge it wholesale. Its narrow platform-owner BI corrections were reviewed and ported to #369.
- Diagnostic-center referral visibility is centralized in `resolveDiagnosticCenterReferralIds`: explicit booking/referral branch links win; otherwise multi-branch legacy referrals require an active assigned operator/radiologist with active membership in the selected branch; single-active-branch legacy fallback is retained; empty allow-lists fail closed. Do not use clinic `Referral.branchId` as the diagnostic-center branch key.
- The referral allow-list covers worklist list/detail, referral catalogue, dashboard counters/recent rows, assignment and equipment changes, direct detail/status/payment, comments, file access/deletion, result sign/amend and cashier collection. Backend authorization also resolves effective individual ALLOW/DENY permissions.
- Team cabinet corrections: employee names now split on arbitrary whitespace, with regression tests; organization-wide branch controls require a canonical owner/admin role plus `staff.write` or `staff.manage`. Branch managers, finance, quality and `PLATFORM_OWNER` do not see controls the server rejects. `SUPERADMIN` remains distinct.
- Deep-link tab bodies mount only when the selected tab is in the current IAM-derived allow-list, preventing a forbidden tab from issuing queries or flashing controls before redirect/fallback. Equipment write buttons use the exact `diagnostics.manage` permission enforced by backend POST/PATCH.
- Platform separation: `PLATFORM_OWNER` may see the aggregate oversight dashboard and govern platform-admin accounts, but is denied clinic BI and Super Admin operational lists/actions. `/bi/network` and `/bi/iin-coverage` now explicitly require `SUPERADMIN`; regression coverage asserts that `PLATFORM_OWNER` cannot cross the Super Admin boundary.
- CI E2E setup applies raw migration `20260911_diagnostic_booking_referral_link` before branch-isolation tests. Branch-switch cache reset is already centralized by `WorkspaceQueryResetBridge`; no duplicate cache patch was added.
- Exact-head checks on source `c1aeb73bc47e4c6178462a1021036d9261348ab0`: CI, Quality Gate and RB-034 were started after the latest test/code commit; at checkpoint time CI was pending/in progress, Quality Gate and RB-034 were running. Previous green results on older commits do not verify this SHA. Vercel reported the daily free deployment build-rate limit; no exact-head visual acceptance is claimed.
- PR #369 remains OPEN / mergeable. `main` is unchanged. Do not merge until the final post-documentation SHA has full CI/E2E, Quality Gate, RB-034, Preview and manual workspace acceptance.
- Release status remains **NOT READY**. RB-029, RB-031, RB-033, RB-035, staging/restore, legal/EDS, payment/Kaspi reconciliation, DICOM/PACS/LIS, Android device acceptance and full partner commercial lifecycles remain independent release gates. No production/staging data, PHI, secrets, payment provider or production deployment was changed.

---

# Current continuation checkpoint — 2026-12-15 (PR #364 exact verification)

- Canonical repository: `drtamirlan911-cell/DentVision1`; continue only on PR **#364**, branch `feat/supplier-delivery-zone-mainline-20261212` → `main`.
- PR source HEAD: `e50926da61b1709960db259f133cc5f90fdbafd2`. Exact CI ran against merge ref `refs/pull/364/merge`, merge candidate `ea0eec13dd4dc6a32d05e0695b1c80936833912c`, based on main `9a60b707f431a69fb8964f8b419cf49c4e80a903`.
- **CI 49358103068: SUCCESS.** Unit suite: 446 files / 4,450 tests passed. Frontend/backend lint, TypeScript, build, Prisma generation, project index, command-center audit and System Map validation passed.
- Project index: 1,765 files, 204 web routes, 1,245 backend routes, 14 roles, 547 test files (including support/API contracts), 66 Android screens.
- **Quality Gate 49358103099: SUCCESS. RB-034 49358103101: SUCCESS. Vercel Preview: SUCCESS.**
- Browser results: core 272 passed / 5 skipped; auth 9 passed; UX 4 passed; Mobile Design 19 passed / 5 skipped; Role/Context 177 passed / 287 intentionally skipped; Visual Agent 147 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and visual release validation passed. The E2E digest recorded zero unique failure signatures.
- Role skips are intentional extra-viewport repetitions. Full route × role authorization runs on desktop 1280; critical responsive paths run on tablet 820 and mobile 390; remaining viewports are covered by Mobile Design and Visual Agent. 27 role contexts have visual captures.
- Executed role runtimes on desktop/mobile/tablet recorded zero console, page, failed-request, HTTP or server errors. Navigation-triggered `/api/ai/history` cancellations are separately recorded as navigation cancellations. Representative partner screenshots and the mobile 390 contact sheet were reviewed; empty-state screens reflect empty synthetic fixtures.
- Public diagnostic status sends the phone in a POST body, not a URL query, and returns only status/date/time, center and study. Patient identity, internal notes and clinical result fields are excluded; regression tests enforce the boundary.
- CI intentionally omits `VITE_GOOGLE_CLIENT_ID`; browser authentication uses password-based E2E. Do not re-add the variable or a dummy ID. Live Google sign-in remains separate Vercel Production/Preview and Google Cloud origin acceptance.
- Latest exact-head npm audit: root 28 findings (15 high, 13 moderate); backend 8 (6 high, 2 moderate). No forced major upgrades or Prisma downgrade. Reachability review and compatible lockfile updates remain open.
- #355 remains merged and `backup/pr355-preserve-20261212` remains preserved. #363/#365 remain closed unmerged. PR #364 is open, mergeable and not merged; `main` is untouched.
- **Release remains NOT READY:** RB-029, RB-031, RB-033, RB-035, staging/restore, provider/Kaspi/payment reconciliation, fiscal/EDS, DICOM/PACS/LIS, Android hardware and full partner commercial settlements remain independent blockers. Any follow-up commit changes the candidate and requires new exact-head verification. No production/staging data, PHI, live payment, secrets, legal signature or deployment settings were changed.
- New generic full/partial refunds are blocked for `order/shop_order` at both API and refund-service levels until platform adjudication maps approved return line items to exact seller/platform sale rows. An exact retry of an already committed refund is replayed by its original idempotency key. Supplier responses remain evidence only; PAY-009/PAY-010 assert 409, preserved paid status and no refund ledger entry for new requests. Shipping policy, commission reversal, chargebacks and settlement remain open.

## Medical-lab direct customer results — 2026-12-13

- Public direct-intake requests receive a random 256-bit customer credential once at creation. Only its SHA-256 hash is persisted in `medical_lab_direct_intakes.statusTokenHash`; the raw credential is returned only in the creation response and displayed once on the public page.
- New customer status/result lookup requires the request ID, the same normalized phone and the secret credential in a POST body, not URL parameters. Legacy requests without a credential retain status-only access and never receive public result access.
- Linked clinic-free `PUBLIC_ONLINE` orders expose result values only after the order is `verified`, has `verifiedAt`, and every test result row has its own verification timestamp. The public projection excludes staff assignments, specimens, barcodes, internal audit events and credential hashes.
- The clinical sequence remains staff identity verification → preparation confirmation → specimen chain of custody → result entry → independent QC → independent validator → customer result handoff.
- Public online payment/receipt and persistent customer account/history remain open; a released lab result is not a payment receipt. Do not mark this vertical commercially complete until those journeys are implemented and tested.
# Current operating state — 2026-12-15

## External dental-lab B2B — 2026-12-13 (quote-to-production implemented / finance and delivery partial)

- PR #364 now supports a verified public catalogue at `/dental-labs/discover` and strict, rate-limited `DIRECT_B2B` quote intake. The public allow-list requires explicit privacy acknowledgement and rejects patient identity, IIN, patient contact and clinical identifiers.
- The lab-owned `DentalLabInquiry` and `DentalLabBusinessCustomer` records are separate from clinic/patient data. External quote access requires request ID, normalized phone and a high-entropy one-time secret; only the credential hash is stored and the secret is not accepted in URL parameters.
- A quoted practice can accept the fixed quote. The server row-locks the inquiry and creates one idempotent standalone `DentalLabDirectOrder` linked to the external customer, lab, optional branch and service. It does not fabricate a clinic, patient, doctor or legacy clinic-bound `LabOrder`.
- The partner workspace has a dedicated branch/role-scoped direct-order queue, technician assignment and audited accepted → production → QC → ready → completed / remake / delayed / cancelled transitions.
- **Commercial data boundary (2026-12-13):** production, QC, coordinator, logistics and finance-only roles must not receive accepted price, payment status, quote note or external-practice contact details through this production queue. PR #364 adds server-side field redaction and UI gating; manager roles retain the commercial view. Exact-head tests are required.
- **Still open:** external-practice authenticated account/history; secure CAD/CAM file exchange; dispatch/tracking/proof for standalone direct orders; invoice/tax documents; customer collection, partial/full refunds, receivable settlement and payout; customer-facing receipts and repeat-order history. A new direct order starts unpaid. This vertical is independent of clinic referrals but is not a fully paid, shipped and settled business lifecycle.

## Academy learner access and purchase refund — 2026-12-13

- Academy owners can suspend or restore a learner's course entitlement from the responsive learner list. The API resolves the enrollment through the active Academy's own course and rejects cross-Academy IDs; a reason of 8–400 characters is required.
- The state transition is transactional and compare-and-set guarded by enrollment, course, learner, previous access status and exact expiry timestamp. It writes an audit event and does not change paid amount, payment state, progress, assessment attempts or certificates.
- A full course refund requires a canonical payment → learner → course → enrollment link, matching paid snapshot and a balanced Finance Core sale. Partial course refunds and refunds of completed/certificate-bearing courses are deliberately rejected pending a separate academic policy.
- A full approved refund reverses the Finance Core ledger, marks the exact enrollment refunded and reverses the corresponding Academy DentCash earn in the same transaction. Available cashback is clawed back from the learner and credited to the original Academy/Lecturer/Platform funder; already-spent value becomes a pending clawback obligation, never a negative wallet balance; pending earn is reversed without wallet movement.
- Regression coverage exists in `academyEnrollmentAccess.test.ts`, `refund.service.test.ts` and `e2e/tests/academy.spec.ts`. Overall Business Owner (11) and Organization Owner Lifecycle (8) browser gates passed on the current PR merge candidate; these aggregate gates do not certify provider-backed Academy collection, lecturer payout or the still-open post-completion/certificate refund policy.

## Integration and release checkpoint — 2026-12-15

- Continue only on PR #364. Source HEAD `e50926da61b1709960db259f133cc5f90fdbafd2`; merge candidate `ea0eec13dd4dc6a32d05e0695b1c80936833912c`.
- CI 49358103068, Quality Gate 49358103099, RB-034 49358103101 and Vercel Preview passed. 4,450 unit tests and every configured browser gate passed.
- CI intentionally omits Google OAuth credentials; browser tests use password-based E2E. Live Google OAuth remains separate Vercel Production/Preview acceptance.
- Dependency audit and RB-029/031/033/035, legal/payment/fiscal acceptance, PACS/LIS, Android, staging restore and complete partner settlement remain open. Release is NOT READY.
- #355 remains merged with its recovery ref preserved; #363/#365 remain closed unmerged. PR #364 is the only active integration line; main is not modified.

## Medical laboratory independent reception intake — 2026-12-12
## Medical laboratory independent reception intake — 2026-12-12

- Added a partner-owned `WALK_IN` enquiry flow to the existing medical-lab workspace. It is scoped to the active laboratory organization and branch; owners/admins see the organization, managers/reception see their active branch.
- Intake uses the active `LaboratoryTest` catalogue and stores a test-name and price snapshot, customer contact, source, privacy-notice timestamp and staff actor. Status changes are serialized and audited; event/audit payloads omit customer contact fields.
- The enquiry is deliberately separate from `medical_lab_orders` and never creates a fake clinic, clinic patient, doctor or referral. It is not permission to perform an analysis. Clinical order conversion, eligibility/prescription rules, specimens, QC, independent validation, result release, payment and direct customer history remain OPEN.
- Migration is additive and included in the E2E database setup. No production/staging database, PHI, payment, or deployment settings were modified.




## Exact-head verification checkpoint — 2026-12-12 (single integration line)

- **Canonical target:** `drtamirlan911-cell/DentVision1`, target branch `main`. Continue only on PR **#364**, branch `feat/supplier-delivery-zone-mainline-20261212`. Verified source head before this documentation-only reconciliation: `6525141edd1f3cc07ac6aeca732074ec983edad5`; PR has 66 commits and 31 changed files (+1,487 / -132). No new feature or documentation branch is to be created.
- **Consolidation state:** #355 is merged into main; its recovery ref `backup/pr355-preserve-20261212` remains at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`. #363 and #365 are closed unmerged, with their auth/context and project-control content represented in #364. #361 is closed unmerged; its 15 changed paths were compared with #364 and its supplier-zone, seller-ownership, delivery-preview, UI and navigation changes are represented in the single candidate. #357 is closed unmerged; its reviewed economics/security changes are present on main. #351 is closed unmerged; selected Jarvis/product-knowledge and partner-workspace source files are present on main (including productKnowledge, partnerWorkspaceTools, educationWorkspaceTools and employerWorkspaceTools). Do not merge any historical branch wholesale.
- **Exact-head CI evidence on `6525141edd1f3cc07ac6aeca732074ec983edad5`:** CI run `48982816030` succeeded across E2E, backend lint, frontend lint and lint-test. E2E steps succeeded for the core suite, browser UX, mobile design, Role & Context design, Visual Agent, business-owner journeys, organization-owner lifecycle, Playwright CLI browser smoke and visual-evidence validation. Quality Gate run `48982816087` succeeded. RB-034 Context Diagnostic run `48982816034` succeeded. These results certify this source head only; any later commit requires fresh exact-head checks.
- **Preview / governance:** the GitHub combined status contains a Vercel failure whose target identifies a build-rate-limit/plan limit. This is not a passing Preview: deployment preview evidence remains unavailable. The current main branch metadata reports branch protection disabled (`protected=false`, required checks enforcement off); RB-033 remains open and must be addressed in repository settings.
- **Release decision: NOT READY.** Green CI/QG/RB-034 on this PR do not equal release certification. RB-029 PHI lifecycle/key rollout/retention/restore, RB-031 WebKit/CORS/WebSocket, RB-033 branch protection, RB-035 complete route × role × tenant × organization × clinic × branch × session × mutation evidence, supplier multi-seller checkout price snapshots/refunds/settlement, legal/EDS, provider acceptance, DICOM/PACS/LIS, Android, staging/restore and full clinic/partner vertical acceptance remain open or partial.
- **Supplier checkout safety:** delivery zones remain a buyer preview only. Do not add their amounts to checkout until delivery is allocated per supplier, recomputed server-side, stored as immutable order-price snapshots, and covered by refund and settlement reconciliation.
- **Safety boundary:** main and the #355 recovery ref are untouched by this checkpoint. No production/staging data, PHI, credentials, payment provider, legal signatures or deployment settings were changed.


---

## Partner business-independence requirement — 2026-12-12

DentVision partners must own their customer acquisition and operating channels. Clinics are one demand source, not the only source. Diagnostic centers and medical laboratories need eligible direct patient bookings and reception walk-in journeys; dental laboratories need independent B2B practice onboarding/case intake; suppliers, academies and employers need their own buyer, learner and candidate funnels. No fake clinic or doctor may be created to satisfy legacy foreign keys. See Master Spec §23.1, the QA acceptance matrix and P1 release blocker.

## Diagnostic center direct-intake slice — 2026-12-12

- The existing public booking and booking/referral bridge routers were not mounted in `app.ts`. PR #364 now mounts both under `/api/public`; app-level tests guard against another silent 404 regression.
- Public booking records now carry `PUBLIC_ONLINE`; partner-side reception intake creates a center-owned `DiagnosticBooking` with `WALK_IN`, the authenticated staff actor and a timestamp proving the patient was notified about contact-data processing.
- The center workspace has a direct walk-in form backed by the center's own active service catalogue. Its write requires the exact active diagnostic-center context and a diagnostic owner/admin/manager/operator/reception role with `diagnostics.write` (or a narrow legacy role during IAM migration).
- This is an intake/booking milestone only. It does not yet create the center-owned clinical encounter/worklist, imaging acquisition, signed result, payment/receipt or complete patient history. Diagnostic center remains PARTIAL; medical-lab direct order and dental-lab external B2B intake remain OPEN.

## Diagnostic center branch isolation — 2026-12-12

- Direct and clinic-originated diagnostic bookings belong to the diagnostic center and may carry an optional canonical Organization Branch.
- Organization owners/admins retain center-wide queue access. Managers/operators/reception require the authenticated active branch membership and are restricted to that branch for inbox, counts, status changes and referral linking.
- The branch resolver validates exact active Organization scope and active Branch membership. A generic Person row or a stale membership is not authorization proof.
- Public online booking uses the unique default or sole active branch. Multi-branch centers without an unambiguous default are rejected instead of silently assigning a patient to a random site.
- Historical bookings are assigned to a branch only where the default/sole active branch is unambiguous. Both `PUBLIC_ONLINE` and `WALK_IN` now require a visible privacy acknowledgement and persist its timestamp. Full center-owned clinical encounter, study/report, payment/refund and history lifecycle remains open.

## Unified integration checkpoint — 2026-12-12 (single review PR)

- **Single integration PR:** #364 → `main`, carried by `feat/supplier-delivery-zone-mainline-20261212`. The consolidated candidate contains the supplier delivery-zone and seller-safe multi-supplier fulfillment work, the authentication/context corrections from former PR #363, and the project-control documentation reconciliation from former PR #365.
- **Consolidated source inputs:** #363 head `0ad5904a2e6646a3c99dadee66e06387b197925c`; #364 supplier candidate before consolidation `352a15be3a3560823622e2c227fef4743c6650ba`; #365 documentation candidate `567d5ce55d0d479f81f56a0db0e05626ca98c55a`. Their original branches are preserved for traceability; #363 and #365 are no longer separate merge targets once their content is represented here.
- **Authentication scope included:** login email is trimmed and lowercased before login-attempt accounting and user lookup; Super Admin login without an explicit clinic starts in a cleared/global context; session rotation on clinic switch remains transactional and scoped to the current session. The matching source-contract test is included.
- **Supplier scope included:** active supplier delivery zones, role-scoped management, audit logging, inactive-zone exclusion, seller-line ownership, multi-supplier delivery completion, historic seller visibility and retry-safe cashback/restock handling. The selected zone remains a preview only; checkout must not charge it until per-supplier delivery allocation and immutable server-side price snapshots are implemented.
- **Documentation scope included:** current project context, execution log/plan, release blockers, system audit and clinic/partner acceptance matrix are reconciled in this same candidate. Earlier dated checkpoints remain historical; this checkpoint supersedes their stale active-branch descriptions.
- **Exact-head verification before consolidation:** on #364 head `352a15be3a3560823622e2c227fef4743c6650ba`, CI `48981810261` was in progress; Quality Gate `48981810264` and RB-034 `48981810241` succeeded. These results do not certify the new consolidated head; all required checks must rerun on the resulting SHA.
- **Release state: NOT READY.** Main's Role & Context E2E baseline remains a known failure; RB-029, RB-031, RB-033, RB-035, provider/legal/EDS, DICOM/PACS/LIS, Android, staging/restore and full clinic/partner lifecycle acceptance remain open or partial. Do not weaken gates or infer release readiness.
- **Preservation:** PR #355 and `backup/pr355-preserve-20261212` remain untouched. No direct main write, force-push, history rewrite, production data, PHI, secrets, live payments, legal signatures or deployment changes.

---

## Canonical continuation checkpoint — 2026-12-12 (post-#355 integration reconciliation)

- **Canonical repository / branch:** `drtamirlan911-cell/DentVision1` / `main`. Main source checkpoint at audit start: `9a60b707f431a69fb8964f8b419cf49c4e80a903` (includes PR #355 and subsequent PR #362). Documentation reconciliation is being prepared on `chore/reconcile-project-state-20261212`; functional work remains on its own reviewed PR branches. No direct main write, force-push or history rewrite.
- **PR #355 is MERGED, not open.** Its exact head `82db6a9cd3852cd253b1386b88d8828778a8e4ed` was merged to main as `f8820e5802d31c67df52327965a853a1cf96d087` on 2026-12-12. It contributed 193 changed files and +11,495 lines. PR #356's compatible navigation/IAM changes were included in that integration. The preserved recovery ref `backup/pr355-preserve-20261212` remains at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`; do not delete or rewrite it. Historical statements below describing #355 as unmerged refer to their original checkpoint date and are superseded by this section.
- **Open functional PRs:** #364 supplier delivery-zone management (candidate branch `feat/supplier-delivery-zone-mainline-20261212`; latest functional edits are being rechecked on a new exact head); #363 email case-normalization/auth context fix (head `0ad5904a2e6646a3c99dadee66e06387b197925c`); #361 supplier delivery-zone implementation (head `dc2bdf45c28cef7c436d297d031ce9e10f474d57`, based on stale main `dfb7b683...`). PR #357 has been CLOSED as superseded by current main after all ten changed paths were compared; its branch/commits were preserved, not deleted. PR #351 remains OPEN/DRAFT and preserved; do not merge its stale branch wholesale.
- **Supplier consolidation:** #364 is the current delivery-zone UI/catalog integration line. Confirmed compatible security/lifecycle changes from #361 have been selectively carried into #364: persisted order-line seller ownership, fail-closed shipment authorization, multi-supplier delivery completion, mixed legacy/new order-line fallback, historical seller-scoped order history, and route-scoped return contracts. The old #361 branch remains preserved pending a full unique-diff review; do not claim every #361 change was merged or close it yet.
- **Latest #364 implementation changes:** exact-heading selector correction; seller-line ownership/multi-supplier completion; mixed old/new order line fallback; historical supplier order visibility; route-scoped returns tests; normalized city matching for all delivery quote endpoints; explicit nullable delivery tariff state in Shop UI. Latest audited head `adae5c12a4f8a50e298286c43a871b52eca6ddc8`; CI `48980315259` is queued, RB-034 `48980315209` and Quality Gate `48980315232` are in progress. The latest code makes the historic `Order.supplierId` exclusive for legacy lines without seller snapshots, preventing a new catalogue owner from claiming old orders. Previous successful checks on parent SHA `5cb6a13...` do not certify this latest head.
- **#363 verification:** Quality Gate runs `48977445084` and `48977441613` succeeded on head `0ad5904...`; full CI `48977445025` remains in progress in `Run role and context design release gate` (all lint and earlier E2E/browser/mobile stages succeeded). Started 2026-12-12T13:02:45Z; investigate if it does not conclude. The auth contract asserts explicit Super Admin/global context clearing and transactional rotation of only the current session.
- **Known red baseline:** main exact-head CI run `48949517420` failed the Role & Context E2E gate although main Quality Gates passed. Diagnostics include unsettled live API/lazy-chunk requests on cashier, clinic schedule/lab, supplier and employer journeys, plus supplier-manager `/api/auth/me` and `/api/auth/refresh` 401s. Do not increase request-drain timeout, suppress those requests, weaken role/deny assertions or mark E2E ready without root-cause evidence. This remains release-blocking.
- **#357 / #361 status:** #357 was closed as superseded after all ten changed paths were reviewed against current main: shared partner economics/800 bps, legal onboarding/backfill, partner API access boundary, explicit finance-domain allow-list, regression tests, navigation-cancellation helper and finance UI are already present in main; main E2E files contain newer versions while retaining the helper behavior. The PR branch remains preserved. #361 remains open for traceability while its unique supplier UI/API differences are reviewed against #364; do not merge both overlapping supplier implementations.
- **Economic source of truth:** `docs/business/DENTVISION_PARTNER_ECONOMICS.md` v1.3 defines Marketplace supplier standard take-rate 8%, high-volume 6%, strategic 4–5%. PR #357 implements the standard 800 bps value through a shared policy constant and non-destructive backfill; keep it consistent with this policy and preserve historic settlements.
- **Release state: NOT READY.** RB-029 PHI lifecycle/key rollout/retention/restore, RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection proof, RB-035 complete route × role × tenant × organization × clinic × branch × session × mutation evidence, staging restore, legal/EDS, payment-provider acceptance, DICOM/PACS/LIS, Android device acceptance, supplier/Marketplace multi-supplier checkout pricing/settlement and full vertical lifecycle/operator acceptance remain open or partial.
- **Safety boundary:** no production/staging database, PHI, live payment, provider secret/key, legal signature or deployment was accessed or changed in this reconciliation. Changes described here are repository code/tests/docs on review branches only.
- **Execution rule:** inspect → implement → test → verify exact SHA → reconcile docs → merge only after required checks/review. Preserve branches and historical evidence; never treat QG/RB-034 or ancestor-SHA success as full release certification.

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
## Continuation checkpoint — 2026-12-02 (deterministic CRM visual evidence)

- Continue on PR #353 / `integrate/jarvis-product-knowledge-20261125`; no new branch, merge to main, force push, or production/staging writes.
- Mobile design gate now selects `E2E Clinic A` through the workspace switcher and verifies the seeded patient + appointment render before visual snapshots. This avoids capturing a different, empty clinic membership for the owner test account.
- E2E seed now assigns `Appointment.branchId` to the same active default branch as the seeded patient, for both upsert update and create paths.
- Previous parent: `01aa386c364f1a598cdf48563baaaf0fa2239f4b`. Core E2E, browser UX, mobile layout, Quality Gate and RB-034 passed; role/context gate was still running. The new head must have its own exact-SHA checks.
- RB-035 remains open for route × role × tenant × organization × clinic × branch × session allow/deny and mutation/lifecycle evidence. Vite entry bundle warning remains an independent performance follow-up.

---

## Continuation checkpoint — 2026-12-02 (canonical IAM role parity, PR #353)

- Canonical repo: `drtamirlan911-cell/DentVision1`; continue only on PR #353 / `integrate/jarvis-product-knowledge-20261125`; main baseline `88ac207cefad1ba42e3b272b3e4a868662eb91bb`; do not merge or create parallel branches. PR #351 remains OPEN/DRAFT and is not a wholesale target.
- Reviewed parent before this patch: `55d2797e2196b73bf3e5972494cb9caa20f1d3c3`. PR #353 has 49 role identities in role-design (27 base + 22 specialist) and 49 matching Visual Agent identities at desktop/tablet/mobile.
- Added an E2E parity guard linking `CLINIC_ROLE_DEFINITIONS` and `PARTNER_ROLE_DEFINITIONS` to the browser role identities. It asserts 8 clinic + 28 partner definitions and checks all 36 canonical roles in both browser matrices; the medical-lab technician profile uses the explicit `medical-lab-tech` alias.
- This resolves the previous mismatch in role-profile enumeration, not RB-035 authorization certification. Full route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix remains OPEN; specialist live mutations and complete partner lifecycles remain partial.
- Exact-head parent status: CI run 6624 CANCELLED; Quality Gate 11259 SUCCESS; RB-034 1650 SUCCESS; Vercel commit status SUCCESS. This patch changes the head; re-check all gates on the resulting SHA. Do not use prior results as exact-head evidence.
- Continue with Inspect → implement → test → verify → document. No staging/production DB, PHI, secrets/keys, real payments, legal signature or deployment writes.

---

## Continuation checkpoint — 2026-11-30 (RB-029 / RB-035 source remediation, PR #353)

- **Canonical repository:** `drtamirlan911-cell/DentVision1`. Continue only on the existing PR [#353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, base `main` at `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. PR remains OPEN / not merged. PR #351 remains OPEN/DRAFT and is not a wholesale merge target.
- **Normative requirements:** `docs/DENTVISION_MASTER_SPEC.md` v5.0; `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`; this RB-029 inventory; `docs/RELEASE_BLOCKERS.md`; `docs/SYSTEM_AUDIT.md`. Continue Inspect → implement → test → verify → document. Do not create parallel branches or merge to main.
- **Source HEAD before this documentation commit:** `87c3c5db2c741d8a543f34c9c3b48e8a735c9b74`. PR #353 exact-head CI and RB-034 were in progress / queued when this checkpoint was prepared. No result from an earlier SHA certifies this source or the following documentation commit. Vercel READY Preview has not been established for this SHA.
- **RB-029 — versioned field encryption added in source:** `dentvision-backend/src/lib/fieldEncryption.ts` now supports AES-256-GCM V2 ciphertext carrying a key ID and authenticated metadata. `ENCRYPTION_KEYRING_JSON` and `ENCRYPTION_ACTIVE_KEY_ID` define versioned keys; V2 writes are disabled until `ENCRYPTION_V2_WRITE_ENABLED=true` and the explicit `ENCRYPTION_V2_READERS_DEPLOYED=I_HAVE_DEPLOYED_ALL_V2_READERS` acknowledgement is set. Legacy ciphertext remains readable through the legacy key and optional `ENCRYPTION_LEGACY_KEYRING_JSON`. Unknown key IDs, malformed envelopes and authentication failures fail closed.
- **RB-029 — guarded re-encryption tooling:** `phi.ts` exposes version inspection and re-encryption helpers for structured `Patient.medicalHistory` and encrypted scalar fields. `prisma/backfill-medical-history.ts` remains dry-run by default; optional `--rotate-keys` requires the V2 reader gate, keyring and active key ID. Its preflight counts structured history, legacy scalar ciphertext, null/unsupported roots and IIN plaintext/ciphertext. The apply path is target-bound, batch-limited, compares the original row value before each update, validates round-trips, and now re-encrypts both history ciphertext and `Patient.iin` ciphertext.
- **IIN blind-index boundary:** `Patient.iinHash` is an HMAC derived from the stable legacy `ENCRYPTION_KEY`. This source change rotates only the encrypted `iin` field using the separate V2 keyring and deliberately leaves `iinHash` unchanged. Do not rotate `ENCRYPTION_KEY` or reindex `iinHash` until a separately designed dual-read/versioned blind-index migration is implemented and tested.
- **RB-029 — encrypted backup export:** the backup download now uses a client-side `DentVision.EncryptedBackup` envelope (AES-256-GCM, PBKDF2-SHA-256, 600,000 iterations, fresh salt and IV). The passphrase stays in the browser and is never sent to the API. The UI requires export confirmation before it fetches the backup and a matching passphrase of at least 16 characters before download. This protects the saved file; it does not prove that every database field is encrypted at rest.
- **RB-029 — server backup scope:** `POST /api/audit/backup` requires `backup.read` in addition to the audit router boundary. Non-platform users are rebound to their authenticated active clinic and re-authorized through canonical organization/branch IAM; exports include only active allowed branches and records linked to their authorized patients, plus explicitly scoped branchless legacy rows. A manifest reports per-record-type exclusions and warnings. The UI warns when the export is incomplete. Super Admin retains an explicit selected-clinic path.
- **RB-029 — AI thread deletion:** the earlier inventory note claiming there was no server DELETE route is superseded. Current source has authenticated `DELETE /api/ai/threads/:threadId`; the transaction deletes only the session matching the authenticated user and active workspace scope, cascades its `AIMessage` children, then creates a replacement session. Foreign/missing threads return 404. Store tests verify the client switches to the replacement ID only after server confirmation; route and lifecycle contract tests are now explicit.
- **RB-035 — session and branch context:** auth middleware calls shared `hasActiveSession(sessionId,userId)` for every non-guest authenticated request and fails closed on missing, expired, revoked or unverifiable sessions. Active organization/branch roles continue to be derived from IAM/PersonRole/BranchMember and active branch records, not merely JWT arrays. Existing tests cover canonical role mapping, branch allow-lists, archived organizations/branches, revoked roles, stale async switches and tenant mismatches.
- **Verification boundary:** the latest source SHA did not yet have completed exact-head CI / Quality Gate / RB-034 evidence when this checkpoint was prepared. Run all exact-head checks again after this documentation commit. No older green SHA, static test, source review or prior deployment can substitute.
- **Still OPEN / NOT READY:** RB-029 historical Patient/IIN/AI derivative PHI counts and staging reconciliation; approved key deployment and V2-reader rollout; actual dry-run and backfill; legacy worker drain; versioned blind-index strategy; retention/export/deletion across AI Memory, transcript copies, audit/log/cache/provider derivatives; verified restore rehearsal and rollback; exception-ledger and operator approvals; full downstream-consumer/serializer sweep. RB-035 still needs the complete patient/clinical/billing route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix, including archive-history access policy. D1/D2 staging/restore, RB-031 WebKit/CORS/WebSocket, RB-033 branch protection, legal/EDS, Kaspi provider, Android device acceptance, DICOM/PACS/LIS, D10 settlement, partner/Marketplace/Academy/Community/employer workflows, public discovery, and clinical/mobile odontogram acceptance also remain open or partial.
- **No data operation performed:** no production/staging database was queried or changed by this work; no historical PHI was counted/backfilled, no production or staging key was configured/rotated, no restore rehearsal was executed, and no payment provider, legal signature or production deployment was touched. Release remains **NOT READY**.

---

## Continuation checkpoint — 2026-11-29 (global platform-role cabinet return fix, PR #353)

- **Canonical repository:** `drtamirlan911-cell/DentVision1`. Continue on the existing PR [#353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`; do not create another branch or merge to `main`. Main baseline remains `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. PR #351 remains OPEN/DRAFT and is not a wholesale merge target.
- **Normative contract:** `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`. Every user must land in the correct personal or organization workspace; organization membership is not an instruction to create a clinic or replace a platform role.
- **Audit origin:** the 2026-11-29 audit classified the release NOT READY and recorded 25 failed role/context scenarios on an earlier PR #353 SHA. The most visible groups were the Jobs page heading compressed by its action row, Super Admin tablet statistics overflowing, and patient/student accounts being prompted to attach a clinic workspace. Those historical failures must not be carried forward as current results.
- **Existing source remediation:** the candidate now uses a wrapping, width-bounded Jobs action group; the Super Admin dashboard uses later responsive grid breakpoints and wrapping stat values; patient and student context cards open their own personal destinations. The exact SHA `e7fb325f8abada2f695b8c339809aa6c2d9de78b` passed CI [46277879563](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/46277879563), Quality Gate [46277879584](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/46277879584) and RB-034 [46277879561](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/46277879561). Its E2E evidence: core 263 passed / 5 skipped; Browser UX 4 passed; Mobile Design 16 passed; Role & Context 148 passed / 28 skipped; Visual Agent 48 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and Visual Release Gate passed. These are results for `e7fb325`, not the current code or documentation head.
- **Visual finding from that run:** the Super Admin tablet screenshot showed six responsive statistics without clipped MRR text at 820px. The same role and support screenshots exposed a separate issue: both global platform roles still saw “Подключить рабочий контекст”. This was not caught by the earlier patient/student tests.
- **New source fix:** `EcosystemContextCard` now maps `superadmin` to `/admin` and `support` to `/help?view=queue`; those personal/platform destinations take priority when there is no active organization, even if organization memberships are present. The “Подключить рабочий контекст” action is not shown for these roles. Two regression tests cover the platform destinations; the Super Admin test includes multiple memberships and verifies that the organization switcher is not opened.
- **Workspace-switch boundary:** the selector still performs the authenticated server-side `switchWorkspace` before navigation. The Auth store refreshes IAM context, role, permissions and branch; `dentvision:workspace-switched` resets the shared React Query cache and AI state. Existing tests cover stale overlapping switches, branch propagation and context-change events. No new authorization path was added.
- **Current source checkpoint before this documentation commit:** `3111683cdee829204954c98c740de9eff97e92df`. PR #353 is OPEN / not merged. Exact-head CI, Quality Gate and RB-034 results for this SHA were not yet available when this checkpoint was written. The Vercel status is PENDING; it is not a READY Preview and cannot certify the branch.
- **Visual scope limitation:** the available role artifact does not constitute full dynamic workspace coverage for newly created supplier, academy, lecturer and employer organizations. Partner-specific visual and workflow acceptance remains open.
- **Release remains NOT READY.** RB-029 P0 historical PHI lifecycle/key/backup-restore evidence, RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection evidence, RB-035 complete route × role × tenant × branch × session matrix, D1/D2 staging/restore, legal/EDS, official Kaspi provider, physical Android, DICOM/PACS/LIS, D10 settlement, partner workflows, Academy/Community, employer lifecycle, public discovery and clinical/mobile odontogram acceptance remain open or partial.
- No production/staging database, historical PHI, secrets/keys, payment provider, legal signature or production deployment was accessed or modified. The documentation commit changes the PR head; all required gates and Preview must be checked again on the final post-documentation SHA.

---

## Earlier continuation checkpoint — 2026-11-29 (first-run and role-guidance baseline)

- Canonical repository: `drtamirlan911-cell/DentVision1`; active candidate PR #353, branch `integrate/jarvis-product-knowledge-20261125`. Keep the PR open until exact-head CI and visual checks finish.
- First-run shell: authenticated users now complete the intro and reveal the desktop sidebar immediately when leaving AI home for a real workspace. The 15-second fallback is stable and does not restart on route changes; store completion reveals the sidebar atomically.
- AI starter prompts are resolved using the active organization scope and role: clinic doctor/assistant/owner/finance; diagnostic center owner/operator/specialist/finance; medical and dental laboratory owner/technician/QC/finance; supplier owner/staff; lecturer, academy, employer, patient and student.
- Mobile workspace shortcut labels identify the active destination (clinic, diagnostic center, medical/dental laboratory, supplier, lecturer, academy or employer) instead of showing the generic word “Кабинет” for every partner.
- Settings are scoped to the selected clinic context and its permissions. Clinic-only controls are hidden outside that context; the read-only service inventory is visible only to clinic managers with clinic settings access.
- Diagnostic-center daily queue/referral/booking tabs stay primary. Other role-authorized tabs are reachable through “Дополнительно”; active secondary tabs and query-driven section selection remain supported. Diagnostic-center and medical-lab role guidance is compact by default, with all three steps available on demand.
- Regression tests added for first-run route completion, role-aware AI prompts and mobile cabinet labels. Exact-head CI and visual evidence remain required before acceptance.
- Static visual fixtures still do not cover dynamically-created supplier, academy, lecturer and employer organization workspaces. No full role visual coverage is claimed for those dynamic contexts.
- Release remains **NOT READY**. This UX patch does not close separate P0 privacy/data lifecycle, legal/EDS, staging/restore, payment-provider, partner workflow, mobile-device or operational acceptance blockers.

---

## Continuation checkpoint — 2026-11-27 (PR #353 cabinet UX and navigation remediation)

- Canonical repository: `drtamirlan911-cell/DentVision1`; normative product contract: `docs/DENTVISION_MASTER_SPEC.md` v5.0 and `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`.
- Active candidate remains PR [#353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`. This remains an integration candidate; do not merge before all required exact-head checks and review gates pass. No changes were made directly to `main`.
- Cabinet navigation now pins the active workspace shortcut, exposes separate role/domain navigation for clinic, diagnostics, medical/dental laboratories, supplier, lecturer, Academy and employer, and supports URL-backed section links. Query-tab highlighting no longer marks the base tab active while a different tab is open.
- Multi-organization sidebar context is fail-closed: a stale profile organization claim is not used to manufacture an active-cabinet link when IAM returns multiple workspaces but no active selection. The context card opens the existing workspace selector, which switches through the authenticated workspace flow.
- Employee-first entry guidance was added for clinic scheduling, medical/dental laboratories and lecturer workspace. Dental-lab navigation and page tabs now share the same canonical/legacy role capability resolver; medical-lab finance staff default back to Finance.
- Regression tests cover navigation helpers, staff-role visibility, multi-org fallback and laboratory scope resolution.
- **Verification caution:** an intermediate exact-head CI exposed two missing imports, both corrected afterward. CI, Quality Gate and RB-034 must be read again from the current PR head after this checkpoint commit. Previous SHA results do not certify this checkpoint.
- Preview is not certified unless its deployment/status belongs to the exact current SHA. Release remains NOT READY because independent P0 privacy, staging/restore, legal/EDS, payment-provider, partner lifecycle, mobile and operator-acceptance gates remain open.

---

## Continuation checkpoint — 2026-11-26 (PR #352 merged; PR #353 exact-head verification)

- **Canonical repository:** `drtamirlan911-cell/DentVision1`; normative product contract remains `docs/DENTVISION_MASTER_SPEC.md` v5.0. Follow `docs/README_SESSION_BOOTSTRAP.md` and `DENTVISION_OPERATING_DIRECTIVE.md` for the document hierarchy and Inspect → implement → test → fix → verify → document loop.
- **Main baseline:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. PR #352 is merged into main at this SHA. This supersedes the older November 19/22 checkpoints below.
- **Current integration candidate:** PR [#353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, verified code HEAD `96ef732508d3097ef0466018aa4831b129a4e895`. At the time of this audit it is 100 commits ahead of main, 0 behind, 126 changed files, and GitHub reports `mergeable=true`. It has **not** been merged.
- **PR #351 remains OPEN / DRAFT** and its original branch is not a safe wholesale merge target. PR #353 was built as an integration candidate after #352, carrying non-overlapping Jarvis/product-knowledge changes and additive branch-scope / AI Employee migrations while preserving the already-merged #352 implementation. Do not merge #351 independently over #352.
- **Exact code-HEAD GitHub checks on `96ef732508d3097ef0466018aa4831b129a4e895`:**
  - CI run [45626319064](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/45626319064): E2E, frontend lint, backend lint and lint-test jobs all SUCCESS.
  - E2E detail: core 262 passed / 5 skipped; Browser UX 4 passed; Mobile Design 16 passed; Role/Context 147 passed / 28 skipped; Visual Agent 48 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and Visual Release Gate passed. Skips remain skips, not passes.
  - Quality Gate [45626319150](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/45626319150): SUCCESS.
  - RB-034 Context Diagnostic [45626319094](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/45626319094): SUCCESS.
  - All PR #353 review threads are resolved; there are 0 unresolved threads. The two P1 test findings were already corrected in the candidate and exact-head CI passed.
- **Vercel Preview is NOT verified for `96ef732508d3097ef0466018aa4831b129a4e895`.** GitHub combined status points to the Vercel build-rate-limit gate. Vercel lookup returned no deployment for this SHA. The latest `READY` preview found on this branch belongs to earlier commit `8133e87f0d5b69de4d1e8104157c7127122dcf31`; it cannot certify the current code. Do not describe Preview as green or use an older deployment as current evidence.
- **Candidate implementation boundary:** PR #353 adds local documentation-only lexical Product Knowledge retrieval (no external embedding of conversational text), capability-aware model routing with fail-closed image/vision selection, DB/IAM-derived access context, branch-aware clinic operations, and bounded read-only workspace overviews for diagnostic centers, medical and dental laboratories, suppliers, lecturers, students and employers. These workspace tools return operational/minimized projections; they do not grant write access or expose patient clinical details through their new queue projections.
- **AI Employee boundary:** `aiEmployeeTaskScope.ts` is a server-resolved prerequisite, not activation of a new cross-partner task queue. The existing durable task ledger remains clinic-only until schema, events, approval, audit and UI contracts are migrated together. Task payload/result/error persistence is minimized; do not claim partner task orchestration is complete.
- **Database boundary:** the new branch-scope migrations were executed only in the isolated GitHub Actions E2E database. No staging/production database, historical PHI, key/secret, payment provider, legal signature or production deployment was accessed or modified.
- **Release state remains NOT READY.** RB-029 stays P0/OPEN for historical PHI inventory and lifecycle evidence, legacy-worker drain, key lifecycle, retention/export/deletion, encrypted derived copies, backup/restore, rollback and approved staging reconciliation. RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection evidence, RB-035 full route/role/tenant/session matrix, D1/D2 staging/restore, legal/EDS, official Kaspi provider evidence, physical Android runtime, partner workflow depth, D10 settlement, Marketplace/Supplier, Academy/Community, public discovery and true 32-tooth WebGL odontogram remain open or partial.
- **Next safe sequence:** obtain a real Preview deployment for the latest exact branch SHA and validate it; then complete any required review/branch-protection evidence and merge only the integration candidate through the normal PR path. After merge, rerun CI, Quality Gate, RB-034 and Preview against the new main SHA. Continue release-blocker work separately; never promote a preview or infer production readiness from source CI.

---

## Continuation checkpoint — 2026-11-19 (RB-035 expanded review)

- Canonical repository: drtamirlan911-cell/DentVision1; current main remains da1257fc650f536c76583bdff570906290b92bcd.
- PR #349 is merged and verified. PR #350 is the active RB-035 candidate; still open, not merged.
- Candidate now covers active archived-branch revocation and filters patient, finance, diagnostics, inventory, appointments, analytics, treatment cases, dental-lab, medical-lab and diagnostics aggregates/referral paths.
- Diagnostics dashboard counts and recent referrals now receive explicit branch allow-lists. Medical-lab direct order reads require the active clinic context and branch allow-list. Legacy clinic branch assignment APIs now keep ClinicMember and BranchMember synchronized atomically; IAM/auth can use only an exact active legacy ClinicMember assignment where organization_id is absent and clinic_id maps to the selected clinic.
- E2E assigns a doctor through the real branch-management API, checks stale branch token denial, refreshes away the archived claim, restores the branch and verifies the doctor can switch back using the preserved assignment.
- **Latest PR #350 exact-head CI/E2E, Quality Gate, RB-034 and Preview remain pending.** Do not treat earlier SHA runs as final.
- RB-035 broader patient-route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix remains open, as does authorized history reading from archived branches.
- Other release gaps remain RB-029 historical PHI lifecycle, RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection evidence, D1/D2 staging/restore, legal/EDS, Kaspi provider, physical Android, diagnostics/medical-lab depth, D10 settlement, Marketplace/Supplier, Academy/Community, Employer lifecycle, public discovery and 32-tooth WebGL.
- No live DB/PHI, keys/secrets, provider, legal signature or production deployment was touched. Release remains NOT READY.

---
## Continuation checkpoint — 2026-11-19

- Canonical repo: `drtamirlan911-cell/DentVision1`; current main: `da1257fc650f536c76583bdff570906290b92bcd`.
- PR #349 merged as `da1257fc650f536c76583bdff570906290b92bcd`. Exact PR HEAD `3dd1d17bc1978a0f7d695adbadc59969950505cf` passed CI [44376106619], Quality Gate [44376106517] and Vercel Preview. The raw AI Admin booking exception is redacted; RB-029 overall remains P0/open for historical PHI lifecycle and staging evidence.
- RB-035 candidate is on `security/rb035-inactive-branch-access-main-20261119`, based on post-#349 main. It validates active branch state, drops inactive branch context from refresh, blocks stale-branch operational access, filters four data scopes, blocks open/switch/default/assignment and adds owner/admin restore without deleting history.
- Candidate tests cover recovery policy, auth refresh, patient/finance/diagnostic/inventory helper execution, branch route contract and E2E direct API denial/owner restore. Exact-head CI has not yet run.
- No schema migration, historical patient data move, PHI read/backfill, staging/production write, key/secret/provider/legal signature change or production deployment was made.
- Remaining blockers: RB-029 historical PHI lifecycle; RB-035 broad IAM matrix; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection; D1/D2 staging; diagnostic/medical lab; Dental Lab D10; Marketplace/Supplier; Academy/Community; employer workflow depth; public discovery; 32-tooth WebGL; physical Android runtime.
- Release remains **NOT READY**.

---
## Current continuation checkpoint — 2026-11-23 (updated after SHA b580006)

- Repository: drtamirlan911-cell/DentVision1. Main remains `758ffe7f39112848df701a8b988f44af03845597`. Active PR #352: `fix/partner-workspace-context-ux-20261120`. Candidate SHA at the time of this checkpoint: `b580006e2f28bde45f05706d7cd15b5bdcd0205d`; following diagnostic/RBAC commit is pending its exact-head CI.
- On SHA b580006: backend-lint, frontend-lint and lint-test SUCCESS; Quality Gate run `45209352349` SUCCESS; RB-034 Context Diagnostic `45209352387` SUCCESS; browser UX and mobile design release gates SUCCESS. Core E2E: 259 passed, 5 skipped, 2 failed (ACADEMY-010/011). Role/context gate was still running at the last poll; remaining owner/visual gates were pending. Do not merge this SHA.
- Academy diagnosis: PUT/DELETE route, async handler, course lookup and expected `history-conflict`/`has-history` result headers all passed, but the final HTTP response still carried 404 and English `Course not found`. The current follow-up instruments actual `res.status()` and `res.json()` writes and requires the final JSON marker for 409 / `ACADEMY_LEARNING_HISTORY_PROTECTED`. This is diagnostic only; do not claim the Academy blocker resolved until both tests and data-integrity checks pass.
- New subscription security correction: `GET /api/subscriptions/PARTNER/:ownerId` now validates that the requested owner equals the authenticated active organization’s `organizationOriginalId` and calls the canonical `PersonRole → Role → Permission` billing helper. E2E covers medical-lab Finance allow, diagnostic-center owner allow, and technician/radiologist/clinic-owner/cross-organization Finance denials. Exact-head tests still need to pass.
- Partner branch billing UI, monthly invoice scheduler/notice workflow, platform invoice issuance, Kaspi QR initiation, provider status and atomic settlement are implemented candidates; no automatic recurring debit. Entitlements on every partner API, dunning/recovery, proration/credits, refunds/credit notes, tax/EDS, bank reconciliation and live Kaspi merchant/callback acceptance remain open.
- Approved branch tariffs: Diagnostic Center ₸49,900, Medical Laboratory ₸19,900, Dental Laboratory ₸29,900 per active billable branch/month; transaction commissions separate. No fixed Academy or supplier branch fee is approved.
- Diagnostic centers, medical labs, dental labs, suppliers and Academy remain PARTIAL—not production-certified. DICOMweb/RIS/PACS viewer/sign-off, analyzer/QC/regulatory proof, CAD/CAM, Academy cohorts/attendance/assessments/refunds and supplier refund/payout reconciliation remain open.
- PR #350 and draft #351 remain separate, dirty/unmergeable at observed heads; do not wholesale merge or cherry-pick overlapping IAM/workspace changes. No main merge, deployment, staging/production DB write, PHI operation, live payment, key/secret update or legal signature occurred.

---

## Current continuation checkpoint — 2026-11-23

- Canonical repository: drtamirlan911-cell/DentVision1; audited main: 758ffe7f39112848df701a8b988f44af03845597. Active candidate PR #352, branch fix/partner-workspace-context-ux-20261120, pre-diagnostic HEAD ce6347e4af3e27aca8a23c9d34ef1868b6cf7db4. Do not merge before every exact-head gate passes and merge state is clean.
- Exact-head checks observed before this follow-up: backend lint, frontend lint and lint-test SUCCESS; Quality Gate 45200857359 SUCCESS; RB-034 Context Diagnostic 45200857516 SUCCESS; core E2E 259 passed / 5 skipped / 2 failed (ACADEMY-010 and ACADEMY-011). Browser UX and Mobile Design passed; Role/Context was still in progress when workflow telemetry stopped refreshing.
- The old X-DV-Academy-Mutation-Route header proved only route middleware entry, not entry into the async handler. This follow-up adds a distinct handler-entry header, E2E-only safe route/lookup logs and maxRedirects:0; the expected HTTP 409 and learner-history integrity assertions stay unchanged.
- Partner billing source now includes a monthly invoice cron, permission-scoped invoice notifications, platform issuance panel, partner invoice/QR payment UI, provider-status polling and atomic settlement, plus prospective branch-status history. The cron creates invoices and notices, not automatic debits. Entitlements on every partner API, dunning, proration, refunds/credit notes, tax/EDS, bank reconciliation and live Kaspi acceptance remain open.
- Approved monthly branch tariffs remain Diagnostic Center ₸49,900, Medical Laboratory ₸19,900 and Dental Laboratory ₸29,900. Transaction commissions are separate. No fixed supplier or Academy branch fee is approved.
- Partner cabinets are implemented slices, not production-certified verticals: RIS/PACS/DICOMweb and report sign-off, lab analyzer/QC/regulatory proof, full dental CAD/CAM, Academy cohorts/attendance/assignments/refunds and supplier return/refund reconciliation remain open.
- PR #350 (archived-branch security) and PR #351 (Jarvis knowledge/read-only capabilities) remain dirty/unmergeable at their observed heads. Avoid wholesale merge/cherry-pick because the PRs overlap IAM, workspace and partner scope.
- No staging/production DB, PHI, secrets, live provider payment, legal signature, production deployment or main merge was performed.

---

## Current continuation checkpoint — 2026-11-18

- Canonical repository: `drtamirlan911-cell/DentVision1`; current `main`: `7289f369b1effa28db94e3e1e4541e4500bc5ee0`.
- PR #346 merged as `4bbd61a339d5f3c4d40d1d5990f633a7b9a87864`; PR #347 merged as `ad2b8651432073ba3c1426a59f3b31f704479557`; PR #348 merged as `7289f369b1effa28db94e3e1e4541e4500bc5ee0`. PR #322 is merged as `462c6fcc1994c345b51feabff5f2357debdfffba` and is Codespaces developer infrastructure only. PR #330 is merged; PR #331/#332 integrated #328/#329 work into #330. PR #333 is closed unmerged, but its provider-polish implementation and regression test are present on main; its branch is stale and must not be merged wholesale.
- PR #348 exact-head `3647184c2f082486614d676981eab55b99546f99`: CI [44128085041](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085041), Quality Gate [44128084855](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084855), RB-034 [44128084888](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084888), Android [44128085039](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085039) all SUCCESS; Vercel Preview and post-merge main Vercel status SUCCESS. Unit suite 2,702/2,702 in 303 files. E2E: Core 253 passed / 5 skipped; Browser UX 4; Mobile 16; Role/Context 139 / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI and Visual Release Gate passed.
- Employer/Jobs is now merged as an implemented slice: first-class EMPLOYER Organization, scoped roles/invitations, organization-bound vacancies, employer workspace, legal publication gate, candidate/application APIs and audited status transitions. It remains **Partial**, not a complete hiring product. Legal templates/EDS, formal interview/offers, vacancy edit/close, consent-aware communication/matching and employer Android remain incomplete.
- Current scoped work branch: `security/rb029-ai-admin-booking-log-redaction-20261118`. Source audit found raw exception logging in AI Admin `book_appointment.tool.ts`; the candidate replaces it with a fixed PHI-free diagnostic message and adds a regression test. Exact-head CI is pending until the PR is created and checks complete.
- RB-029 remains P0/open. New-write encryption/backfill tools exist, but legacy AI Admin external IDs intentionally remain dual-written in compatibility mode until all old webhook/queue workers are drained and strict mode is approved. Historical PHI inventory/backfill, key rotation, retention/export/deletion, backup/restore/rollback and staging reconciliation are not verified.
- RB-031 WebKit/CORS/WebSocket, RB-033 branch protection, RB-035 full IAM negative matrix, D1/D2 staging, approved legal templates/EDS, official Kaspi evidence, Android physical-device runtime, diagnostic/medical-lab depth, D10 settlement, public discovery and 32-tooth WebGL odontogram remain open/partial.
- Branch protection is **not verified** through this integration: rulesets query returned an empty array and classic branch-protection endpoint returned HTTP 403 (Resource not accessible by integration). Repository-admin confirmation is still required.
- No current open PRs were returned at the repository snapshot before the new RB-029 candidate PR was opened. No staging/production database, PHI, key/secret, payment provider, legal signature or production deployment was accessed or modified.

---
## Current continuation checkpoint — 2026-11-17

- Canonical repository: `drtamirlan911-cell/DentVision1`; normative product contract: `docs/DENTVISION_MASTER_SPEC.md` v5.0, with Product DNA and `docs/spec/` as supporting requirements.
- Current `main`: `462c6fcc1994c345b51feabff5f2357debdfffba`. It includes PR #347 merged as `ad2b8651432073ba3c1426a59f3b31f704479557` and the isolated Codespaces environment change PR #322. Codespaces/devcontainer files are developer infrastructure, not evidence of product-cabinet completion.
- Product remediation remains on the existing PR #348 branch `audit/ecosystem-parity-remediation-2026-11-15`. Its pre-sync source HEAD was `f05a38ccdefc292c90008f3411f2fe601e84709f`; this branch now incorporates the current main history while preserving the employer/Jobs and organization-legal work. No change was made directly to `main`.
- Confirmed Jobs correction on the candidate: PostgreSQL `pg_advisory_xact_lock` now uses Prisma `$executeRaw`; the previous `$queryRaw` attempted to deserialize PostgreSQL `void` and caused HTTP 500 on duplicate applications. Contract tests and concurrent-application E2E cover lock-before-read.
- Partner onboarding E2E now verifies persisted Organization/Branch IAM context after the UI redirects, instead of reading a browser response body after the page lifecycle is ending.
- Exact pre-sync candidate evidence: Quality Gate [44126395133](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44126395133) passed and Vercel Preview passed. Full CI/E2E, Android and RB-034 were not verified on that exact pre-sync HEAD; the combined branch requires fresh exact-head checks.
- PR #347 source protections are on main, but RB-029 remains **P0 / OPEN**: compatibility dual-write and guarded backfill code do not prove worker drain/strict cutover, historical PHI inventory, approved staging reconciliation/backfill, key rotation/old-key handling, retention/export/deletion, backup/restore and rollback. No historical PHI operation was run.
- Release remains **NOT READY**. D1/D2 staging proof, RB-031 WebKit/CORS/WebSocket, RB-033 branch protection, RB-035 full negative authorization matrix, legal approval/EDS, official Kaspi evidence, Android device runtime, diagnostic and medical-lab workflow depth, D10 settlement/logistics and the true 32-tooth WebGL odontogram remain open/partial.
- No staging/production database, patient data, secrets/keys, live payment provider, legal signature or production deployment was accessed or modified.

## Historical ecosystem audit checkpoint — 2026-11-15 (superseded by the 2026-11-17 continuation)

- Canonical repository: `drtamirlan911-cell/DentVision1`. Audited main baseline: `4bbd61a339d5f3c4d40d1d5990f633a7b9a87864`; main CI [43496476996](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/43496476996) and Quality Gate [43496477034](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/43496477034) passed. These checks do not certify production/staging/device/provider runtime.
- All current audit/remediation work remains on the existing PR #348 branch `audit/ecosystem-parity-remediation-2026-11-15`, based directly on the audited main SHA. The latest confirmed branch HEAD before this context refresh was `a7b9a16fbf08d434b691b0b589e442100c2a697c`; PR #348 remains Draft/open. Main was not changed or merged.
- Source-to-cabinet classification and the main-baseline route/IA findings are recorded in `docs/SYSTEM_AUDIT.md`. Historical matrices are not current evidence. The operating directive now follows Master Spec §22 hierarchy; RB-037 and Dental Lab QC claims were reconciled with merged code and E2E evidence.
- PR #348 adds a first-class EMPLOYER organization candidate: scoped owner/recruiter/viewer roles, invitation boundaries, vacancy-to-organization ownership, audited application transitions, dedicated employer UI and legal activation gates. `docs/DENTVISION_SELF_SERVICE_ORG_OS.md` and `docs/SYSTEM_AUDIT.md` now distinguish the main-baseline gap from the unmerged candidate. Employer candidate is not DONE until exact-head E2E passes; legal templates remain DRAFT and must not be auto-approved.
- PR #348 Quality Gate and RB-034 Context Diagnostic passed on HEAD `4a2dd9daccd4cdc85b87b4b411cd2d5e12e1e47a`; backend lint, frontend lint and lint-test passed. The E2E failure was isolated to the new employer test: it compared the canonical `scopeId` (source entity ID) with `organizationId` (Organization primary key). The application returns both fields by design. The test now asserts `organizationId` and `scopeId` separately and switches context using the returned canonical scope. This is a test-contract correction, not a relaxation of IAM. A fresh exact-head CI is required.
- At this historical checkpoint PR #347 was separate; it was later merged into main as `ad2b8651432073ba3c1426a59f3b31f704479557`. Its exact-head CI and Quality Gate had passed on `18ad7387be7bb078ae87744afcdf53c4b5aaf453`; RB-029 remains P0/open because compatibility dual-write, key lifecycle, historical PHI inventory/backfill, retention/export/deletion, backup/restore and approved staging reconciliation are not complete. Do not mix PR #347 and #348 status.
- Remaining ecosystem gaps include D1/D2 staging proof; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection; RB-035 full negative IAM matrix; medical-lab specimen accession/QC/release; diagnostic modality/worklist/RIS/PACS; dental-lab remake/logistics/settlement; Marketplace provider refunds; Academy/Community completeness; public discovery; Android device runtime; true 32-tooth WebGL odontogram; and ecosystem-wide AI Employee scope.
- No staging/production database, PHI, key/secret, payment provider, legal signature or production deployment was accessed or changed. Do not claim local git status because no mounted local checkout is available.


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

## Exact-head update — 2026-11-13 (RB-029 active clinic scope)

- Existing PR #346 / branch `security/rb029-fewshot-workspace-isolation-20261113`; starting HEAD `b8d5a56013d2310352142d4c42e0ec4545781151`; base/main remains unchanged. Do not create another PR or merge to main while exact-head checks are pending.
- New RB-029 source finding: a partner token may retain a legacy clinicId. Several AI paths still consumed that raw claim after the active context became a partner workspace. This could bleed old clinic memory/few-shot examples, branch context, or clinic data into partner AI context.
- Candidate fix centralizes `activeAiClinicId()`, applies it across AI routes, tool access, learning, twin/proactive/insights and audit paths, removes authenticated non-clinic fallback to DEMO_CLINIC_ID, and prevents stale branch claims from attaching a clinic branch to a partner context. Regression tests cover stale clinic and branch claims.
- The current Role/Context retry is superseded by this security fix; a fresh exact-head CI and Quality Gate are required. Release remains NOT READY. No merge, staging/production data operation, migration, PHI backfill, key change, provider action or deployment.

## Exact-head update — 2026-11-10 (RB-030 merged)

- Repository: `drtamirlan911-cell/DentVision1`; current product changes are merged to `main`. PR #345 merged as `4c779b371c1c6a049630913a214ee27f3f8bd41b`; its verified PR head was `3577a57d46d58c0fbfbbd26a6bf8696c85cb0a8b`.
- RB-030 is resolved for the implemented offline appointment scope. Exact PR-head CI [42511766232](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42511766232) and Quality Gate [42511766117](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42511766117) passed; Vercel Preview passed. Unit suite: 2,561 / 2,561 tests across 288 files. E2E gates: Core 251, Browser UX 4, Mobile Design 16, Role Design 140, Visual Agent 48, Business Owner 11, Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed.
- Root cause: generic phone-number detection treated a timestamp-containing generated appointment ID as phone text and removed the required queue `id`. The sanitizer now exempts opaque reference/context keys while retaining redaction for generic text, configured clinical fields and PHI. A regression test covers timestamp-like IDs plus phone-text redaction.
- Queue replay is tied to the full IAM tuple (clinic, organization, workspace, branch, user, role); invalid or mismatched context fails closed. Queue ordering, retries, create→delete, concurrent edits, cache isolation and reconnect persistence are covered.
- Offline support does **not** include changed clinical notes, diagnosis, tooth number, free-text reason, or changing the service on an existing appointment. Those edits require network access. No PHI is persisted to the browser queue/cache.
- Duplicate PR #344 was closed as superseded by #345; its branch and history were deliberately retained. PR #322 (isolated Codespaces environment) remains out of product-release merge scope.
- Other release blockers remain: RB-029 historical PHI/key/backup and staging evidence; D1/D2 approved staging; RB-031 WebKit/production CORS/WebSocket; RB-033 branch protection; RB-035 full patient/IAM/tenant/branch negative matrix; official Kaspi contract/callback; Android runtime; D10 independent dental-lab lifecycle. Master Spec 5.0 remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE; release NOT READY.
- No staging/production DB query/write, migration, PHI backfill, provider operation, secret change or production deployment occurred.

## Exact-head update — 2026-11-06 (recipient-security test fixture correction)

- Existing PR #330 / branch `fix/d1-d10-trial-archive-signing-api-20261029`; baseline HEAD `1da8313edb413a44a4cfae79799108e0a76cec2c`; base main `ac913cc3389a294d0b135a852b035ddddb1018ca`; 349 commits ahead / 0 behind. PR stays OPEN / DRAFT; no new branch/PR or merge.
- Baseline CI [42240853564](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42240853564): frontend lint and backend lint passed; TypeScript/build/Prisma/Command Center/System Map passed. Unit tests: 2,494 passed, 1 failed in the new `eventOrchestrator.recipients.security.test.ts`; full E2E was still in progress at this checkpoint. Quality Gate [42240853773](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42240853773) and RB-034 [42240853724](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42240853724) passed.
- Failure analysis: the explicit-recipient test asked for `doctor-b`, but the test's `patientAssignmentFindMany` mock returned both doctor-a and doctor-b without applying Prisma's `userId in ['doctor-b']` filter. Production resolver correctly sends the requested list into the DB query; the mock's unfiltered response made the fake doctor-a row appear assigned and returnable.
- Correction is test-only: the affected case now returns only `doctor-b`, accurately modelling the DB filter. No production code, assertion, role restriction or authorization check was weakened.
- Exact-head CI must rerun on the child commit. Keep RB-035 OPEN pending the full unit/E2E result and broader route/role/tenant/branch/session matrix.
- No staging/production database work, migration, PHI backfill, payment provider call, secret change, deployment or main merge.

## Exact-head checkpoint — 2026-11-06 (current CI verified; RB-035 clinical recipient boundary)

- Repository: `drtamirlan911-cell/DentVision1`; continue only on existing PR #330 / branch `fix/d1-d10-trial-archive-signing-api-20261029`. Starting HEAD: `90635b7beef04102bed3a13d28868ae206d16cfb`; base/main: `ac913cc3389a294d0b135a852b035ddddb1018ca`; compare: 348 ahead / 0 behind. PR #330 remains OPEN / DRAFT. No new branch/PR and no merge.
- Exact-head CI [42162267260](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42162267260) completed SUCCESS across all four jobs. Frontend lint, backend TypeScript/ESLint, Prisma generation, build, Command Center, generated System Map and unit-test job passed. E2E passed Core, Browser UX, Mobile Design, Role/Context, Visual Agent, Business Owner, Organization Owner, Playwright CLI smoke and Visual Release evidence. Quality Gate [42162267180](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42162267180), RB-034 [42162267129](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42162267129) and Vercel status passed.
- EventStore mock correction is present at exact HEAD: `EventStore.encryption.test.ts` destructures the `update` mock returned by `vi.hoisted()`; the prior mock initialization error is resolved by verified green exact-head CI.
- Source re-audit confirmed RB-035 remains OPEN: `eventOrchestrator.ts` routed doctor-agent results to organization DOCTOR and ASSISTANT roles, treated explicit empty `notifyUserIds: []` as a fallback, and persisted/broadcast patient-linked result data to the broad audience.
- Candidate correction in this checkpoint: clinical doctor notifications require a clinic-scoped, non-deleted patient; active `PatientAssignment(role='treating_doctor')`; current organization-scoped DOCTOR PersonRole; and branch approval via existing `resolvePatientBranchContext` / `canAccessPatientBranch`. ASSISTANT is removed from doctor recipients. Empty explicit arrays fail closed; explicit IDs are intersected with verified assignments; conflicting patient IDs and branchless patients are denied. No new IAM or branch model is introduced.
- Added targeted tests for same-branch assigned doctor, missing assignment, wrong branch, explicit-empty list, mismatched explicit recipient, missing/cross-clinic patient, conflicting patient IDs and absent patient context. Exact-head CI for this candidate is PENDING until the branch update.
- Local `git status` and local test execution remain unavailable because no checkout is mounted and outbound GitHub DNS is unavailable. Do not claim local working-tree cleanliness or locally executed tests.
- RB-035 full route/role/tenant/branch/session matrix; RB-029 historical PHI/key/backup evidence; D1/D2 staging validation; RB-030/031/033; official Kaspi contract; Android runtime; D10 lifecycle remain open. Release NOT READY.
- No staging/production DB operation, migration, historical PHI backfill, payment-provider call, secret/environment change, production deployment or main merge.

## Exact-head update — 2026-11-06 (PR #330; EventStore test harness; RB-035 recipient scope)

- Repository: `drtamirlan911-cell/DentVision1`. Continue only on existing PR #330 / branch `fix/d1-d10-trial-archive-signing-api-20261029`; PR is OPEN / DRAFT / mergeable. Exact starting HEAD `e8877e81b105daedccba00a305f6b13d715c9b35`; base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`; compare is 347 commits ahead / 0 behind with 193 changed files. No new branch/PR and no main merge.
- Remote branch inventory: 252 names across three pages. Current open PRs are #333, #330, #329, #328 and #322. The other PR heads remain unchanged. Local `git status` is NOT verified because no local checkout is mounted.
- GitHub branch metadata currently reports `protected=false` and `protection.enabled=false` for both `main` and this working branch. RB-033 remains OPEN; repository-admin confirmation and required-check policy still need to be established.
- Exact-head CI [41975258101](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41975258101) completed FAILURE on `e8877e81b105daedccba00a305f6b13d715c9b35`. Frontend lint, backend lint/TypeScript, build, Prisma generation, Command Center and generated System Map validation passed. The full E2E job passed Core, Browser UX, Mobile Design, Role/Context, Visual Agent, Business Owner, Organization Owner, Playwright CLI smoke and Visual Release evidence checks. The only failed job was `lint-test`: 278 test files passed; 2,482 tests passed; `EventStore.encryption.test.ts` failed during module mock initialization with `ReferenceError: update is not defined`, before its tests ran.
- Root cause is confirmed in the test: `vi.hoisted()` returns an `update` mock and `vi.mock()` references it, but the top-level destructuring omitted `update`. The correction in this checkpoint adds that existing mock to the destructuring only; no test, assertion or security check is removed.
- Exact-head Quality Gate [41975258095](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41975258095) PASSED; RB-034 diagnostic [41975258087](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41975258087) PASSED; Vercel Preview status was SUCCESS. These do not override the failed unit-test job.
- RB-029 code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe` encrypts new `AIEvent.result` and `AIEvent.error` writes and decodes them in list/detail readers, preserving legacy plaintext reads. Because the focused test file failed to initialize, the encryption regression tests are NOT yet verified. RB-029 remains OPEN / P0; no historical PHI rows were queried or changed, and no backfill, key rotation, backup restore or staging/production operation was run.
- New RB-035 source finding: `AGENT_ROLES.doctor` includes both `DOCTOR` and `ASSISTANT`; doctor-agent actions can place clinical recommendations, diagnosis-related data and image URLs in notification data. Recipient resolution is organization-role based and does not check `PatientAssignment`. The SSE manager filters to the supplied target user IDs, but that target set is too broad; an empty `notifyUserIds` list also falls through to role-based resolution. This is a confirmed recipient-scope gap, not evidence that the SSE stream is unfiltered. Fix and negative tests remain pending.
- Release remains NOT READY. D1/D2 staging migration and expired-clinic read/negative-write/archive-retention proof; RB-029 full consumer/key/backfill evidence; RB-030 offline sync; RB-031 WebKit/production CORS/WebSocket; RB-033 branch protection; RB-035 full route/role/tenant/branch matrix; official Kaspi contract/callback; Android runtime and D10 workflow parity remain open.
- No staging/production DB operation, migration, PHI backfill, payment-provider call, secret/environment change, production deployment or main merge was performed.

### Next exact actions

1. Commit the mock destructuring correction and this checkpoint only to the existing PR #330 branch using an expected-HEAD lease.
2. Run exact-head CI, Quality Gate and RB-034. Confirm the EventStore encryption tests execute and pass; do not reuse the failed-head or parent-head evidence.
3. Fix the RB-035 AI notification recipient boundary: exclude assistants from clinical-agent results, require patient assignment/verified appointment scope for doctor recipients, and treat an explicitly empty recipient list as no recipients. Add negative tests for unassigned doctors and assistants.
4. Continue RB-029 reader/writer/concurrent-writer inventory, key lifecycle, backup/restore and approved staging runbook. Keep historical PHI read-only until approval.
5. Keep PR #330 Draft and main unchanged until all release gates and Master Spec workflows have evidence.

---

## Exact-head update — 2026-11-05 (PR #330; RB-035 verified, RB-029 EventStore hardening prepared)

- Repository: `drtamirlan911-cell/DentVision1`. Continue only on the existing PR #330 branch `fix/d1-d10-trial-archive-signing-api-20261029`; PR remains OPEN / DRAFT. Parent HEAD before this checkpoint: `3a7e299d3eb126010f01ae75980a7b529b51bae6`; base/main: `ac913cc3389a294d0b135a852b035ddddb1018ca`; compare: 345 commits ahead / 0 behind. No new branch/PR and no main merge.
- The remote branch inventory returned 252 branch names across three pages. Open PRs observed: #330, #333, #328, #329 and #322. Other PRs/branches were left unchanged. PR #311 integration inventory and issue #259 main-protection work remain open.
- Local `git status` is NOT verified because this execution has no mounted local checkout. Remote branch and PR refs were checked; no claim is made about local uncommitted files.
- Canonical paths were confirmed without substitutions: `DENTVISION_OPERATING_DIRECTIVE.md`, `DENTVISION_CONTEXT.md`, `DENTVISION_EXECUTION_PLAN.md`, `DENTVISION_EXECUTION_LOG.md`, `docs/00_CONSTITUTION/02_PRODUCT_DNA.md`, `docs/DENTVISION_MASTER_SPEC.md`, `docs/SYSTEM_MAP.md`, `docs/RELEASE_BLOCKERS.md`, `docs/DENTVISION_IAM_ROLE_MATRIX.md`, `docs/compliance/AUTH_SECURITY_AUDIT.md`, `docs/compliance/RBAC_AUDIT.md`, `docs/compliance/SECURITY_POLICY.md`, `docs/KASPI_CLINIC_SETUP.md`, `docs/finance/SETTLEMENT_PAYMENT_CONTRACT.md`, and `docs/business/DENTVISION_PARTNER_ECONOMICS.md`. Product DNA still requires multi-tenant safety and AI actions under RBAC; Master Spec 5.0 keeps organization/branch boundaries and partner parity normative. The operating directive and economics/payment documents correctly prohibit dental-lab economics recognition on delivery.
- RB-035 personal-row tenant correction is present in the parent HEAD through commit `8ada4be8efb6ed09dba630ca344ef5f7049b5d09`: Agent Activity and AI Approval personal rows are scoped to the verified active clinic/organization; missing/unverified clinic context cannot grant PHI; SUPERADMIN platform behavior and `bi.read` widening remain intact. Regression tests cover both filters.
- Parent exact-head verification for `3a7e299d3eb126010f01ae75980a7b529b51bae6`: CI [41969627116](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627116) SUCCESS, all four jobs. Unit tests: 2,484/2,484 across 279 files; Prisma generation, build, TypeScript, Command Center and generated System Map validation passed. E2E gates: Core 249 passed / 5 skipped; Browser UX 4; Mobile Design 16; Role/Context 140 / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed. Quality Gate [41969627078](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627078), RB-034 [41969627059](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627059), and Vercel Preview status all SUCCESS. This evidence verifies the parent HEAD and RB-035 correction, not the new EventStore change below.
- New RB-029 source defect confirmed: `EventStore.markCompleted()` stored the `AIEvent.result` JSON directly, while `markFailed()` stored raw exception text in `AIEvent.error`. The orchestrator currently supplies a compact result summary (action/agent/success), but failure messages can carry database/provider details and future result writers have no at-rest boundary.
- Prepared code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe` on top of the parent HEAD: new `AIEvent.result` writes use the existing durable-event JSON encryption codec; new `AIEvent.error` writes use the shared field cipher; list/detail readers decode both while retaining legacy plaintext compatibility. Regression tests assert ciphertext at rest, successful read round-trip, legacy reads and fail-closed decryption. This code commit has not yet received exact-head CI; verification remains PENDING.
- RB-029 remains OPEN / P0. No historical event/result/error rows were read, backfilled or changed. Remaining work includes legacy plaintext inventory and approved staging backfill/retention, AI memory/learning lifecycle, realtime/notification/export copies, key versioning/rotation, backup/restore, and the full PHI consumer/writer audit.
- RB-035 remains OPEN for the complete negative matrix across patient routes, roles, clinic/organization/branch context, expired/revoked sessions and patient financial-field visibility. The personal AI Activity/Approval cross-tenant bypass is fixed and parent-head CI verified; do not close the overall blocker.
- D1/D2 remain OPEN pending approved staging validation of all four pending migrations and post-expiry read/negative-write/archive-retention proof. RB-030 offline sync, RB-031 WebKit/production CORS/WebSocket, RB-033 repository protection, official Kaspi merchant/callback evidence, Android runtime and D10 workflow parity remain open. RB-036 is resolved only for premature delivery-triggered dental-lab economics; D10 remains OPEN/PARTIAL.
- Release status: NOT READY. No staging/production database operation, migration, PHI backfill, live Kaspi/payment-provider call, secret/environment change, production deployment or main merge was performed.

### Next exact actions

1. Advance the prepared code commit and this documentation checkpoint only to the existing PR #330 branch using an expected-HEAD lease; re-read the PR head immediately afterward.
2. Run exact-head CI, Quality Gate and RB-034 for the new head. Inspect the targeted EventStore encryption tests and bounded E2E diagnostics; do not reuse parent-head evidence as a pass for the new code.
3. Continue RB-029 source inventory at AI memory/learning, realtime/notification/export, audit/error logs, key lifecycle, backup/restore and historical plaintext counts; keep all historical data read-only until staging approval.
4. Complete the RB-035 route/role/tenant/branch/revoked-session negative matrix. Prepare D1/D2 staging verification but do not execute without a verified target, tested backup/rollback and operator approval.
5. Keep PR #330 Draft and main unchanged until all release gates and Master Spec workflows have evidence.


## Historical source checkpoint — 2026-11-05 (superseded by the latest exact-head update below)

- Starting PR #330 state: OPEN / DRAFT / mergeable on `fix/d1-d10-trial-archive-signing-api-20261029`, HEAD `0299ab57243092479716d87af6b2e8878612e23a`, base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`, 342 commits ahead / 0 behind, 193 changed files. No merge or main write.
- Prepared security correction commit: `8ada4be8efb6ed09dba630ca344ef5f7049b5d09`. It closes a source-confirmed cross-tenant visibility flaw in the personal-row branch of Agent Activity and AI Approval filters: own rows are now limited to a verified active clinic/organization, and PHI is denied when no clinic context is verified (SUPERADMIN platform access remains unchanged). Regression tests cover both filters. Exact-head CI for this correction is pending.
- Parent exact-head evidence on `0299ab57243092479716d87af6b2e8878612e23a`: CI 41840005056, Quality Gate 41840005038, RB-034 41840005059 and Vercel preview status all SUCCESS. Unit tests 2,483/2,483 across 279 files. E2E: Core 249/5 skipped, Browser 4, Mobile 16, Role/Context 139/28 skipped/1 flaky recovered, Visual Agent 48, Business Owner 11, Organization Owner 8, Playwright CLI and Visual Release Gate passed. The patient-portal conversation request timeout is retained as a reliability follow-up.
- PHI progress now present in source: encrypted patient-clinic conversation content/reasons; encrypted new AI transcript text and encrypted session mirrors; encrypted AI approval params/decision notes; encrypted new AI Event payloads; minimized patient/diagnostic event and notification payloads. Legacy plaintext rows remain compatible pending separately approved backfill.
- RB-029 residuals: `AIEvent.result` and `AIEvent.error` are still written/read without the new event-payload codec; AI memory/learning retention, realtime/notification/export copies, key rotation/versioning, backup/restore, legacy plaintext inventory and staging backfill remain open. No PHI backfill was run.
- RB-035 remains OPEN pending the full route/role/tenant/branch/revoked-session negative matrix even after this narrow correction. D1/D2 staging proof, RB-030 offline sync, RB-031 WebKit/production CORS/WebSocket, RB-033 repository protection, D10 workflow parity and official Kaspi evidence remain open.
- Other open PRs preserved: #328, #329, #322 and #333. 252 branch names were enumerated. No local checkout is mounted, so local `git status` is not claimed.
- Release remains NOT READY. No staging/production DB operation, migration, PHI backfill, payment-provider call, secret/environment change, production deployment or main merge.


## Exact-head verification — 2026-11-03 (PR #330)

- **Verified code/test HEAD:** `de0dffcadf0dca77beaf61cb647729ad849d35b8` on `fix/d1-d10-trial-archive-signing-api-20261029`; base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`. PR #330 remains OPEN / DRAFT. GitHub compare reports 333 commits ahead, 0 behind; 164 changed files. No merge.
- **Exact-head CI:** [CI 41387485129](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41387485129) completed SUCCESS. All four jobs passed: frontend-lint, backend-lint, lint-test and E2E. Lint-test reports 270 test files and 2,437/2,437 tests passed; build, TypeScript, Command Center and generated System Map validation passed.
- **Additional exact-head checks:** [Quality Gate 41387485180](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41387485180) SUCCESS; [RB-034 Context Diagnostic 41387485168](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41387485168) SUCCESS; GitHub Vercel preview status SUCCESS.
- **E2E evidence:** the E2E job completed SUCCESS on merge ref `330/merge`, synthetic merge commit `f44da33f2db45b6a60400fa0457a1186d6d40dd3` (PR head `de0dffcadf0dca77beaf61cb647729ad849d35b8` merged with base `ac913cc3389a294d0b135a852b035ddddb1018ca`). All nine gate commands returned status 0: Core 249 passed / 5 skipped; Browser UX 4 passed; Mobile Design 16 passed; Role/Context 140 passed / 28 skipped; Visual Agent 48 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and Visual Release Gate passed. Compact diagnostics scanned 359 lines and found zero unique failure signatures. Visual evidence manifest recorded 208 responsive, 256 role and 1,284 Visual Agent images.
- **D10 / RB-036:** source review confirms delivery-triggered economics writers and the obsolete delivery-only helper are absent. PARTNER-003 performs delivery, then queries the order's `partner_economics` record including ledger entries and asserts zero records. This exact-head E2E passed. RB-036 is resolved as the premature-recognition defect. D10 remains OPEN/PARTIAL: no approved independent dental-lab invoice/payment/settlement/payout/refund/chargeback workflow or verified provider callback exists; do not invent a Kaspi path.
- **D1/D2:** exact-head automated checks pass, including the organization-owner lifecycle gate; both remain OPEN until approved staging migration and retention tests prove expired-clinic positive reads / negative writes and organization archive preservation. No staging migration was applied.
- **RB-029:** remains OPEN pending complete reader/writer and concurrent-writer inventory, PHI-free exception ledger, verified backup/restore, key lifecycle/rotation review, approved staging dry run/backfill and reconciliation. No PHI backfill was run.
- **RB-030:** remains OPEN pending offline appointment edit → reconnect → sync E2E and proof that required non-PHI fields persist without local PHI/raw-error storage.
- **RB-031:** remains OPEN pending explicit WebKit request/OPTIONS evidence and production CORS/WebSocket verification. A successful current Role/Context gate does not by itself prove production CORS/WebSocket configuration.
- **RB-033 / issue #259:** rulesets API returned an empty list; classic branch-protection endpoint returned 403 (Resource not accessible by integration). Protection is therefore not verified; repository-admin confirmation remains required.
- **RB-035:** current exact-head Role/Context gate passed, but the full patient-route/IAM/tenant/branch negative matrix and all manual review criteria are not yet closed.
- **Master Spec 5.0:** audit classification remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE; no section is newly certified fully compliant. PARTNER-003 is a partial dental-lab handoff slice only.
- **Parallel PRs preserved:** #328 `966512b54a2937472732e2c94d23fd819de2edb0` (CI failure, Quality Gate success); #329 `c2e5951ba631da1762bd3380c3bbc35c51953770` (CI cancelled, Quality Gate success); #322 `f4fb1f5b8e2729a4cda00207593bc0d9e20d866a` (CI failure, Quality Gate success; recorded base SHA differs from current main); #333 `3ec32abf57d37f3c00e0fbb195a6956be6dec510` (CI cancelled, Quality Gate success). No other PR branch was modified. Integration inventory issue [#311](https://github.com/drtamirlan911-cell/DentVision1/issues/311) remains open.
- **Environment boundary:** local `git status` cannot be claimed because this execution has no mounted local checkout. Remote branch/PR refs were checked. No staging/production DB operation, migration, PHI backfill, payment-provider call, environment/secret change, deployment or main merge was performed.
- **Next priority:** continue RB-029 source inventory and RB-035 negative authorization review; prepare D1/D2 staging verification only after an approved staging target, backup/rollback and operator window are available. Keep PR #330 Draft until all release blockers and Master Spec workflows are evidenced.


## Latest verified state — 2026-11-01 (RB-029 / RB-035 and WebKit gate follow-up)

- Repository: `drtamirlan911-cell/DentVision1`; continue only on existing PR #330, branch `fix/d1-d10-trial-archive-signing-api-20261029`. PR remains OPEN / DRAFT. Base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`; do not merge.
- Code/test checkpoint: `5bfd7001674531eace48bbb007cdcaffca291709`. Subsequent persistent-document commits: Release Blockers `66a68b5567711cfbf61ac09d8296fb2599991297`; Execution Log `f84fbf5ae7073c63b619784b93e099688e3d6b61`. Resolve the live branch HEAD before any new write.
- Parent exact-head CI `41312419249` on `c9b8136cce44275629021d715074b83a0f05b941`: unit tests 2,432 passed / 2 failed from stale RB-035 source matchers; frontend/backend lint, Core E2E, Browser UX, Mobile Design, Visual Agent, Business Owner, Organization Owner, Playwright CLI, visual evidence, Quality Gate and RB-034 passed. Role/Context ran 139 passed / 28 viewport-policy skips / one PATIENT Safari request-cancellation race. None of these parent results proves the newer code/test checkpoint.
- RB-035 matcher correction: source tests now expect the fail-closed `includeBilling=false` serializer default and exact IAM pair `medical.manage` + `billing.read`. No runtime permission behavior was loosened.
- RB-029 write-boundary correction: shared `isStructuredMedicalHistoryRoot()` is now used by Patient Portal profile PUT and canonical Patient POST/PATCH. Scalar and array roots are rejected before encrypt/merge; null remains allowed for absent history; root-level client ciphertext/envelopes remain rejected. Historical scalar `ENC:` records remain read-compatible only. Unit and route source-contract tests were added.
- Role gate correction: only `ERR_ABORTED` / `Load request cancelled` failures are deferred 75ms; they are treated as expected navigation cancellations only after the main-document epoch actually advances. If no new navigation occurs, the failed request is still asserted. Safari trace showed the replacement `/profile` navigation 3ms after the cancelled portal conversation request; adjacent requests had HTTP 200 and no CORS/API/page/console errors.
- Code/test commits: `e34ff872e042e8545c8e175b4820bd46bc7fe64e`, `c23498387da9d69a40309ab4373ffcf613ec1cc1`, `ac1e2dc47b8f6800aebe30bfb581e6db53275848`, `540e683f16b51ddd04711fdb61653bb90345b0fd`, `eea087264010e2562f08cebbc49fabfbc80dec50`, `49865850d7d16004dbfbb097d4611f8fd398001e`, `47b520d2b9c0aa87969c1fc708368e2c5350379d`, `5bfd7001674531eace48bbb007cdcaffca291709`.
- Run `41333100207` began on the code/test checkpoint; frontend/backend lint and Quality Gate `41333100271` plus RB-034 `41333100268` passed. Its E2E was cancelled when later documentation commits advanced the branch; do not count it as an E2E pass. Exact final HEAD requires a new complete CI.
- Release remains NOT READY. RB-029 staging dry run/backfill, reader/writer and transcript audit; RB-030 real offline→reconnect E2E; RB-031 WebKit/CORS evidence; RB-033 main branch protection; RB-035 full negative authorization matrix; D1/D2/D8 staging proof; Kaspi/production checks and D10 workflow parity remain open. No staging/production database operation, PHI backfill, migration, provider operation, environment change, deployment or main merge was performed.

## Latest verified state — 2026-11-01 (D10 dental-lab handoff hardening)

- Repository: `drtamirlan911-cell/DentVision1`. Existing PR #330 remains OPEN / DRAFT on `fix/d1-d10-trial-archive-signing-api-20261029`. Base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`; main is unchanged.
- Current implementation HEAD at this checkpoint: `e777520e3fffa29e2eb6e8d89423e0890c9c7bdd`. Commits `8dacdb03cc05adec5eba78a55ea7b797a12f2eb1` and `e777520e3fffa29e2eb6e8d89423e0890c9c7bdd` harden clinic ↔ dental-lab handoff, single-owner assignment, mutation isolation, QC notifications and transactional lifecycle history.
- Clinic API denies direct assignment metadata, blocks clinic edits/deletes/status changes for partner-owned orders, and preserves the production history. Only verified, active, published dental-lab organizations are returned for clinic assignment. Assignment to the same partner is idempotent; reassignment to another lab is rejected. Partner/clinic lifecycle status writes, QC writes and technician assignment serialize on the LabOrder row and append history in the same transaction.
- CRM now has a verified-partner selector and removes clinic-side lifecycle/edit/delete actions after handoff. QC ready transitions publish the canonical clinic event; QC failure/remake generates actionable clinic notifications. The work-order print path uses the server-persisted ID.
- New E2E assertions cover approved-partner discovery, exclusion of medical labs, same-partner idempotency, cross-partner reassignment rejection, clinic POST/DELETE/direct-assignment denials, clinic status ownership, QC-to-clinic notification and partner isolation. These assertions are added but are NOT yet counted as passing until a non-cancelled exact-head E2E run finishes.
- Exact-head verification on `e777520`: Quality Gate run `41262145807` PASSED; RB-034 focused context diagnostic `41262145784` PASSED; Vercel preview status PASSED. CI run `41262145782`: frontend lint PASSED, backend TypeScript and ESLint PASSED, production build PASSED, `tsc --noEmit` PASSED and Command Center audit PASSED. Its `lint-test` job failed only because `docs/SYSTEM_MAP.md` still recorded 693 unique handlers while the generator reported 694; `npm test` was skipped by that documentation gate. E2E was still running in the isolated CI environment and had completed setup/schema preparation only.
- This checkpoint updates the generated System Map from 693 to 694. A new exact-head CI is still required so unit tests and all E2E/role/visual/owner release gates run on the documentation-corrected commit.
- D10 remains PARTIAL/OPEN: this closes only the verified clinic-to-dental-lab handoff/security subflow. Service catalogue/pricing, independent invoices/settlements/payouts, complete owner/manager/technician negative authorization matrix, delivery/dispatch, AI exception coverage and all Master Spec workflows still require evidence.
- Other open blockers remain: D1 staging expiry/backfill verification; RB-029 PHI consumer audit/backfill and AI transcript handling; RB-030 offline queue E2E; RB-031 WebKit/CORS evidence; RB-033 main branch protection; RB-035 complete patient/IAM negative matrix; official Kaspi contract/callback; production CORS/WebSocket verification; Android device/runtime evidence.
- Release status: NOT READY. Keep PR #330 Draft. Do not merge to main. No staging/production DB operation, PHI backfill, migration, provider account change or deployment was performed.

## Latest verified state — 2026-11-01 (D1 clinic write-surface audit)

- Repository: drtamirlan911-cell/DentVision1. PR #330 remains OPEN / DRAFT on branch fix/d1-d10-trial-archive-signing-api-20261029. Latest code checkpoint for this D10 documentation pass: 5cbf570f1fd9e956bfed75ea4b11a033fc5718d8. Resolve live PR #330 before the next implementation because each verified follow-up advances the same branch. Base/main remains ac913cc3389a294d0b135a852b035ddddb1018ca; main is unchanged.
- D1 code follow-ups: ac67ddb6 guards clinic cashier payment-intent creation, clinic-owned refunds and manual static confirmations. 528b5964 aligns the route contract test. 4a808de7 makes legacy clinic payments fail closed when clinic scope metadata is missing. 46e02bfa gates scoped dashboard creation and doctor confirmation of medical AI actions. b96b4d6e aligns the structural contract assertion to the fail-closed ownership sequence.
- Personal session revocation, consent changes and medical-file access audit logging remain available as privacy/security/audit operations. Diagnostic and laboratory partner actors may complete authorized existing referral workflows; clinic-originated referral mutations remain gated.
- Archived organization context is excluded during auth-context resolution; tests confirm archived clinic membership cannot restore a legacy ClinicMember context.
- On parent 4a808de7, Quality Gate, RB-034, frontend lint and backend lint passed. Unit tests had 2,416 passed and one failed source-contract expectation in refund.service.test.ts; the assertion was corrected in b96b4d6e. The parent E2E run was cancelled when a later commit superseded it. Vercel for the newest commit was pending when checked; a fresh exact-head CI is required.
- D1 remains OPEN: no approved staging migration/backfill or post-expiry positive-read/negative-write verification has been run. No staging/production database, PHI, provider account, production secret, live callback, main merge or production deployment was touched.
- Other open blockers: RB-029 PHI consumer/backfill/key/retention evidence; RB-030 offline sync E2E; RB-031 WebKit/CORS evidence; RB-033 main branch protection; RB-035 patient/IAM negative matrix; D5 official Kaspi and production CORS/WebSocket verification; D9 full exact-head CI; D10 remaining Master Spec 5.0 workflow gaps, including independent dental-lab owner lifecycle, settlement flows, public profiles and the real 32-tooth WebGL odontogram.
- Release status: NOT READY. Keep PR #330 Draft. Do not merge to main.
## Latest compliance checkpoint — 2026-10-31

- Full 24-section Master Spec 5.0 audit recorded in docs/MASTER_SPEC_COMPLIANCE_AUDIT.md, audited HEAD 1284de604b638937ee2939f3f198f8674a5fa6d4.
- Result: 18 sections PARTIAL, 4 OPEN, 2 GUIDANCE; no section certified fully compliant end-to-end. PR #330 remains OPEN / DRAFT and release NOT READY.
- Confirmed gaps include Shop cancellation (SHOP-013 returns 404), incomplete independent dental-lab owner workflow proof, public organization/professional profile route aliases, open accepted-paid-settled/medical-analysis finance, real 32-tooth WebGL/3D odontogram, PHI transcript/backfill and Android runtime.
- Exact-head CI 41183045451 remains IN PROGRESS at Role/Context; core E2E, Browser UX and Mobile Design passed. Quality Gate 41183045517 and RB-034 diagnostic 41183045421 passed, but do not close remaining release gates.
- Next priority: finish role/visual/owner/Playwright gates, then implement or explicitly defer every confirmed D10 workflow gap and close staging/security/provider evidence. No main merge or live environment operation.

## Latest verified state — 2026-10-31 (patient concurrency E2E added)
- Repository: `drtamirlan911-cell/DentVision1`; PR #330 remains OPEN / DRAFT on `fix/d1-d10-trial-archive-signing-api-20261029`; main/base remains `ac913cc3389a294d0b135a852b035ddddb1018ca`.
- Patient concurrency/deposit implementation commit: `b77552f8078382beabc376ad2af37ba2cb60abff`; source matcher correction: `8e7989b5d01eb973220df70b331e5912342f281e`; isolated E2E scenarios: `dda18b4239bb9a23d18cec872bcb0074079b65ab`. The implementation adds Patient PATCH `updatedAt` compare-and-set, transactional Patient/Tooth/branch writes, branch validation before mutation and atomic integer deposits. E2E scenarios assert accepted concurrent chart edits are not lost and concurrent deposits sum correctly; fractional amounts are rejected.
- Prior exact-head run `41181068689` on source commit `b77552f8078382beabc376ad2af37ba2cb60abff`: frontend/backend lint passed; Quality Gate `41181068699` and RB-034 diagnostic `41181068692` passed; 2,382 tests passed and 3 source-contract expectations failed due outdated matcher formatting. Those matchers are corrected; actual concurrent E2E tests were added after that run. Do not treat that run as a pass.
- New exact-head CI/Quality/RB-034 is required. AI transcript PHI, complete RB-029 consumer audit, approved staging dry run/backfill, RB-030 offline sync E2E, RB-031 WebKit request evidence, RB-033 branch protection, RB-035 full authorization matrix, official Kaspi contract, production CORS/WebSocket and D10 workflow parity remain open.
- No staging/production DB operation, migration, PHI backfill, production environment change, deployment or merge to main was performed.

## Latest verified state — 2026-10-31 (patient concurrency test correction)
- Repository: `drtamirlan911-cell/DentVision1`; PR #330 remains OPEN / DRAFT on `fix/d1-d10-trial-archive-signing-api-20261029`; base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`.
- Patient concurrency/deposit implementation commit: `b77552f8078382beabc376ad2af37ba2cb60abff`; its source test matcher correction is `8e7989b5d01eb973220df70b331e5912342f281e`. The first source update added Patient PATCH compare-and-set, transactional odontogram/branch updates, branch validation before mutation and atomic integer deposits.
- Exact-head CI `41181068689` on the implementation commit: frontend lint and backend lint passed; Quality Gate `41181068699` and RB-034 diagnostic `41181068692` passed. Full unit tests reached 2,382 passed / 3 failed in one source-contract test file because assertions expected the old minified route formatting; the assertions have been corrected in `8e7989b5d01eb973220df70b331e5912342f281e`. E2E had started but this run must not be treated as a full pass.
- A fresh exact-head CI, Quality Gate and RB-034 diagnostic must finish on the latest branch head. AI transcript PHI handling, complete RB-029 reader/writer audit, approved staging dry run/backfill, RB-030 offline sync E2E, RB-031 WebKit request evidence, RB-033 branch protection, RB-035 negative authorization matrix, Kaspi contract, production CORS/WebSocket and D10 parity remain open.
- No staging/production DB operation, migration, PHI backfill, production environment change, deployment or merge to main was performed.

## Latest verified state — 2026-10-31 (patient concurrency follow-up)
- Repository: `drtamirlan911-cell/DentVision1`; active target remains PR [#330](https://github.com/drtamirlan911-cell/DentVision1/pull/330), branch `fix/d1-d10-trial-archive-signing-api-20261029`. Main/base remains `ac913cc3389a294d0b135a852b035ddddb1018ca`; no merge to main.
- Source implementation commit: `b77552f8078382beabc376ad2af37ba2cb60abff`, parent candidate head `45fe9ba5f573d8311d6b96e4e83f8260bffbf3f9`. It hardens Patient PATCH with `updatedAt` compare-and-set, makes patient/odontogram/branch writes transactional, validates a requested branch before mutation, and changes patient deposit arithmetic to a database-side integer increment.
- Regression source contracts were added for stale Patient PATCH conflicts, atomic odontogram/branch persistence and atomic deposit increments. No local checkout was mounted, so local TypeScript/tests are not claimed.
- The prior exact-head CI `41179352197` had completed frontend lint, backend lint, build/type/system-map/unit suite, core E2E, Browser UX and mobile design; its role/context gate was still active when this source update was prepared. That run is superseded by the new branch head and is not a full pass.
- A fresh exact-head CI, Quality Gate and RB-034 diagnostic must finish on the latest commit before any release claim. D1/D2/D8 staging validation, RB-029 backfill/consumer audit, RB-030 offline sync E2E, RB-031 WebKit request evidence, RB-033 branch protection, RB-035 full authorization matrix, Kaspi provider contract, production CORS/WebSocket and D10 workflow parity remain open.
- No staging/production DB operation, PHI backfill, migration, production environment change, deployment or main merge was performed.

## Latest verified state — 2026-10-30
- Active implementation candidate: PR [#330](https://github.com/drtamirlan911-cell/DentVision1/pull/330), branch `fix/d1-d10-trial-archive-signing-api-20261029`.
- Pre-change live PR #330 HEAD for the 2026-10-30 role-gate follow-up: `77fc9c81fbc276621ad1a4d03a753e4733819722`. The same-branch follow-up now contains the School breadcrumb hit-area correction, regenerated System Map snapshot and additional RB-035 deposit-denial regressions; resolve the current SHA from PR #330 before any subsequent edit. Base/main remains `ac913cc3389a294d0b135a852b035ddddb1018ca`.
- The candidate now contains both parallel workstreams through history-preserving merge commits: PR #328 workspace picker/RBAC work (merge commit `091604d78d6457a0ae5e97a83ae96059c0dde945`) and PR #329 patient-history envelope work (merge commit `a3138609fb147cbee0a8cfeab3ffd397ceb6212d`). The original source PRs #328 and #329 remain open at their original heads and their branches were not rewritten.
- Temporary integration PRs #331 and #332 were closed as merged into the #330 working branch. Neither targeted `main`.
- Follow-up fixes on the integrated branch: corrected the trial/archive contract regex syntax; combined archived-membership filtering with active-clinic session hydration; combined clinical-chart/route permission checks with the 30-day write guard; combined patient-portal JSON-history encryption and client-ciphertext rejection with trial write checks and optimistic concurrency; minimized PatientCreated event payload to patient/clinic/user IDs plus `hasComplaints`; fixed the confirmed `_res` reference and stale CRM security assertion from #328.
- Exact-head CI for `415e4a9`: CI run [41034452583](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452583) is pending; Quality Gate [41034452312](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452312) and RB-034 diagnostic [41034452343](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452343) are in progress. No passing result is inferred.
- Release remains NOT READY: full non-cancelled E2E/role/owner gates, staging trial/archive migration verification, RB-029 consumer/concurrency and read-only staging dry run, production CORS/WebSocket, official Kaspi contract/callback, branch protection, and D10 workflow parity remain open.
- `main` was not changed. No staging/production database operation, backfill, or deployment was performed. No local checkout was available, so local `git status` and local tests are not claimed.

## 1. Repository identity
- Product: DentVision — Dental Operating System / ecosystem.
- Repository: `drtamirlan911-cell/DentVision1`.
- Persistent execution directive: `DENTVISION_OPERATING_DIRECTIVE.md`.
- Execution plan: `DENTVISION_EXECUTION_PLAN.md`.
- Execution evidence/history: `DENTVISION_EXECUTION_LOG.md`.
- Product/system source of truth: `docs/DENTVISION_MASTER_SPEC.md`.
- Product quality law: `docs/00_CONSTITUTION/02_PRODUCT_DNA.md`.
- Retained reference blueprint: `DENTVISION_SUPERAPP_BLUEPRINT.md`.
- Canonical economics: `docs/business/DENTVISION_PARTNER_ECONOMICS.md`.

## 2. Authority and anti-confusion rules
1. Current repository code and current CI/runtime evidence are authoritative for implementation status.
2. This file is the current bootstrap; it must be updated when verified state changes.
3. The Operating Directive is the persistent implementation/growth contract and must survive chat/session changes.
4. The Execution Plan controls sequencing and Definition of Done.
5. The Execution Log records material changes and evidence.
6. `docs/DENTVISION_MASTER_SPEC.md` is the single normative Product/System source of truth.
7. Product DNA is the constitutional quality law.
8. `DENTVISION_SUPERAPP_BLUEPRINT.md` is a retained reference blueprint and must not compete with the Master Spec.
9. Economics policy is the only canonical pricing/commission/accounting source.
10. Never mark DONE because a route, screen, model, or document exists.
11. Never create a competing roadmap, current-state file, release gate or product specification without a clearly different bounded purpose.
12. Preserve all unfinished previous work while adding new priorities.

## 2A. Current branch and release evidence — 2026-10-30

- **Live main:** GitHub's `main` ref resolves to `ac913cc3389a294d0b135a852b035ddddb1018ca`. PR #330 is based on this SHA.
- **Active work target:** `drtamirlan911-cell/DentVision1`, branch `fix/d1-d10-trial-archive-signing-api-20261029`, existing PR [#330](https://github.com/drtamirlan911-cell/DentVision1/pull/330), OPEN / DRAFT / mergeable. The code/test follow-up head before this documentation pass was `411ae782f2bdb9964c4c8e5b40378c267ae8aaa1`. No branch or PR was created; nothing was merged to main.
- **Code/test commits in this run:** `c83cbd010f59399d4d1647366f3a6752e8e892a6` fixes the `/demo-clinic` existing-clinic lookup to recognize both legacy DEMO and new ENTERPRISE trial clinics; `e6c3147604f21acf0bf8766048f802540c54c015` aligns archive-aware IAM tests and adds archived-context denial regressions; `411ae782f2bdb9964c4c8e5b40378c267ae8aaa1` updates the clinic-creation contract to Enterprise/trialing/30-day semantics. These changes are committed to the existing PR branch.
- **D1 finding:** clinic creation now creates Enterprise + trialing, and the legacy migration upgrades eligible DEMO rows to Enterprise. The old `/demo-clinic` idempotency query still searched only `Clinic.plan = DEMO`; repeat calls could create duplicate clinics/trials. The lookup now accepts both DEMO and ENTERPRISE. The new tests have not yet been run on this exact head.
- **Last full CI evidence (pre-follow-up):** [run 40870315832](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/40870315832) tested PR merge ref `51a4e1f8dcc53b6284932127f482ccbb48d46c80` for candidate head `469b32d3403614a67151b649de9bf73f03ef9d15`. Frontend lint, backend lint, Quality Gate and RB-034 context diagnostic passed. Unit tests: 2,301 passed / 4 failed in `orgContext.test.ts` (three stale mock/expectation cases) and `auth.diagnostics-endpoints.contract.test.ts` (obsolete DEMO expectation). The test contracts were corrected in the commits above; a new exact-head run is required.
- **E2E evidence from run 40870315832:** overall E2E job concluded cancelled. Core: 240 passed, 5 skipped, 1 failed (BRANCH-003 branch option was outside viewport). Browser UX: 3 passed, 1 failed; HTTP 403 resources occurred on `/crm/patients` and `/crm/treatment-plans`. Mobile design gate passed 16/16. The compact diagnostics, core checkpoint and Browser UX checkpoint were inspected; full trace/screenshot collections were not loaded.
- **Other branches / PRs preserved:**
  - PR #328 `fix/workspace-switcher-menu-overflow-20261026`, head `966512b54a2937472732e2c94d23fd819de2edb0`, OPEN. Its own CI [40843992280](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/40843992280) failed backend lint (`planGate.ts` references undefined `_res`) and one stale CRM security contract; E2E cancelled. It is not a green fix for the picker/403 failures.
  - PR #329 `security/rb029-patient-portal-history-envelope-20261026`, head `c2e5951ba631da1762bd3380c3bbc35c51953770`, OPEN. Quality Gate and lint/unit stages passed; E2E was cancelled. RB-029 remains open pending complete consumer/concurrent-writer audit, backup/rollback review and staging dry run/backfill approval.
  - PR #322 `dev-env/codespaces-bootstrap-20261025`, OPEN / DRAFT and intentionally isolated. Quality Gate passed; CI failed and Vercel reported a build-rate-limit error. It must not be merged into product code as part of this task.
  - PR #326 auth/diagnostics is already merged into main.
- The remote branch search shows many historical `cursor/*`, `audit/*`, `autonomous/*` and other branches; only the first 100 branch names were returned in the listing page. No branch cleanup was performed.
- **Local git status limitation:** no local DentVision1 checkout was mounted in this execution environment, so `git status` / local uncommitted changes could not be read. Remote PR/base/head and branch state were verified through GitHub. Do not infer that a local working tree is clean.
- **Canonical documents checked:** Operating Directive, this Context, Execution Plan and Log; Product DNA; Master Spec v5.0; System Map; IAM Role Matrix; Release Blockers; Kaspi Clinic Setup; Partner Economics; Release Checklist; RB-029 medical-history inventory. The canonical IAM model is active context → Organization/Branch → scoped role/permission → ownership/resource state → audit. The Master Spec requires organization and branch isolation, fail-closed deep links and negative authorization journeys.
- **Document discrepancies / constraints:** `docs/security/RB-029_MEDICAL_HISTORY_ENCRYPTION_INVENTORY.md` is an older source-only inventory and still describes the encryption implementation as outstanding; the open #329 candidate contains the structured-envelope portal-writer correction but is not merged. `docs/RELEASE_CHECKLIST.md` is dated 2026-07-22 and lists Neon for `DATABASE_URL`; this is not proof of the live provider. Do not claim Neon or any other DB host until the deployed environment is independently verified.
- **Kaspi contract:** `docs/KASPI_CLINIC_SETUP.md` explicitly says its sample HMAC webhook is a DentVision adapter contract for a compatible third-party gateway, not the official Kaspi Pay/acquiring contract. Official merchant documentation and live callback verification remain required. Clinic-cash manual confirmation cannot confirm platform SaaS/Academy/Shop payments.
- **Partner economics:** `docs/business/DENTVISION_PARTNER_ECONOMICS.md` remains the sole canonical economics policy; its settlement-first snapshots and transparent partner-net rules were reviewed and not changed.
- The checked-in System Map snapshot reports 69 mounted routers, 691 unique handlers, 653 registrations, 99 routes without a detected consumer, 150 Prisma models, 12 background jobs and 11 permission roles. Treat these as the document's generated snapshot, not as proof that all Master Spec workflows are complete.
- No production DB query/write, migration, PHI backfill, staging migration, production CORS/WebSocket inspection, Kaspi live callback, branch-protection change, merge or deployment was performed.

## 2B. Latest role-gate findings — 2026-10-20

- Last checked candidate: `794638197e17a0cbd46180ca1406c31e67839a1d`. Core E2E, browser UX, mobile design gate, Quality Gate, Android, Visual Agent, business-owner and organization-owner stages passed; role/context failed on route-policy, student landing and responsive UI findings. CLI smoke failed at installation/invocation; visual validation failure was downstream from incomplete role screenshots after serial-test abort.
- Follow-up fixes role-to-School routing for student effective roles, treats the existing public `/community` feed as public in role-policy tests, preserves partner `effectiveRole`, fixes measured 36px touch controls and clipped reminder labels, and preserves failure screenshots.
- Playwright CLI invocation is corrected against official CLI docs; development-only CORS includes the 127.0.0.1:3000 loopback alias with explicit tests. Production CORS allowlist is unchanged.
- These changes remain **UNVERIFIED** pending exact-HEAD CI. Keep PR #307 draft and do not deploy.
- Canonical register: `docs/RELEASE_BLOCKERS.md`, RB-003, RB-025, RB-026; history: `DENTVISION_EXECUTION_LOG.md`.

## 2C. E2E execution efficiency findings — 2026-10-23

- Workflow run 39962109509 used exact head `5bb2e385434e038519de186c672a99aa6f44da56`. Frontend lint, backend lint, Quality Gate, Android, and unit checks passed. Core E2E passed in 64 seconds; browser UX passed in 106 seconds; mobile design passed in 117 seconds. On prior run 39959200531, mobile design took 165 seconds. The current mobile evidence artifact was 19.5 MB compressed.
- The role/context matrix was still active after roughly 14 minutes without a reported gate result. It audits 71 declared routes across 16 roles plus discovered routes. The fixed 300 ms sleep after each route accumulated as artificial wait time.
- The role gate now waits for meaningful root content and the disappearance of a full-screen loading/auth skeleton. For forbidden routes it waits for the URL path to leave the protected path, with a bounded timeout; route, role, and negative-access assertions remain enabled.
- CI records per-gate duration/log location and an artifact manifest; full HTML/CLI reports are failure-only; passed mobile screenshots stay available for seven days. Summary extraction includes escaped literal `expect(` matches.
- The new commit supersedes run 39962109509 before its role gate completed. Results for that role gate and subsequent stages on the superseded SHA are **not verified**. Keep PR #307 draft, do not merge/deploy, and require checks for the latest exact head.


## 2D. Exact-head role-gate follow-up — 2026-10-23

- Candidate before this follow-up: `9f7efd2b6c1946f0f15ffdd8400d9439b31f8b29`; CI run `39965626810`.
- At inspection, frontend lint, backend lint, lint/unit/build, core E2E, browser UX, and mobile design gate had passed; Quality Gate and Android workflows were successful. The role/context gate was still running, so its outcome and downstream Visual Agent/business-owner/organization-owner/CLI/visual-release gates were not verified.
- This follow-up deliberately supersedes the in-flight run to remove successful-path DOM/HTML artifact bloat, replace fixed sleeps with state-based readiness checks, and reconcile conflicting control-plane document references. The prior role result is neither pass nor fail.
- The new branch head remains UNVERIFIED pending CI, E2E, browser/role, Visual Agent, partner lifecycle, CLI smoke, visual release evidence, and relevant platform checks on that exact HEAD. Keep PR #307 draft; do not merge or deploy.

## 2E. Exact-head release-gate triage — 2026-10-24

- Previous candidate: `f681f4b8f0784a1f8553da5612c58634593b2ab9`; workflow run `39970030360` completed on 2026-10-23. This run is evidence for that SHA only, not for the follow-up candidate.
- Passed on that SHA: frontend lint, backend lint, lint/unit/build Quality Gate, Android, core E2E, Browser UX, mobile design gate, business-owner journeys, organization-owner lifecycle and Playwright CLI smoke.
- Failed on that SHA: role/context gate (58 attempts failed), Visual Agent (3 failed, 44 passed) and visual release evidence validation downstream from missing role screenshots. The overall E2E job failed; no release-ready conclusion is allowed.
- **RB-031 root cause:** the page origin was `http://localhost:3000` while browser API calls used `http://127.0.0.1:3001`; WebKit still reported access-control errors for `/api/guest/session` and `/api/ai/proactive`. The previous API-only hostname change was insufficient. The follow-up aligns both browser and API loopback hostnames and updates direct probes; production CORS policy is unchanged.
- **RB-025 root cause:** the clinic `owner` label rendered `Руководитель`, while the canonical IAM role matrix requires `Владелец`. The follow-up changes only the display label, not the role/permission bundle.
- **RB-003 root cause:** the shared `Button asChild` wrapped its child in a React Fragment before passing it to Radix `Slot`, preventing classes/size from reaching the child anchor. The patient portal CTA was measured at 149×24. The diagnostics `Все` action used the extra-small variant and measured around the 36px threshold. The follow-up fixes child propagation, adds a focused component regression test and raises the diagnostics action to `min-h-11`.
- **Artifact evidence:** run `39970030360` produced a 186,463,087-byte aggregate Playwright artifact and 175,929,159 bytes of traces. Compact diagnostics were 2,548 bytes. Large failure traces were preserved; do not delete or suppress evidence. Inspect the bounded manifest first on the next run.
- **Candidate implementation commit:** `3da346f752defe23853031747dde9e9dda5abdac`. A metadata/state commit is created directly on top of this implementation commit; only the final branch tip is eligible for exact-head verification.
- `main` and production remain untouched; PR #307 remains draft. The new candidate is **UNVERIFIED** until GitHub Actions completes all required gates on its exact final SHA.

### Root-cause 5-Why summaries
1. WebKit network errors persisted because the page and API used different loopback hostnames; prior work changed only the API host, and direct probes still hard-coded localhost. Root cause: inconsistent CI origin canonicalization, not a reason to weaken CORS.
2. Owner identity failed because the frontend's owner display label drifted from the canonical IAM matrix. Root cause: duplicate presentation mapping was not reconciled with the role contract; permissions remain unchanged.
3. The patient portal link had no design-system hit target because `Button asChild` passed a Fragment rather than the actual child element to Radix `Slot`. Root cause: polymorphic component implementation violated its class/size forwarding contract; a component regression test now covers it.
4. The diagnostics action was below the intended touch-target floor because it used the extra-small variant without a minimum height. Root cause: one action had not adopted the existing touch-target convention; `min-h-11` corrects it without weakening the gate.

## 3. Status vocabulary
- DONE = implementation + workflow + verification evidence agree.
- PARTIAL = meaningful implementation exists but full workflow is incomplete.
- BROKEN = intended path exists but verification exposes a defect.
- UNVERIFIED = implementation may exist but evidence is insufficient.
- NOT IMPLEMENTED = capability absent or only scaffolding/UI exists.
- CONFLICT = sources disagree; resolve from current evidence.

## 4. Product north star
DentVision is one Dental Operating System and ecosystem for the whole dental industry, not a clinic-first CRM.

Clinics, professionals, patients/buyers, diagnostic centers, radiologists, medical laboratories, dental laboratories, suppliers, academies, lecturers, students, employers, job seekers and platform roles are first-class participants according to the implemented identity, organization, workspace and permission model.

Clinical graph:
`Patient → Diagnosis → Imaging → AI Findings → Treatment Plan → Appointments → Procedures → Lab → Materials → Documents → Payments → Communication → Follow-up → Outcome`

Cross-ecosystem graph:
`Professional / Organization ↔ Network ↔ Practice ↔ Diagnostics ↔ Laboratory ↔ Shop/Suppliers ↔ Academy ↔ Jobs ↔ Finance ↔ AI`

The UI uses progressive disclosure: the underlying ecosystem remains complete, while each user sees the context and next useful action relevant to their role and task.

AI action lifecycle:
`Intent → Context → Permission → Plan → Preview → Confirmation when required → Execute → Verify → Audit`

## 5. Verified repository state — 2026-10-25
- Current verified main HEAD: 6581695e91eb70c638bc0b94efb10773d8882dd9. Keep main unchanged while P0 verification continues.
- Current RB-034 candidate is PR #323 on security/doctor-agent-tenant-isolation-20261025. Candidate SHA d632bff595a749f6e926269c5dbdc4ab4e707d8d has its focused RB-034 diagnostic and Quality Gate green; the full CI run 40216825980 was in progress at the last query. This does not yet establish a green release gate.
- The stronger local signing fix uses canonical PersonRole scoped to the user's active organization, rather than a broad general-role allow-list. BIZ-009 now forwards the onboarding access token to the IAM-context request. Fresh exact-head CI must verify the follow-up.
- Local evidence on the pre-rebase repair: 245 unit-test files / 2,232 tests passed; frontend typecheck/lint passed; backend typecheck, lint and build passed; focused signing/visibility tests 5/5 passed; project-index validation passed; generated docs/SYSTEM_MAP.md remains in sync. These local results must not be reported as GitHub CI results for a remote SHA.
- Earlier E2E failure findings: PARTNER-001 result-signing 403, BIZ-009 missing Bearer header, and 55 failures among 168 role/context checks. Inspect new exact-head artifacts after the scoped-role and request-token changes.
- RB-033 is still a P0 release blocker: main protection was reported disabled with no required checks; a repository administrator must configure and verify required checks.
- The Render dentvision-api service deploys from DentVision1/main. The listed Render Postgres database is the unrelated suspended romantic-invitations-db; the deployed database provider/host remains unverified. Do not infer Neon from Prisma usage alone.
- No production deployment, database or migration was changed.

## 6. Known implementation facts
- `TreatmentCaseWorkspace` exists; full case lifecycle remains unverified/partial.
- Root `/` has a public-first Welcome path for anonymous users; authenticated entry must be evaluated against the current contextual Home/AI behavior rather than assuming a clinic dashboard.
- Diagnostics has real referrals, center/lab access checks, studies, files and AI-result flows.
- Auth middleware requires an active `UserSession` for protected users; the E2E regression verifies revoked sessions return 401.
- Branch-scoped IAM foundations exist across clinic, finance, diagnostics and inventory domains.
- `quality-gate.yml` is blocking; a failed release gate cannot silently produce a green workflow.
- `docs/SYSTEM_MAP.md` is generated from source and must be regenerated with `npm run system-map`/the repository's configured generator rather than manually edited.

## 7. Canonical economics
Use `docs/business/DENTVISION_PARTNER_ECONOMICS.md` only for pricing, commissions and settlement rules. Historical calculations must remain reproducible.

## 8. Required role/security matrix
Clinic: Owner, Administrator, Manager, Doctor, Assistant.
Partners: Diagnostic Center Owner/Manager/Operator/Radiologist as applicable; Medical Laboratory Owner/Manager/Operator; Dental Laboratory Owner/Manager/Technician/Operator as applicable; suppliers/academies and other supported partner roles according to current IAM.

For every role verify: allowed/denied actions, tenant isolation, branch isolation, invitations, disabled/revoked access, active-session enforcement, audit trail and privileged mutation safety.

## 9. Product-led growth directive
The product should reduce explanation and increase self-demonstration/value:
`Visitor → Interactive Discovery/Demo → Signup → Role/Goal → First Value → Trial → Payment → Upgrade → Expansion → Referral`

Priority capabilities:
- privacy-aware growth event vocabulary;
- role/goal onboarding using real IAM/org/branch/workspace state;
- First Value Engine targeting meaningful value in under 10 minutes;
- contextual Next Best Action;
- AI product-operator behavior within permission/risk/audit rules;
- contextual trial/upsell based on real entitlement and usage;
- transparent ROI/value explanations;
- privacy-safe patient/treatment-plan sharing loop;
- clinical-context links to Shop, Diagnostics, Dental Lab and Academy;
- management growth analytics using existing Finance/Analytics truth.

## 10. Canonical branch management contract
Branch management is part of the existing Organization/Workspace model. Do not create a separate branch product or organization model.

Owner entry point:
`Owner → Settings / Organization → Branches`

Capabilities:
- list active/archived branches;
- create, persist and edit branches;
- open/switch authorized branch workspace;
- assign/change/disable/revoke staff access;
- configure supported branch settings;
- inspect branch operational and financial status;
- archive/deactivate without destroying required history/audit records.

At minimum, branch-aware patient, appointment, inventory, invoice, expense and referral/diagnostic data must obey backend scope authorization where the domain supports branch scope.

Branch-aware AI includes active organization + branch context but never bypasses authorization.

## 11. Documentation consolidation rule
The canonical documentation set is intentionally small:

- Product DNA = quality law.
- Master Spec = product/system truth.
- Execution Plan = sequencing and Definition of Done.
- Context = verified current state.
- Execution Log = evidence/history.
- Partner Economics = financial policy.
- Specialized domain documents = bounded technical/legal/security contracts.
- Generated system maps = code facts.

Superseded product roadmaps, stale status snapshots and duplicate North Star/addendum documents must not compete with the Master Spec. They may be removed after repository-reference checks; useful requirements must first be incorporated into the canonical document.

## 12. Working rule
For each slice: **inspect → implement → test → fix → verify → document → continue**.

Do not repeat an audit when implementation can resolve the issue. Do not weaken tests. Do not invent a parallel architecture. Preserve the whole ecosystem and make complexity progressively discoverable.
- `4f540e4fc256779ad8598beebc898d206925322d` contains a focused odontogram UX refinement: desktop places the selected-tooth clinical context beside the curved upper/lower arches; mobile stacks it below. This is implementation evidence only until fresh exact-head CI/browser/visual gates pass.


## 2026-10-08 — Current verified checkpoint
- PR #302 remains open/draft and release remains UNVERIFIED.
- Latest code changes after the previous checkpoint: physical branch timestamp alignment across E2E factories, patient branch scope, branch API and IAM context discovery; AI workspace 36px descendant button target guard.
- These changes were driven by exact CI #3822 evidence: branch raw-SQL column mismatch caused cascading patient/appointment/clinical/IDOR failures; /me/contexts had the same stale timestamp query; Mobile Design Gate exposed undersized AI controls.
- Fresh exact-head CI/Quality Gate must be used for release decisions after the latest documentation checkpoint.

## 2026-10-08 — Marketplace context hardening
- Marketplace list/detail now enforce catalog audience at the route boundary for PUBLIC/PATIENT contexts; authenticated PATIENT is explicitly recognized by the content-access resolver.
- This addresses the exact CI #3822 patient-context professional-product exposure assertion without weakening the E2E contract.
- Fresh exact-head CI remains the release evidence source; release is still UNVERIFIED.


## 2026-10-08 — Final pre-CI SQL checkpoint
- Corrected Branch raw SQL to use `created_at`/`updated_at` while preserving `clinic_members.updatedAt` camelCase.
- Marketplace public/patient filtering includes a JSON-array type guard for legacy tag shapes.
- This HEAD is the fresh release candidate for the next full CI evidence cycle; no readiness is inferred yet.


## 2026-10-08 — Finance/Inventory branch scope checkpoint
- Finance and Inventory branch-scope SQL now use the physical `branches.created_at` timestamp column.
- Adjacent branch-related backend files were reviewed for the same confirmed stale Branch timestamp pattern; no additional confirmed production references were found in the checked set.
- Current exact HEAD requires a fresh full CI/E2E/design/role/visual cycle before any readiness decision.


## 2026-10-08 — Pricing permission correction checkpoint
- PR #302 latest exact HEAD is `22274262449d88b6e5be09eef2dc09b4e66d0ef9`.
- Diagnostic/laboratory pricing and catalog mutations no longer share the cashier-enabled billing guard.
- This is a security hardening change only; no release readiness is inferred until fresh exact-head CI/E2E/browser/mobile/role/visual evidence exists.

## 2026-10-08 — Payment refund authorization checkpoint
- Clinic-scoped payment refunds now require the canonical `billing.manage` permission resolved against the exact clinic scope.
- The earlier member-only refund authorization path is removed.
- The latest exact PR #302 HEAD is `96c599643757e64b9a0a2a6fd2ecbde96b6ed048`.
- Release remains UNVERIFIED until fresh exact-head CI/E2E/browser/mobile/role/visual evidence exists.

## 2026-10-08 — Academy/Diagnostics policy checkpoint
- Academy course CRUD uses scoped `academy.manage` and active Academy organization context; course create derives Academy/lecturer ownership and update/delete reject foreign Academy rows.
- Academy format catalog routes and commerce registration now apply the canonical content-audience policy.
- Diagnostics referral clinic authorization now translates domain Clinic.id to canonical Organization.id through `assertClinicOrgAccess`.
- Latest documented HEAD: `da864b717d63d9a1a26bca14a1b6fd2978e41e96`.
- Fresh exact-head CI is pending; release remains UNVERIFIED.

## 2026-10-08 — Subscription finance checkpoint
- Generic subscription payment creation now requires scoped clinic billing authority and an exact server-derived plan total.
- Subscription settlement repeats the plan/amount invariant before activating the target clinic subscription.
- Latest documented HEAD: `a3c6f22b49475de8606a23ae1c1b1fa432df5028`.
- Release remains UNVERIFIED pending exact-head CI/E2E/browser/mobile/role/visual evidence.

## 2026-10-08 — Verification checkpoint
- Local full Vitest on the preceding exact branch state passed: 727/727 test suites, 2059/2059 tests.
- Current GitHub Quality Gate #5011 is green for `be7913e8d9c078d94fa96c4e11d342519a397138`.
- Current CI #3920 is still running its lint-test and E2E/browser/mobile/role/visual chain.


## 2F — E2E runner output stability — 2026-10-25

- Verified baseline `main` HEAD: `d273a4ecdd1daf8b3269d223c06a7a9c43a162e7`. The CI run `40183562189` for that exact SHA passed frontend lint, backend lint, TypeScript/build/system-map checks and unit tests, but the E2E job failed. Core E2E had 7 failures; role/context failed; business-owner journeys failed; organization-owner lifecycle hit a test timeout. The run is not release evidence for a passing candidate.
- The repository already has an isolated GitHub Actions test environment: PostgreSQL 16, E2E-only database sync/migrations/fixtures, local frontend/backend processes, Playwright Chromium/WebKit, and separate core, UX, mobile, role, visual and owner gates. Do not create a duplicate CI/E2E system.
- Confirmed runner bottleneck: `quality-scripts/run-e2e-gate.sh` used `tee` to stream the complete verbose Playwright output into Actions logs. The same main run uploaded 142.63 MB of traces and 155.26 MB of HTML/CLI artifacts after failures, despite also producing a compact diagnostic summary.
- Candidate change on `test-env/compact-e2e-output-20261025`: preserve complete per-gate logs on disk, print a heartbeat every 20 seconds, print a short success summary or at most 80 high-signal failure lines, and preserve the original command exit status. Shell syntax and success/failure exit-code behavior were checked locally with mock commands.
- Candidate verification status: **PENDING exact-head GitHub Actions CI/E2E**. This branch is isolated from `main` and the existing integration/security branches. Do not merge or deploy until the new exact-head run completes and all relevant gates are reviewed.

## Follow-up audit — 2026-10-26

- **Active implementation repository:** `drtamirlan911-cell/DentVision1`; keep separate from `DentVision-`, the simplified prototype.
- **RB-034 baseline:** candidate `security/doctor-agent-tenant-isolation-20261025` at `a539bad954795adbea59399e4bd6eae139ac7f6a`; CI run `40223952465` failed only at the full role/context design gate while backend/frontend lint, unit/type checks, Quality Gate and dedicated RB-034 context diagnostics passed.
- **Verified issues:** 24px Medical Card search target at desktop; E2E role expectations drifting from canonical pages for public Community, partner personal settings, ADMIN/MANAGER BI and assistant lab coordination; read-only `billing.read` exposing Finance/Cashier; Patient Portal lacking a role-context guard; global SUPERADMIN bypassing Supplier context.
- **Remediation candidate:** role policy, billing page derivation, Patient Portal guard, supplier guard and search hit target updated with regression assertions. This is pending CI evidence, not release-ready. Do not close RB-034 before a fresh full gate passes on the exact new HEAD.
- **Release policy:** do not merge while the full gate is red or modify production for these tests. Main branch protection remains a separate manual admin action unless verified through GitHub settings.


### 2026-10-26 — Exact-head role/context verification follow-up
- Current verification branch: `security/doctor-agent-tenant-isolation-20261025`; prior candidate `277bc824aa8e6ec90fd3f280ac9b026a14570454` passed backend/frontend lint, 2,240 unit tests, Quality Gate, dedicated RB-034 IAM-context diagnostics, core E2E, Browser UX and mobile design; role/context was still running when its test policy was reviewed.
- The next candidate corrects the anonymous route matrix for the documented public `/patient-portal` login/registration entry. It asserts the public entry and real login hand-off while preserving the authenticated non-patient redirect and guest denial at clinical APIs.
- Fresh exact-HEAD CI is required after this change. RB-034 and release readiness remain OPEN/NOT READY until all required security, role/context, Visual Agent, business-owner and organization-owner gates pass together.


## 2026-10-30 — PR #330 exact-head re-audit and correction checkpoint
- Active remote candidate remains `fix/d1-d10-trial-archive-signing-api-20261029`, PR #330. Reviewed pre-correction HEAD: `6b02e31eba480084ba57d481b130fcafafe037f5`; `main`: `ac913cc3389a294d0b135a852b035ddddb1018ca`. Local checkout was not mounted; local git status is unknown and must not be described as clean.
- Exact-head run 41004898403: backend/frontend lint, TypeScript/build, system-map validation and Quality Gate passed; unit tests were 2,316/2,326 with 10 failures. Three were stale static assertions in the trial/archive contract test; seven were Express referral middleware mocks without `method`. Candidate test updates correct the assertions/fixtures without relaxing runtime guards.
- Organization archive permission was rechecked against the canonical IAM matrix. Generic clinic `admin` / `org_admin` are daily-admin roles, not organization owners; the candidate removes them from the archive allow-list while retaining self-service Supplier/Academy owner roles and specialized partner-owner roles.
- Exact-head E2E remains failed/incomplete: core 240 pass / 5 skipped / BRANCH-003 viewport timeout; Browser UX 3 pass / one failure with 403 on `/crm/patients` and `/crm/treatment-plans`; mobile design gate succeeded (15 pass, one flaky WebKit navigation); role/context was cancelled and downstream gates skipped. The failing API paths behind the 403 are not present in the compact artifact and remain unresolved.
- PR #328 (workspace picker), #329 (RB-029 portal PHI envelope), and #322 (Codespaces) remain open on their own branches. Their refs were rechecked; no changes were copied, merged, closed or overwritten.
- No merge, staging/production migration, production DB write or deployment. Release remains NOT READY.
- Next checkpoint: validate the new corrective commit by exact-head CI; then resolve the 403s from endpoint-level backend/browser evidence, and independently complete staging/production release gates.
## Main CI follow-up — 2026-10-26
- Inspected exact-head CI for `main` at `ac913cc3389a294d0b135a852b035ddddb1018ca`: backend lint, frontend lint, lint-test and Quality Gate passed; E2E was still running during this inspection.
- The core gate completed 240 tests and skipped 5, but BRANCH-003 timed out because the created branch option was outside the visible viewport in the workspace picker. Browser UX independently reported HTTP 403 resource errors on `/crm/patients` and `/crm/treatment-plans`. These must be fixed rather than ignored.
- Candidate change in `fix/workspace-switcher-menu-overflow-20261026` makes the whole picker scrollable and constrains its height to the viewport. Pending PR/CI; this is not yet a verified fix.
- `RB-029` remains OPEN; no production database read/write, medical-history backfill, or deployment was performed.
- Follow-up in PR [#328](https://github.com/drtamirlan911-cell/DentVision1/pull/328): the picker now opens above its trigger when necessary and scrolls the entire menu within the available height. The UX smoke collector was hardened to dispose per-route listeners and report the URL path/status for failing API responses. Exact-head CI remains pending.
- BRANCH-003 follow-up: PR #328 removes the inner workspace-only scroll area so that one outer viewport scrolls both workspace and branch options. Await exact-head CI before marking the UI defect resolved.
- PR #328 CI finding: the branch test helper previously used `clinicMember.findFirst({ userId })`, which could select an arbitrary membership rather than the E2E Clinic A fixture shown in the UI. Candidate correction resolves Clinic A by fixture name, confirms OWNER membership, then uses that clinic's canonical Organization ID for branch list assertions. This removes dependence on DB row order; exact-head rerun remains required.
- PR #328 CI run `40345409642` confirmed the Browser UX 403 path as `GET /api/crm/{clinicId}/treatment-plans` from both Patients and Treatment Plans. Its route has both permission and clinic-scope 403 branches; next diagnostic candidate records only generic JSON `code` / `error` fields to identify the denial without logging arbitrary response or patient data.
- In the same run, branch-management tests queried legacy `clinicId` after creating branches through the canonical Organization flow. Candidate test change now queries the canonical organization scope; rerun needed before treating branch picker as verified.
- Latest PR #328 Core E2E identified two stale `clinic!.clinicId` references inside the branch-management fixture's subscription upsert; the new fixture queries `prisma.clinic` directly, so that property is undefined. Candidate correction consistently uses validated `ownerClinicId`. Await exact-head CI before marking this test block or the picker fix verified.
- Scoped session-hydration candidate in PR #328: `/api/auth/me` previously returned the first clinic membership even when the JWT was scoped to another clinic. On page reload, frontend clinic ID could then disagree with token scope and trigger valid `CLINIC_MISMATCH` 403 responses. The candidate now returns only the membership matching authenticated `user.clinicId`, and returns null rather than another membership when the active token is not clinic-scoped. Exact-head CI/E2E remains pending.
- UX diagnostics are non-blocking: API error status/path is recorded immediately; generic `code`/`error` fields are appended asynchronously with bounded lengths. The release gate no longer waits on arbitrary error-response bodies to finish.
- CI wrapper review in PR #328 found that `quality-scripts/run-e2e-gate.sh` executed each release-gate command once into its durable log and then launched the same command a second time to produce filtered output. This duplicated browser work/side effects and overwrote the first exit status. Corrected the wrapper to summarize the existing log file instead; exact-head CI must verify the single-execution runner and all remaining gates.
## 2026-10-26 — RB-029 Patient Portal history writer follow-up
- Audited current main `ac913cc3389a294d0b135a852b035ddddb1018ca` against the historical inventory in `docs/security/RB-029_MEDICAL_HISTORY_ENCRYPTION_INVENTORY.md`.
- Found the patient portal profile writer still used `encryptField(String(body.medicalHistory))`; object payloads would become `"[object Object]"` before encryption. Candidate branch `security/rb029-patient-portal-history-envelope-20261026` now uses the shared `encryptMedicalHistory` codec and rejects caller-supplied legacy ciphertext / reserved envelope payloads.
- Added `dentvision-backend/src/modules/patient-portal/patientPortal.history.contract.test.ts` to pin the route-to-codec contract. Shared codec round-trip tests already exist in `dentvision-backend/src/lib/phi.test.ts`.
- This is a narrow consumer-path fix; RB-029 remains OPEN pending exact-head CI, full reader/writer/concurrency audit, backup/rollback review, a read-only staging dry run and explicit reconciliation. No database was queried or modified; no backfill or deployment was performed.
## 2026-10-26 — Full E2E evidence and branch-scope fixture correction
- PR #329 exact-head CI run `40363016216` passed frontend lint, backend lint and `lint-test` (18 steps); the core E2E suite reported 237 passed, 5 skipped and 4 failed. All four failures were branch-management scenarios, and the shared helper failed after successful HTTP 201 creation/UI rendering because it listed the new organization-level branch through the legacy `?clinicId=` API scope.
- Corrected `e2e/tests/branch-management.spec.ts` on this candidate using the organization-scoped setup and `/api/branches?organizationId=...` read already introduced on PR #328. This keeps assertions strict and verifies canonical persistence rather than treating an organization branch with nullable `clinic_id` as absent.
- Exact-head CI must rerun; do not infer the later mobile/role gates passed based on the previous run. The E2E continuation on the superseded SHA was still running Browser UX when inspected.
- RB-029 remains OPEN. No database query/write, backfill or deployment was performed.
## 2026-10-26 — RB-029 API envelope-input guard
- Further source review of the structured medical-history codec found that idempotent internal envelope handling must be paired with strict HTTP input guards. The canonical Patient create/upsert and PATCH routes could otherwise accept a client-supplied root `__dentvisionEncryptedV1` value and pass it through as if it were service-produced ciphertext.
- Code candidate committed as `2368ff723efd5ea02349fd39dfec47c6ff87360e` on the existing RB-029 branch. It adds `isClientSuppliedEncryptedMedicalHistory` and applies it at Patient Portal profile update and canonical Patient create/update boundaries. Root `ENC:` values and reserved envelope markers are rejected; normal structured values and nested clinical fields remain supported.
- Regression coverage added for the shared validator and all three route write boundaries. Await exact-head CI; RB-029 stays OPEN. No database access, backfill, staging write, or deployment performed.
## 2026-10-26 — RB-029 malformed envelope fail-closed hardening
- Source audit found that `decryptMedicalHistory()` recognized a V1 envelope only when `__dentvisionEncryptedV1` already contained an `ENC:`-prefixed string. A malformed value under this reserved root key could otherwise be returned as if it were legacy plaintext JSON.
- Added explicit reserved-marker detection. Valid internal V1 envelopes remain idempotent; malformed reserved markers now throw a bounded, non-PHI error on both encode and decode. Added regression coverage for malformed string and numeric marker values.
- Exact-head CI is required before this candidate is considered verified. No database was queried or modified, and no backfill, migration, staging operation or deployment was performed.
## 2026-10-26 — CI correction: type-safe PatientCreated payload and no-key envelope guard
- CI run `40381667033` for head `d6838bb87b1e4f8fa1b79d3e1639d9e3b3202a12` failed backend TypeScript at `aiEventBridge.ts(36,56)`: the payload interface lacked the index signature required by the durable event bus. The same head passed frontend lint, unit tests and Quality Gate.
- The candidate now makes `PatientCreatedPayload` compatible with `Record<string, unknown>`, and `decryptPatientFields()` passes reserved markers through the shared fail-closed codec when the key is unavailable. A regression test covers malformed reserved markers in that no-key path. Fresh exact-head CI is required before verification.
## 2026-10-26 — Reduce PHI in durable PatientCreated AI events
- The legacy patient-created event no longer includes the complaint narrative. The durable AI event and queued AI Employee tasks now receive only `patientId` and `hasComplaints`; the action handler re-reads the patient using both patient ID and clinic ID, then decrypts history in memory.
- AI action/notification text no longer echoes patient names or complaint text. Focused tests cover the non-PHI event rule contract, clinic-scoped lookup, and absence of raw complaint text in action results.
- This is a scoped derivative-PHI improvement, not RB-029 closure. Other event payloads with clinical fields, notification/AI transcript retention and all-consumer/concurrency review remain open. Exact-head CI is pending; no database operation or backfill was run.

## Role/E2E triage — 2026-10-30
- Exact failing baseline inspected: CI [41041393534](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41041393534) on `dec269318de4b7fd090d898315f7b58aaac63988`. Core E2E 243 passed / 5 skipped; Browser UX 4/4, mobile design 16/16, business owner 11/11, organization lifecycle 7/7 and CLI smoke passed. Role/context: 103 passed, 37 failed, 28 skipped. Visual Agent: 45 passed, 3 failed.
- Artifact review found repeated 403s from clinic LAB's page because `useDataQuery` launched patient, visit, file, inventory, promotions, booking and waiting-list queries without checking effective permissions; the legacy lab API router also incorrectly required `patient.read` / `appointment.read` for lab-order reads. Fixes are now on this existing PR branch: query enablement follows effective permission keys; lab-order read/status endpoints use `lab.read` / `lab.write`; the LAB screen exposes only actions allowed by its permission set and updates status through the dedicated status endpoint.
- The role gate found an unlabeled file input on `/diagnostics/referrals/new`; `FileUploader` now gives it a stable name and accessible label. The test route `/school/course/e2e` requested a nonexistent course; E2E seeding now creates a deterministic general-audience course with ID `e2e`.
- The prior run also recorded isolated `401 GET /api/auth/me` errors for some sessions. These are not yet explained or marked fixed; inspect the next exact-head artifacts. Do not weaken the gate or suppress 4xx diagnostics.
- Code commits in this follow-up: `3fc41805a03c2d0e3a8f21babfa8c904cb2e1f5e` (accessible file input), `7357b67d8eac427c9b4e16ca4d153aec7a6bc3d3` and `99a70f12e2b94a6c1bb4c8060e3c39b554dbb55a` (permission-gated queries), `0a2c819cd3b13f2e38017fbe5a0e948754b6d277` (lab API RBAC), `035fe8305385822fe907ff01ab0cdb61989ba1df` / `53c3ebfabe6c49ed16420056104eaff1204c18e3` (lab UI/status API), and `55e581e1fbecb2840a084f951a89bb636303f46b` (general Academy fixture). The final current code head before this documentation-only commit is `99a70f12e2b94a6c1bb4c8060e3c39b554dbb55a`.
- Next action: verify the live PR head, run fresh exact-head CI, inspect remaining 401/403/404 artifacts, and fix only confirmed causes. No test has yet verified these new changes. `main` remains unchanged; no staging/production migration, PHI backfill or deployment was performed.


## 2026-10-30 — Zod compatibility investigation handoff

- User requested that progress/findings be committed to the repository rather than left only in chat. This checkpoint is recorded on the existing PR #330 branch; no new branch or PR is created.
- Source inspected at the active branch ref: `dentvision-backend/package.json` declares `zod: ^3.24.2` and backend TypeScript `^5.7.3`. This is evidence of the currently declared dependency range only; it does not establish the installed lockfile version or compatibility with Zod 4.
- Root `package.json` does not declare Zod as a direct dependency. Do not upgrade the backend to Zod 4 based only on the manifest. First inspect lockfile resolution, all backend Zod APIs/refinements/transforms, schema inference/type usage, and the exact CI failure that motivated the compatibility check.
- No Zod upgrade, lockfile edit, application-code change, test run, or CI rerun is claimed in this checkpoint. Preserve the existing Zod 3 contract until a compatibility audit supports a minimal patch.
- Release state remains NOT READY. PR #330 remains the only active integration target; `main` must remain unchanged. Do not merge, deploy, run staging/production migrations, or perform PHI backfill without the documented gates and approvals.


### Zod lockfile resolution — 2026-10-30
- Follow-up inspection of `dentvision-backend/package-lock.json` (lockfileVersion 3) confirms `node_modules/zod` resolves to `3.25.76`, within the declared `^3.24.2` range. This is the repository's committed lockfile resolution at the active branch ref.
- GitHub code search returned no indexed source matches for the attempted Zod queries; this is a search-index limitation, not evidence that the backend has no Zod consumers. Continue the API-usage audit using the repository tree/source files before changing dependencies.


## 2026-10-30 — Latest role/Academy/Safari evidence handoff
- Historical run 41041393534 artifacts were inspected. Laboratory had repeated 403 responses on patient, lab-order, medical-visit, file and CRM read endpoints; Academy/School course route returned 404 for /api/school/courses/e2e; WebKit role journeys had access-control page errors on guest-session, IAM-context, AI-proactive and diagnostics-referral requests. Historical role gate: 103 pass / 37 fail / 28 skipped; Visual Agent: 45 pass / 3 fail.
- User-reported Academy/School Course interactive control measures about 92×16 px. Historical text artifacts do not verify that exact element/geometry; locate it in fresh screenshot and DOM geometry before editing. Do not reduce the 36px target rule.
- Current PR #330 head at inspection: fd0b34730c0f65877b18908353a3afdede94c22f. Quality Gate 41099779415 passed; CI 41099779548 and RB-034 diagnostic 41099779647 were still running. E2E had not started, so current-head role/Safari results remain unknown.
- Next: inspect fresh exact-head artifacts, validate Academy fixture, capture Safari request + OPTIONS/preflight + CORS response headers, and resolve least-privilege causes for any 403s. Keep RB-003/RB-025/RB-031 open. No main merge, deployment, or database operation.

## 2026-10-31 — D1 expiry lifecycle consistency follow-up
- On PR #330 / `fix/d1-d10-trial-archive-signing-api-20261029`, source review found two remaining admin paths setting `Clinic.active=false` when subscription status was changed to `expired`. Centralized the distinction so expiry leaves `Clinic.active` untouched, while explicit suspension still deactivates it. Added runtime and route regression tests.
- The previous exact-head run [41141555818](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41141555818) had Core E2E, Browser UX and Mobile Design successful; Quality Gate and RB-034 passed. Role/Context was still reported in progress at inspection, with no failure conclusion available. The new commit requires a fresh exact-head rerun.
- No staging/production migration, database write, PHI operation, Render variable change, merge to `main` or production deployment was performed. Release remains NOT READY.


## 2026-10-31 — Exact-head Role/Context failure analysis
- PR #330 candidate HEAD at the time was `d4cc70d0e50a8edb5c48a059a17ea8f5536a8606`. CI [41143882152](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41143882152) passed 2,378/2,378 unit tests, backend/frontend lint, TypeScript, Core E2E, Browser UX, Mobile Design, Visual Agent, business-owner and organization-owner gates; Quality Gate [41143881924](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41143881924) and RB-034 [41143882023](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41143882023) passed.
- Role/Context failed because its request tracker retained many API requests as pending. The checkpoint artifact [13022010150] and nested Playwright network trace [13022011243] show these calls returned HTTP 200 and response bodies, commonly in ~80–170 ms. The correction uses stable method+URL counters (including duplicate request counts) and excludes only long-lived EventSource/SSE from the finite-request drain check.
- This is a test-harness correction only. Authorization/redirect failures separately listed in the role run (including `/support`, `/bi`, `/security`) are not treated as resolved and will be rechecked on the next exact-head run.
- No `main` merge, production deploy, migration, database change, PHI operation or Render environment edit.


## 2026-10-31 — Role/Context and patient-selection follow-up
- Exact-head CI `41169303762` on `d0a5bc6c030fc3adcac4e13ee9cedffb2cc3e9f9` passed Core E2E, Browser UX, Mobile, Visual Agent, Business Owner, Organization Owner, CLI smoke and visual evidence. Quality Gate and RB-034 passed. Role/Context was the only failed stage.
- The existing PR #330 candidate now scopes E2E request draining to the active document and same-origin lazy JS loads, separates old-document navigation aborts from genuine same-document failures, and removes request draining after a forbidden-route redirect.
- PlanAccessBanner dismiss targets now meet the 36×36 minimum. Normal patient-card selection passes the same least-privilege chart/billing access options as the deep-link path.
- No authorization was broadened. The WebKit diagnostics laboratories access-control error, D1/D2 staging verification, RB-029, D5, D9 and D10 remain open. Overall release remains NOT READY.


## 2026-10-31 — PlanAccessBanner unit-test mock correction
- CI `41173435676` confirmed 2,378 tests passed; only the added PlanAccessBanner suite failed during module import because its mock omitted `initReactI18next`. The test now uses a partial `react-i18next` mock preserving real exports and overriding only `useTranslation`. The next exact-head run must confirm the suite.

 
## 2026-10-31 — D1 null trial-deadline repair (PR #330)
 
- Re-audited the 30-day expiry contract after confirming canonical CLINIC authentication hydrates the linked legacy clinic ID before `planGate`; the earlier organizationId concern was not a confirmed bypass.
- Confirmed a separate edge case: a non-DEMO clinic subscription with `status='trialing'` and `periodEnd=NULL` had no finite deadline. The privileged subscription upsert route accepts an omitted periodEnd, and the access resolver previously fell back to Clinic.createdAt only for legacy DEMO clinics.
- The resolver now uses `Subscription.createdAt + 30 days` for a trialing subscription with no periodEnd, persists the derived deadline, and still uses Clinic.createdAt for legacy DEMO rows. Existing explicit periodEnd values are never reset.
- The legacy-trial migration now backfills non-DEMO trialing rows with null periodEnd from Subscription.createdAt. Regression tests cover expired and still-active windows plus migration SQL. The existing migration remains unapplied in staging/production.
- Parent candidate `0093f7e974b7cb6f0b79c7734125a99394b78fcb`: Quality Gate and RB-034 passed; lint/unit/build, Core E2E, Browser UX and Mobile Design passed. Role/Context was still running when this follow-up superseded the parent run; its result is not claimed. The diagnostic collector also preserves React console arguments so any future missing-key warning retains its component-owner stack.
- Fresh exact-head CI, Quality Gate and RB-034 are required for the resulting commit. D1 remains OPEN until approved staging verification proves post-expiry positive reads and rejected writes.
- No staging/production migration, database write, PHI backfill, Render environment change, merge to main or production deployment was performed.


## Current execution follow-up — 2026-10-31

PR #330 remains the sole integration branch. SHOP-013 buyer cancellation source work is added for unpaid cash-on-delivery orders only; online-payment cancellation remains blocked pending verified provider refund support. Do not merge until the updated exact-head CI/E2E and all release gates pass. Production, staging databases and PHI backfill remain untouched.


## RB-029 AI history boundary follow-up — 2026-10-31

AI transcript persistence already uses application-layer encryption for new AIMessage rows and AISession message mirrors. PR #330 further scopes thread listing by active workspace and adds authentication/decryption/bounded pagination to the legacy history endpoint. RB-029 remains OPEN: explicit learned preferences can retain free-form phrases, Patient medicalHistory legacy rows need approved dry-run/backfill, and backup/key/retention and downstream PHI audits remain incomplete.


## RB-029 AI memory protection follow-up — 2026-10-31

New short/session/long AIMemory writes are now encrypted in a versioned JSON envelope through MemoryEngine; reads decrypt and legacy plaintext remains supported for staged backfill. Explicit free-form learned facts no longer mirror across clinics; generic style preferences remain global. Existing records are not backfilled; RB-029 remains OPEN.


## CI role-gate follow-up — 2026-10-31

CI 41186233177 exposed a browser-gate environment issue: role-1280 reported pending Vite lazy-module source requests and finite API requests at the 20-second drain boundary. The next run will serve the compiled frontend using vite preview rather than on-demand transforms. Route coverage and 700 ms network quiet criterion are unchanged; RB-024 remains open pending exact-head verification.


## 2026-11-01 — Exact-head Role/Context E2E analysis

- Verified PR #330 head `75b0efd27c90971e3b91e71eb085c02a643d75b8`; CI run [41191847670](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41191847670) ended `cancelled`. Its Role/Context gate ran about 48 minutes and reported 127 passed, 7 flaky and 6 failed.
- The six final failures were reported by the request-drain wait: pending current-document API and lazy-loaded script requests (including `/api/auth/me`, AI history/thread endpoints, notifications, DentCash wallet and frontend chunks). The compact checkpoint classified these as UI/WAIT; this evidence alone does not prove API 4xx/5xx or CORS failures. HTTP, requestfailed, console, page-error, RBAC and tenant assertions remain separate hard checks.
- Core E2E, Browser UX and Mobile Design completed successfully; Visual Agent also completed successfully. Quality Gate [41191847732](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41191847732) and RB-034 diagnostic [41191847668](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41191847668) passed. The overall CI workflow is not green.
- The full 16-role × declared/discovered-route authorization and screen matrix remains on `role-1280`. This follow-up reduces only repeated responsive-route samples on the other viewport projects; all 8 role viewport projects, 16×8 screenshot evidence requirements, 36px hit-target checks, failed-request checks, HTTP checks, page/console errors and tenant-boundary assertions remain in place. Mobile Design and Visual Agent remain separate.
- Added request resource type, pending age and response status/content-type/timing diagnostics to the drain failure message. Completion remains driven only by the Playwright request lifecycle events; requestfailed and HTTP status assertions remain independent hard failures.
- **Verification pending:** run the complete exact-head CI after this change. RB-024/RB-025 remain open until the same full role, visual, owner and release gates pass. Release remains NOT READY; no staging/production database, PHI, migration, deployment or `main` merge was performed.


## 2026-11-01 — D1 direct clinic-payment API boundary

- Source audit against the 30-day read-only contract found a bypass in `POST /api/payments`: clinic cashier payment creation verified clinic membership/role and invoice/appointment ownership, but did not resolve subscription write access. Direct API callers could therefore create new clinic payment intents after trial expiry even though CRM/invoice routes had `blockClinicWrites`.
- Added a shared clinic-payment scope resolver and subscription write guard. The guard blocks new clinic cashier payment intents, clinic-owned refunds and staff-entered static-mode confirmations with `402 SUBSCRIPTION_EXPIRED`; ownership checks run before revealing trial state.
- SaaS subscription checkout remains available after expiry. Provider-backed API settlement and authenticated provider callbacks remain available to finish already-paid external transactions; the clinic cannot create new clinic operational/payment intents or manually settle a static cash payment while read-only.
- Added isolated route regression tests for expired clinic cashier denial, allowed renewal checkout, expired static-confirm denial and expired clinic refund denial. Exact-head CI is pending.
- D1 remains OPEN pending exact-head CI and approved staging proof of post-expiry reads/blocked writes. No staging/production database, migration, payment account or live callback was touched.


## 2026-11-01 — Payment source-contract matcher correction

- Exact-head CI [41255902538](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41255902538) on `ac67ddb67b3f3f64a94a9ece701c9d8adbd127d6` passed frontend/backend lint, production build, TypeScript, generated-index validation, SYSTEM_MAP reconciliation, Quality Gate and RB-034.
- Unit tests reported 2,415 passed / 1 failed. The failure was `refund.service.test.ts`'s source-shape assertion still searching for the former inline `if (meta.clinicId && ...)` implementation after clinic scoping had been extracted into `clinicPaymentScope()`. The new runtime payment-route tests themselves passed (24/24).
- Updated the source-contract assertion to verify the current helper recognizes server-selected clinic provider/reference scope, and that clinic billing authorization runs before the generic payer-owner fallback. No runtime permission check was relaxed or removed.
- A fresh exact-head full CI is mandatory. Release remains NOT READY; no staging/production operation or `main` merge was performed.


## 2026-11-01 — legacy clinic-payment scope fail-closed

A second edge case was found in historical clinic payment ownership: when a payment was clearly clinic-scoped by its immutable provider/reference/merchant marker but its legacy metadata lacked `clinicId`, the scope helper returned null and generic `meta.userId` ownership could be considered. Updated `assertPaymentOwner` to recognize clinic-scoped records first and reject any record that cannot resolve its clinic scope. Added a route regression test for a legacy `clinic_kaspi` payment with a matching userId but missing clinicId. Exact-head CI is required; no financial rows were modified.

## 2026-11-01 — D1 clinic → dental laboratory assignment bypass

Source review found that `labPlatformRouter` is intentionally mounted before clinic `loadClinicAccess` / `blockClinicWrites`, so a laboratory owner can continue processing an already-assigned case after the clinic trial expires. Its sibling `POST /platform/assign`, however, is a clinic-originated write and had only checked the caller's clinicId and the existence of the LabOrder; it did not require `appointment.write`, confirm clinic membership, check subscription write access or enforce branch visibility.
Added `requirePermission('appointment.write')`, a fail-closed clinic-membership + subscription helper, branch-scoped order lookup, and an active-laboratory check specifically to `/platform/assign`. Laboratory dashboard, status and technician workflows are intentionally not gated, preserving completion of existing partner work.
Added contract regressions for the clinic assignment boundary and for preserving laboratory-owned work. D1 remains OPEN pending exact-head CI and approved staging verification; no database, PHI, migration or live partner workflow was touched.
## 2026-11-01 — D1 medical-laboratory clinic-side write boundary

Source audit found the medical-laboratory child router is mounted before the parent clinic plan middleware. Its clinic-originated POST /orders plus clinic-side status/results/verify/interpretation mutations could write after expiry. The same endpoints are also used by the active LABORATORY organization context to process existing partner work.
Added a clinic-actor subscription guard to new medical-lab order creation and to every order mutation after its scoped access check. Order creation now requires the currently active clinic context; a body clinicId cannot override it. Active LABORATORY context and SUPERADMIN remain able to complete already-assigned partner workflows; GET/read routes remain open.
Added route-contract tests covering all write routes and the laboratory-context exception. D1 remains OPEN pending exact-head CI and approved staging verification. No database, PHI, migration, live specimen, or partner workflow was operated.
## 2026-11-01 execution checkpoint — PARTNER-003

Implemented and added to the exact-head E2E suite: a clinic creates a canonical LabOrder and assigns it to an independent dental-lab organization; the dental-lab owner sees it in the partner dashboard, sees the team, assigns a technician, progresses the order through sent → in production → try-in → adjustment → ready → delivered, reads the durable event history, and the originating clinic sees the delivered status. A different laboratory is denied access.

The event-log schema is reconciled with one shared runtime helper used by clinic and partner writers. The helper adds the note column when absent and makes the initial fromStatus nullable. A forward migration records the same correction for already-deployed schemas. The migration has not been applied to any live database.

PARTNER-003 verifies only the current basic handoff and production path. It does not prove QC sign-off, remake authorization, shipping/dispatch, service catalogue/pricing administration, independent invoice/settlement/payout, durable idempotent notifications, AI exception surfacing, or the complete owner/manager/technician permission matrix. D10 remains OPEN.

## 2026-11-01 — D10 delivery/settlement boundary correction (candidate update; CI pending)

- Active target remains the existing PR #330 / `fix/d1-d10-trial-archive-signing-api-20261029`; parent HEAD `b43b3c01b229b21c1fa2cda7d149c55486bb4e42`, base/main `ac913cc3389a294d0b135a852b035ddddb1018ca`.
- Parent HEAD CI `41280138666`, Quality Gate `41280138667` and RB-034 `41280138692` passed. These results predate this update; exact-head checks must rerun.
- Removed commission/wallet/ledger writes from the delivered status subscriber and the dead duplicate clinic route block. Removed the obsolete delivery-only `recordDentalLabOrderEconomics` service and its unit test.
- PARTNER-003 adds a DB-level negative assertion: delivery must not create a DENTAL_LAB `partner_economics` transaction or attached ledger entries.
- Canonical policy is settlement-first. There is no approved dental-lab invoice/payment/settlement contract or callback; no replacement Kaspi/platform payment path was invented. D10 remains OPEN pending the full commercial lifecycle and owner/manager/technician matrix.
- Existing financial history is preserved untouched. Historical DENTAL_LAB rows require read-only reconciliation against external proof of payment before any separately approved corrective action.
- No staging/production DB operation, migration, PHI backfill, environment change, deployment or main merge was performed. Local checkout is not mounted; local git status/tests are not claimed.


## 2026-11-01 — RB-035 patient prepaid-balance field boundary

- `billing.read` is read-only price-list capability under the IAM Matrix; do not use it alone to reveal a patient's prepaid balance.
- Current field rule: allow balance for `billing.write`, `billing.delete`, `billing.manage` or SUPERADMIN wildcard; otherwise allow only when both `medical.manage` and `billing.read` are present for care-related clinical context.
- Patient full-DTO serializer defaults to hiding `prepaidBalance`; caller-aware serialization is used for the patient summary route as well. Patient-list serialization shares the same policy.
- New E2E checks operational MANAGER list access without balance disclosure and DOCTOR access under the explicit care-specific permission pair. Route-contract test locks the fail-closed default and permission expression.
- Code/test commits: `76c76548d625460e294ed96599dd56cbcb1492e3`, `a09a1afdb1600c27a5f7fe7e69753e0d935c92ef`, `f1d512ce676cd253c7bb23a4c173d008e045e5c0`. Release blocker and execution log updated; exact-head CI for the resulting documentation head is still required.
- RB-035 stays OPEN until exact-head E2E and the remaining patient-route/IAM/tenant/branch negative matrix pass. No staging/production query, database write, migration, PHI backfill or production deployment was executed.


## 2026-11-01 — RB-029 backfill root-shape guard

- The medical-history backfill no longer treats every non-null JSON value as a valid structured history object. Plaintext rows and decrypted versioned envelopes must have object roots; unsupported array/scalar roots are counted without PHI/identifiers and abort the full preflight before any write.
- The write pass repeats the check defensively. Historical patient-portal scalar `ENC:` values remain separately read-compatible.
- Added pure tests for object acceptance and array/string/number/boolean/null rejection. Code/test commits `325923cdef473a26cad9f88f8973174c0c78efe7`, `aa99f16c6aaff1f26d516451cd6c80b687885842`.
- This guards data integrity but does not close RB-029: exception ledger, full reader/writer and key-rotation review, verified backup/restore, approved staging dry run/backfill and reconciliation remain outstanding. No database or PHI operation was executed.


## 2026-11-01 — D2 archive retention E2E

- Added `ORG-009` to the existing organization-owner lifecycle suite. It creates a one-off clinic and patient, archives only its canonical Organization context, checks that the archived context is hidden and the prior owner token is denied, then uses SUPERADMIN to confirm the linked Clinic and patient count remain and to restore the context.
- The test avoids shared E2E Clinic A and has a finally-based restore attempt if an assertion fails.
- Test commits: `65e9c3d49959301d87f704a2216e6e8f6ab4139f` and `d062acd90082f6d1bcf3b406508418e32133d9c7`.
- Exact-head CI must verify the test. D2 remains OPEN pending E2E and approved staging migration/retention evidence; no database migration or live archive/restore was executed.
## 2026-12-02 — PR #353 exact-head CI timeout correction

- Current PR branch head before this correction: `a9220057b0cc06dd10709baf35651766bc25e874`.
- Exact-head CI run `46895174420`: backend lint, frontend lint, full lint/test/build gate, core E2E, Browser UX and Mobile Design completed successfully. The E2E job ended as `cancelled` at approximately the 60-minute boundary during Role/Context; Visual Agent and business/organization-owner gates were skipped.
- Root cause: `.github/workflows/ci.yml` gave one sequential job a 60-minute timeout while it ran core E2E, Browser UX, Mobile, Role/Context, Visual Agent and owner journeys.
- Candidate correction: raise that job budget to 180 minutes, keeping all release gates enabled. This is a CI-capacity correction, not a test pass or release approval.
- GitHub API ref update triggered a push/Quality Gate run but not the CI workflow because its push filter was main-only. The workflow now also runs on `integrate/**` pushes; push and pull-request events use the same branch-based concurrency key.
- Pre-push verification: Prettier check and `git diff --check` pass; exact-head CI on the corrected workflow is still required. Release remains NOT READY.

## 2026-12-06 — PR #355 continuation checkpoint

- Canonical repository and sole active integration line: drtamirlan911-cell/DentVision1, branch feature/medical-lab-role-queues-20261204, PR #355 → main. No additional branch is authorized or created.
- Code checkpoint: 9bd4cfd4faf9d9cb1c0f18408beae070f466e2c7. PR remains open; this SHA is not merged.
- Fixes staged on the integration branch: diagnostics list redaction preserves operational paid; dashboard contract test separates diagnostics read authorization from finance detail visibility; IAM partner invitation routes accept canonical organization-scoped partner roles only when role family matches the organization vertical and permissions include staff.write or staff.manage; branch-scoped and finance-only roles remain denied; invitation unit tests cover these cases.
- Visual Agent now emits real PNGs for the read-only and scrolled specialist checkpoints, without weakening the visual release gate.
- Exact-head code verification at this checkpoint: CI run 47672459789, Quality Gate 47672459791, RB-034 47672460437; still running at last read. Documentation commits after this checkpoint require another exact-head run.
- Remaining release readiness is unchanged: RB-029, RB-031, RB-033, RB-035, approved staging/backup-restore evidence, Kazakhstan legal/EDS, live Kaspi acceptance, full partner billing/settlement and all role/responsive/visual gates remain open or unverified. Release remains NOT READY.

## 2026-12-06 — PR #355 lifecycle rework correction

- Current code checkpoint before this documentation commit: e93b994a73211b4b0b2bf22601dacfbb884a4997 on feature/medical-lab-role-queues-20261204 (PR #355 → main). The initial 7879b56 attempt failed backend TypeScript syntax validation and was corrected in e93b994.
- A result_ready → processing rework now revokes the active validator assignment under the already-held order lock, locks the assignment row, preserves it as revoked history, adds a reason and audit record, and publishes a refresh event. A new independent QC requires a new validator assignment. A regression contract test covers this.
- The five older Codex review threads were checked against current code and resolved. PR remains open; no merge or main write.
- CI 47673668144, Quality Gate 47673668082 and RB-034 47673668133 were running on e93b994 when this checkpoint was prepared. This documentation commit requires fresh exact-head results. Preview e93b994 was still building when checked.
- Dependency audit warnings are inherited (PR changes no package/lock files): root npm audit 28 findings (13 moderate/15 high), backend 8 (2 moderate/6 high). Keep as security follow-up; no force upgrade.
- Release status remains NOT READY. Open/unverified blockers include RB-029, RB-031, RB-033, RB-035, Kazakhstan legal/EDS, staging restore evidence, Kaspi live acceptance and full vertical workflow acceptance.



## 2026-12-09 — Workspace branch-cache isolation (PR #355)

- Source audit found that the branch-list query in `WorkspaceSwitcher` was keyed only by organization/scope, while the shared React Query client survives logout. The workspace reset bridge only reacts to `dentvision:workspace-switched`; logout does not emit that event or clear the client. A second account entering the same organization within the cache lifetime could reuse the first account's branch options.
- Added `buildWorkspaceBranchesQueryKey` with authenticated user ID, active membership ID, scope type, scope ID, organization ID, branch ID and scoped role. Updated `WorkspaceSwitcher` to use the key and added unit regression assertions for cross-user, cross-membership and cross-role isolation.
- Code correction commit: `fc8491b5335b9f8714209882516f86fca14d0f44`. At documentation time the integration branch was at `a4f140e472031a7eebf8801dcbadce85d975f0c5`; it remains the sole branch for PR #355. This documentation update creates another HEAD, so every required check must be evaluated again on the resulting exact SHA.
- Current observed Quality Gate state on the pre-documentation HEAD: in_progress. Preview and RB-034/CI results are not to be inferred from ancestor commits.
- This is client cache partitioning, not a replacement for server-side authorization and not a closure of RB-035. No release blocker is closed; release remains **NOT READY**.
- No staging/production data, PHI, secrets, provider operation, migration or deployment was accessed or changed.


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


## 2026-12-12 — PR #355 preservation and deterministic verification follow-up

- PR #355 remains the canonical integration line: `feature/medical-lab-role-queues-20261204` → PR #355 → `main`. Its pre-fix reviewed HEAD was `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`; a separate verified recovery ref `backup/pr355-preserve-20261212` points to that exact SHA. The source branch has not been rebased, reset, force-pushed or deleted.
- The follow-up is deliberately test/CI-only: (1) make the patient dental-chart test's react-i18next mock preserve the real `initReactI18next` export; (2) update the treatment-plan contract test to assert both the authoritative patient clinic predicate and the added branch-scope predicate; (3) update the patient portal contract test to accept the existing local-variable response projection while retaining consent, authentication, minimized-field and legacy-tooth assertions.
- CI dependency audit is read-only against committed root/backend lockfiles. The previous workflow ran `npm audit fix --package-lock-only` and reinstalled from the runner's modified, uncommitted lockfiles before tests; this could make the tested dependency graph differ from the commit. The updated workflow retains audit JSON artifacts but does not mutate lockfiles in CI. No package manifest or package-lock was changed.
- On the pre-fix HEAD, backend lint, frontend lint, TypeScript/build and Quality Gate succeeded; `npm test` failed on the three test contracts above (2 assertion failures plus one mock-import suite failure). Core E2E, Browser UX and Mobile Design gates completed successfully; Role & Context was still in progress at the last read. Those partial successes do not certify the entire E2E workflow or the new HEAD.
- The previous CI run `48855901902` is recorded as incomplete for E2E and failed for unit tests; its completed artifacts remain historical evidence for its exact SHA only. Fresh exact-HEAD CI, Quality Gate, RB-034, role/context, visual, owner-journey and Preview evidence are required. Release remains **NOT READY**.
- No production/staging database, PHI, live payment/provider, legal signature, secret/key or production deployment was accessed or changed. No change to `main` was made.


## 2026-12-12 — PR #355 final patient odontogram unit-test correction

- On exact HEAD `1e2c5147cb2e2bbe131496174d126bc5fa291eff`, the full unit run reported 413/414 test files passed and 4,209/4,210 tests passed. The only remaining failure was an accessibility-name expectation in `src/pages/patient-portal/tabs/DentitionTab.test.tsx`: the test expected the untranslated key `diagnostics.caries`, while the component intentionally falls back to the canonical `STATUS_META.caries.label` (Russian patient-facing label) when the test i18n mock returns the key unchanged.
- The correction is test-only: import `STATUS_META` and derive both the tooth button's accessible-name assertion and visible status assertion from `STATUS_META.caries.label`. The patient-facing component, stored clinical status, diagnosis, surfaces, and read-only behavior are unchanged.
- This commit intentionally supersedes the in-progress E2E run `48858527848` because the exact-head unit suite was red. The last observed E2E step was Playwright browser installation; no whole-run E2E pass is claimed. Earlier completed browser/core/mobile stages remain partial evidence for their prior SHA only.
- Quality Gate `48858527853` and RB-034 `48858527843` passed on the parent SHA; all checks must be read again on this commit's exact head. Release remains **NOT READY** until full exact-head CI/E2E and every release blocker have evidence.
- The PR #355 preservation ref `backup/pr355-preserve-20261212` remains at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`; no source runtime code, package manifest, lockfile, `main`, production/staging data or deployment was changed by this test correction.


## 2026-12-12 — Clinic/partner acceptance matrix and AI StrictMode correction

- Canonical line: feature/medical-lab-role-queues-20261204 → PR #355 → main; source HEAD before this checkpoint commit: 28c951312298311f28b273d4eef979e64b746d64. The PR remains OPEN / not merged. Main was not modified.
- Preservation: backup/pr355-preserve-20261212 remains at d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b. The current working branch is a fast-forward continuation of that recovery ref; do not delete or move it until review/integration is complete.
- Diagnostic settlements visual correction: src/pages/diagnostics/DiagnosticSettlements.tsx changes only the refresh button from size="sm" (36px) to size="md" (40px), preserving the same query refetch action. Commit 991ed8608ebcfee4adc206b882d5df8a18646b5f.
- AI thread duplication root cause: the global AIConversationSync creates a durable AISession with POST /api/ai/threads/new; React StrictMode replays effect setup/cleanup in development, and effect cleanup did not cancel the POST. The server route creates one durable row per POST, so an effect replay could create an orphaned thread even though the UI discarded the old effect result.
- AI correction: src/components/intelligence/AIConversationSync.tsx now shares one in-flight thread-creation promise per authenticated user/workspace session key, reads an already-persisted ID first and persists the created ID even if the initiating effect is cleaned up. The actual transcript hydration still checks its generation and cancellation before updating visible state. Commit 44f1f2e62f05d77af4cd71befc65463632cebfc4.
- AI regression: src/components/intelligence/AIConversationSync.test.tsx renders the bridge under React.StrictMode, delays the thread-creation response and asserts one POST and a durable workspace session key. Commit 25df53cbafcc52d2735bdd9a3719240b90ca87c6. This regression is not called verified until the exact-head unit/CI result passes.
- Unified QA plan: added docs/qa/CLINIC_PARTNER_ACCEPTANCE_MATRIX.md. It maps the canonical 8 clinic and 28 specialized partner roles, existing clinic and partner E2E suites, cross-tenant and UX gates, and the lifecycle evidence still missing. It explicitly separates existing unit/contract coverage from full end-to-end acceptance and release certification. Commit 28c951312298311f28b273d4eef979e64b746d64.
- Exact-head verification boundary: at this checkpoint, CI run 48916646596 was QUEUED and Quality Gate 48916647238 was IN PROGRESS for the pre-documentation head 25df53cbafcc52d2735bdd9a3719240b90ca87c6. The matrix documentation commit changes the branch head, so those statuses do not certify this checkpoint; new exact-head workflows must complete. No CI/Visual/Preview success is claimed for the matrix commit yet.
- Review status: the seven PR #355 inline review threads are all marked resolved. This records disposition of those review conversations, not a substitute for current CI or complete RB-035 evidence.
- Release remains NOT READY. RB-029 PHI lifecycle/key/restore, RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection evidence, RB-035 full route × role × tenant × organization × clinic × branch × session × mutation acceptance, legal/EDS, provider/payment acceptance, DICOM/PACS/LIS, physical Android, full partner lifecycle and operator/staging sign-off remain separate gates.
- No production/staging database, PHI, live payment, legal signature, secret/key, production deployment, main or history rewrite was performed.


## Medical-laboratory direct-origin lifecycle — 2026-12-12

PR #364 extends the walk-in enquiry path into a controlled partner-owned laboratory order. LaboratoryTest directOrderingEnabled is opt-in and defaults to false; prescriptionRequired defaults to true. Only canonical medical-lab owner/admin roles may configure this policy. A test cannot be enabled for direct orders while a prescription is required. Conversion is limited to a contacted WALK_IN intake, recorded privacy acknowledgement, staff-confirmed identity check, valid specimen type, and preparation acknowledgement when instructions exist. It creates a medical-lab order with a nullable clinic link, no Patient row, no clinic/referral/doctor surrogate, a unique source-intake link, laboratory branch ownership, and the existing specimen/result/QC/verification lifecycle. Direct orders remain visible only in the owning laboratory context. This is not a public medical-lab booking funnel and does not complete patient result delivery, clinical/legal eligibility review, payment collection, or settlement; those remain release gates.



## 2026-12-13 — Canonical integration and current verification checkpoint

**Repository and integration truth**
- Canonical repository: `drtamirlan911-cell/DentVision1`; base branch: `main`.
- PR #355 was merged into `main` on 2026-12-12. The historical recovery ref `backup/pr355-preserve-20261212` remains preserved; do not replay its changes.
- PR #364 (`feat/supplier-delivery-zone-mainline-20261212` → `main`) is the only open integration candidate. PR #363 and #365 are closed without independent merges; their intended auth and control-document content is carried in the #364 integration line. Keep one PR and one feature branch; do not create duplicate integration targets.
- Before this documentation reconciliation, the #364 feature branch was 149 commits ahead and 0 behind `main`. Its current code checkpoint after the E2E selector correction was `22558f200fa54dbcfdc449b5b9a3f4efacda15cb`; the next documentation commit will move the candidate head and require fresh exact-head checks.

**E2E root cause confirmed and corrected**
- Login now renders an email credential input (`type="email"`, `autocomplete="email"`). The CI E2E setup still searched for the obsolete `input[autocomplete="username"]`, so browser login helpers waited for a field that no longer existed.
- On the prior candidate checkpoint, core E2E had 264 passed / 5 skipped / 5 failed; Browser UX had 4 failures; Mobile Design had 8 passed / 8 failed. All reported failures were 180-second `locator.fill` timeouts on that obsolete selector. The login failure screenshot showed the actual Email field; this was a test/UI contract mismatch, not evidence of a broken login backend.
- Corrected the selector to `input[type="email"]` in `branch-management.spec.ts`, `notifications.spec.ts`, `ux-coverage.spec.ts`, `mobile-design-gate.spec.ts` and `role-design-gate.spec.ts` (six occurrences total). No login policy, auth requirement, timeout, assertion or RBAC check was relaxed.
- CI, Quality Gate and RB-034 were started for the corrected code HEAD. Their results must be read again after this documentation update because it creates a new branch HEAD.

**Current product boundaries — do not overstate completion**
- Clinic and partner workspaces use the scoped IAM and branch/resource boundaries. Individual employee overrides are organization-scoped INHERIT/ALLOW/DENY with expiry and audit; DENY wins, a grantor cannot grant beyond their own authority, and personal permission does not substitute for branch membership or assigned-resource ownership.
- Diagnostic center: public booking and branch-scoped intake are present; clinic-free center-owned encounters, study/modality workflow, signed result release, direct patient payment/refund and complete history remain incomplete.
- Medical laboratory: controlled WALK_IN intake can convert to a lab-owned direct order with no fabricated Clinic/Patient/referral/doctor row, preserving lab/branch ownership and specimen/QC/validation controls. Public discovery/online self-booking, customer-facing result delivery, direct payment/refund and settlement remain incomplete.
- Dental laboratory: direct external-practice quote retrieval and fixed-quote acceptance create a standalone B2B manufacturing order; role/branch-scoped production/QC/rework is present. Customer account/history, secure CAD/CAM files, shipment/tracking/proof, invoice/tax, customer payment/refund and payout/settlement remain incomplete.
- Supplier Marketplace checkout is still preview-only for delivery economics; Shop DentCash redemption remains blocked until mixed-seller proceeds, refunds and settlement reconcile. Seller returns, payouts and end-to-end independent repeat purchasing remain release blockers.
- Academy and employer public acquisition exists in part; full independently acquired learner/employer lifecycle and financial acceptance remain open.

**Verification and release**
- Previous #364 candidate run: frontend lint, backend lint, TypeScript/build/project-map checks and the full unit-test step succeeded; Quality Gate and RB-034 succeeded; Vercel status was successful. The E2E gates did not pass, and Role/Context, Visual Agent and owner journeys were not certified.
- New checks are mandatory on the latest #364 HEAD. RB-029, RB-031, RB-033, RB-035, approved staging/backup-restore, Kazakhstan legal/EDS, live payment-provider acceptance, complete refund/settlement, DICOM/PACS/LIS, physical Android and operator sign-off remain open or unverified.
- **Release remains NOT READY.** No direct `main` write, PR merge, production/staging database change, PHI operation, live payment, legal signature or production deployment was performed in this checkpoint.



## 2026-12-13 — Google Identity Services visibility and environment boundary

- The CI failure screenshot from the 2026-12-13 browser run visibly showed only email/password login; the official Google sign-in button and its “или” divider were absent.
- Source root cause: `GoogleSignInButton` returns `null` when `VITE_GOOGLE_CLIENT_ID` is empty. Both `Login.tsx` (signin_with) and `Register.tsx` (signup_with) use this shared component; the Google registration callback calls `/api/auth/google` and then the canonical organization self-service flow where applicable.
- The E2E CI job built Vite without defining `VITE_GOOGLE_CLIENT_ID`. Consequently, the screenshot is a confirmed missing-configuration symptom in that CI build, not proof that the Google component was deleted.
- Corrected `.github/workflows/ci.yml` to read the public client ID from the GitHub Actions repository variable `VITE_GOOGLE_CLIENT_ID` and fail fast with a clear configuration error rather than silently build browser evidence without the Google option. Commit: `9d883159155d5e47ffa5ead55989231ffb5e8bf0`.
- The Render `dentvision-api` service has both `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` keys, but the Vite client ID must also be present in the Vercel frontend project's build environment (Production and Preview as required) and in the GitHub repository variable for CI. A variable on the Render backend does not inject a value into a separate Vercel frontend build.
- Exact client-ID values are public OAuth identifiers, but no value was copied or invented. The Vercel frontend environment was not readable in this session, so production Vercel configuration is not yet confirmed. After connecting Vercel, verify the key's presence and apply the exact same Web OAuth client ID that the backend verifies as `GOOGLE_CLIENT_ID`; do not expose or invent a client secret for the ID-token flow.
- Re-run browser UI/visual gates and inspect the deployed login and registration pages after the variable is configured. Google signin and Google signup must both render the official Google Identity Services button. A screenshot without it is not accepted as complete.


## Current continuation checkpoint — 2026-12-17

Repository: `drtamirlan911-cell/DentVision1`
Active implementation branch: `fix/diagnostic-workspace-team-scope-20261216`
Active PR: [#369](https://github.com/drtamirlan911-cell/DentVision1/pull/369) — Fix diagnostic partner team scope and branch-limited staff access.
Source snapshot before this checkpoint: `05d85e67cd82439bbde0147a29c84ede7d8d770e`
Current `main` snapshot: `c1fd82ac697537e358726b82b05950559dedc6b7`

### Completed in this continuation

- Corrected branch-directory tenant resolution: `/api/branches?organizationId=...` accepts the canonical Organization ID or a unique active vertical entity ID through `Organization.originalId`. Ambiguous aliases fail closed with HTTP 409. Membership authorization, effective permissions and SQL filtering all use the resolved canonical Organization ID.
- Added regression coverage for legacy/canonical branch-directory IDs, including an E2E Super Admin scenario that checks the same branch through both identifiers.
- Normalized dotted partner-role aliases consistently (literal dot to underscore) in IAM and medical-laboratory role resolution.
- Tightened partner team mutation rights: diagnostic centers and laboratories use effective `staff.write` / `staff.manage`; employer team mutation and role changes use `jobs.manage`. Canonical owner/admin state takes precedence over stale legacy membership roles.
- Aligned team-roster visibility across all partner verticals. Diagnostic-center staff reads use effective `staff.read` and active branch membership; medical-lab managers see only members of their selected active branch; dental-lab managers are scoped to active branches in the authenticated organization.
- Explicit personal `DENY staff.read` is enforced by medical-lab and dental-lab roster endpoints. Branch filters verify the related Branch record is still active and belongs to the same organization.
- Medical-lab team visibility is intentionally narrower than order visibility: only medical-lab owner/admin receive the organization roster; medical-lab manager receives the selected branch roster; a quality role does not widen manager visibility; assigned specialist roles are denied.
- Canonical owner detection is restricted to organization-scoped `PersonRole` records for the current organization. Team UI shows the canonical owner label and suppresses role/removal/branch-assignment actions for the owner row.
- Added unit and route-contract coverage for branch roster scope, personal denial, dotted role aliases, canonical owner precedence, and employer-specific permissions.

### Current validation and release status

This checkpoint records implementation, not release approval. GitHub Actions has been re-triggered repeatedly as the branch received parallel commits; only check results attached to the latest branch SHA count. Confirm current CI/E2E, Quality Gate and RB-034 before merging. A Vercel Preview exists for this branch, but visually verify the exact latest SHA, especially the complete Team tab at desktop and mobile sizes. Do not treat the preview comment check as a successful build or manual UI acceptance.

Release remains **NOT READY** until exact-HEAD checks pass, partner roles/branch workflows are manually inspected, and the remaining external/integration gates in the release checklist are closed. No production deployment or merge is authorized by this checkpoint.

### Preservation rules

- Do not modify or delete `backup/pr355-preserve-20261212` or the preserved PR #355 work.
- Keep `main` unchanged until the release gates and manual acceptance are complete.
- Continue on PR #369 unless a repository cross-check proves a different active implementation branch is required.
