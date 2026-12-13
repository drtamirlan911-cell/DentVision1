## Current exact-head continuation — 2026-12-13 (single PR #364)

- Canonical candidate: PR #364 → `main`, branch `feat/supplier-delivery-zone-mainline-20261212`. #355 is merged with recovery ref preserved; #363/#365 are closed unmerged; #351 remains a historical divergent line.
- **Code SHA before this docs commit:** `59ed48c6a91ff248037f61fa653edbcc77fbae34`. Frontend lint, backend lint, backend TypeScript, build, Prisma generation, project index, command-center audit, generated System Map and **444 unit-test files / 4,419 tests** passed. Quality Gate and RB-034 passed.
- **E2E:** isolated database, all partner migrations, canonical IAM fixture seed and backend health passed. Browser gates did not start because `VITE_GOOGLE_CLIENT_ID` is empty in GitHub Actions. E2E is **not passed**. The actual public Google OAuth Web client ID must be configured in repository Variables; no dummy value or waiver.
- **Preview:** Vercel is blocked by the daily build-rate limit. There is no exact-head Preview evidence.
- Dental-lab B2B remains quote-to-production partial; the production queue's commercial/contact fields are manager-only. Customer account/history, secure files, dispatch/proof, invoice/tax, payment/refund and receivable settlement remain open.
- Release remains **NOT READY** until E2E/browser/mobile/role evidence, Preview, RB-029/031/033/035, legal/payment-provider, DICOM/PACS/LIS, Android and complete partner lifecycle acceptance are evidenced on a final SHA.

## Academy owner learner access and purchase refund — 2026-12-13

| Check | Acceptance |
|---|---|
| Owner context | Only an Academy owner in the active Academy can mutate enrollment access. The target enrollment is found through its course's Academy; a foreign Academy ID returns 404. |
| Reason and audit | Suspend/restore requires an 8–400 character reason. The transaction records actor, Academy, course, learner, prior/new status and reason in audit history. |
| Concurrency/expiry | Compare-and-set includes enrollment, course, learner, previous access status and exact expiry timestamp. Expired/refunded entitlements cannot be reopened; stale concurrent writes return 409. |
| Financial/history invariants | Manual suspension/restoration never changes payment, paid amount, progress, assessments or certificates. |
| Refund authority | Full course refund requires a canonical payment → learner → course → enrollment snapshot and a matching balanced Finance Core sale. Partial and completed/certificate-bearing course refunds fail closed pending policy. |
| DentCash | The same full-refund transaction reverses the exact enrollment earn. Available cashback moves learner → original funder; already-spent value is recorded as a pending clawback; pending earn is cancelled without wallet movement; no negative user balance is permitted. |
| Evidence | Unit coverage is included in the passing 4,419-test suite. An Academy E2E scenario covers reason validation, cross-Academy deny, repeated-transition deny, audit, restore and payment/progress preservation, but is not executed until OAuth configuration is provided. |

Academy access controls and full-refund accounting are implemented at source level; Academy's full direct commercial journey is **PARTIAL**, not certified. Lecturer/Academy revenue-share, payouts, certificate policy for completed-course refunds and actual browser evidence remain open.

## Medical-laboratory direct customer journey — 2026-12-13 (secure result handoff implemented / payment partial)

**Implemented under PR #364:** public discovery → explicit self-ordering eligibility → direct intake → branch-scoped laboratory inbox → staff identity check and preparation confirmation → clinic-free `PUBLIC_ONLINE` order → specimen processing → result entry → separate QC → independent validation → credentialed customer result access.

| Check | Acceptance |
|---|---|
| Public catalogue | Only active, ecosystem-visible labs, active branches and tests explicitly enabled for self-ordering without prescription are published. |
| Clinical conversion | Direct enquiry does not create a clinic, patient, doctor or referral. Lab staff verify identity, specimen and preparation before conversion. |
| Result release | Result entry, QC and validator sign-off remain separate. The public result route returns values only when the order and every result row are verified. |
| Customer access | A random 256-bit credential is returned once; only SHA-256 hash is stored. Lookup requires request ID, normalized phone and credential in POST body. |
| Data minimization | Public result response excludes assignments, specimen/barcode records, internal events, staff identities and credential hash. |
| Remaining acceptance | Public online payment/receipt and persistent customer account/history are not yet complete. The partner finance/payout cabinet does not turn a released result into a customer receipt. |

This completes the direct result handoff, not the full paid customer lifecycle. Run the exact-SHA unit, migration, API and negative-access checks before release.
# Latest acceptance checkpoint — 2026-12-13

## Direct dental-lab B2B acceptance — 2026-12-13 (standalone production order implemented / finance partial)

**Implemented under PR #364:** `/dental-labs/discover` → verified active lab/service → direct practice quote request → lab-owned B2B customer/inquiry → authenticated quote lookup using request ID + phone + one-time secret → customer accepts a fixed quote → row-locked, idempotent creation of a standalone `DentalLabDirectOrder` → branch/role-scoped production queue → technician assignment and audited status lifecycle.

| Check | Expected acceptance |
|---|---|
| Public visibility | Only active, verified, legally-ready and ecosystem-visible dental labs and active services appear. |
| Contact/consent | Practice name, contact name/phone, optional email/dentist, explicit privacy acknowledgement; malformed phone, invalid date, excessive quantity and missing consent are rejected. |
| Data minimization | Patient name, IIN, patient phone, diagnosis and clinical identifiers are rejected by the public allow-list. Public quote events and notifications do not contain contact/specification payloads. |
| Ownership | Inquiry and accepted direct order belong to the Laboratory's B2B customer; optional Branch and DentalLabService must belong to the same lab. Direct order has no Clinic or Patient foreign key. |
| External quote access | Request status and quote require request ID, normalized original phone and a high-entropy one-time credential; credential hash only is persisted; the secret is not accepted in URL parameters. |
| Quote acceptance | Only a quoted inquiry with a positive accepted price and a 1–365 day turnaround can be accepted. Row locking and unique inquiry-to-order relation make acceptance idempotent. |
| Production scope | Manager/owner and authorized specialist roles see only their allowed lab/branch work. Technicians see assigned orders; QC roles receive only QC transitions; status changes are audited and evented. |\n| Commercial-field boundary | Only manager roles receive accepted price, payment status, quote note and external practice contacts from the direct-order endpoint; technician, QC, coordinator, logistics and finance-only roles receive redacted fields. |
| Order lifecycle | Accepted → production → QC → ready → completed; remake, delay and cancellation paths are role- and state-constrained. Assignment accepts only a technician who is a member of the same laboratory. |
| Remaining acceptance | Direct order currently starts `unpaid`. External-practice account/history, secure CAD/CAM files, direct-order shipping/tracking/proof, invoice/tax documents, payment/receipt, refund and settlement/payout are not implemented as a complete lifecycle. |

The B2B vertical now has an independent quote-to-production-order path, but it is **not a fully paid, shipped and settled customer lifecycle**. Preserve the patient/clinical-data boundary. Exact-head CI, browser journeys, negative tenant/branch tests and finance acceptance are required before D10/release can be closed.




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


## Exact candidate test coverage

The current #364 exact-head CI passed the core E2E suite, browser UX, mobile design, Role & Context design release gate, Visual Agent role runs, business-owner journeys and organization-owner lifecycle. Quality Gate and RB-034 also passed. Visual artifacts were uploaded and the workflow's evidence-validation step passed. These results establish automated candidate coverage only; they do not close the full route/role/tenant/branch mutation matrix, external dependencies or partner financial lifecycle.

The old main Role & Context E2E failure is historical and applies to the still-unmerged main baseline. The current #364 candidate's corresponding role/context gate passed. Preview remains unverified because of the Vercel build-rate-limit status. Main branch protection remains disabled (RB-033 OPEN).

**Acceptance rule remains unchanged:** no workflow is accepted solely because a tab, endpoint, screenshot or test exists. Each clinic/partner workflow still needs positive and negative authorization, complete business lifecycle, persistence/audit, data minimization, UX recovery, responsive/browser evidence and external dependency proof.

---

## Unified QA checkpoint — 2026-12-12 (one integration PR)

**Single candidate:** PR #364 → `main`. It includes the supplier delivery-zone/fulfillment work, authentication/context corrections formerly in #363, and documentation/acceptance-matrix reconciliation formerly in #365. The original #363 and #365 branches are preserved but are not separate merge targets.

**Exact-head verification:** parent #364 SHA `352a15be3a3560823622e2c227fef4743c6650ba` had CI `48981810261` in progress, QG `48981810264` successful and RB-034 `48981810241` successful. All gates must rerun on the consolidated head. No parent-SHA result certifies the final candidate.

**Newly consolidated acceptance scope:**
- Auth: case-insensitive trimmed email login; normalized login throttling; Super Admin global context; regular-user clinic context; transactional rotation of only the active session.
- Supplier: delivery-zone owner/manager boundaries, audit and soft deactivation; active-zone buyer preview; seller-line ownership; multi-supplier shipment completion; historical supplier visibility; delivery-proof idempotency and cashback ledger safety.
- Documentation: one canonical candidate, current release blockers, execution log/plan, audit and acceptance status.

**Important limitations:** zone selection is not a checkout price. Multi-supplier delivery allocation and immutable server-side price snapshots remain unimplemented acceptance requirements. Main Role & Context E2E baseline remains red. Overall release is **NOT READY**; existing role, lifecycle, operational and external acceptance gaps remain in force.

---

## QA checkpoint — 2026-12-12 (current integration status)

**Current source baseline:** `main` at `9a60b707f431a69fb8964f8b419cf49c4e80a903`. PR #355 is merged; do not continue to list it as an open integration candidate. The 2026-12-04 branch name below is historical only.

**Open candidate branches:** #364 supplier delivery zones and seller-scoped fulfillment, #363 case-insensitive email/auth context and #361 remaining supplier-specific unique diff. PR #357 is closed as superseded by current main (branch preserved); PR #351 is still a preserved Draft and is not a wholesale merge target.

**Latest evidence:**
- Main QG passed; full CI `48949517420` failed Role & Context E2E on pending API/lazy modules and supplier-manager auth-me/refresh 401s.
- #364 latest head `adae5c12a4f8a50e298286c43a871b52eca6ddc8`: CI `48980315259` queued; RB-034 `48980315209` and QG `48980315232` in progress. Legacy `Order.supplierId` now exclusively owns unsnapshotted legacy lines; exact-head CI required.
- #363 head `0ad5904a2e6646a3c99dadee66e06387b197925c`: QG passed; full CI `48977445025` remains in the Role & Context release gate after lint, main E2E, browser UX and mobile design stages passed.
- #357 is closed as superseded by current main (all ten paths verified present; branch preserved). #361 remains open on a stale base for final selective-diff review; its overlapping delivery logic is being validated in #364.

**Supplier acceptance additions in #364:** order-line seller ownership, old/new snapshot compatibility, all-supplier shipment completion, historic seller-order visibility, route-scoped returns assertion and exact heading matching. These are unit/contract protections; they do not certify the full lifecycle or checkout pricing.

**Release status: NOT READY.** Existing section 4 known acceptance gaps and section 5 execution order remain in force. No tests are to be weakened to turn unresolved requests, role denials or external dependencies green.

---

# DentVision — Clinic & Partner Acceptance Matrix

**Status:** ACTIVE QA WORKING DOCUMENT — NOT release certification  
**Canonical repository:** `drtamirlan911-cell/DentVision1`  
**Working line:** single active integration candidate PR #364 → `main`; #355 merged with recovery ref preserved; #363 and #365 closed unmerged with selected changes consolidated in #364; #357 and #351 retained as historical branches, not wholesale merge targets.
**Prepared against source HEAD:** `9a60b707f431a69fb8964f8b419cf49c4e80a903`  
**Normative sources:** `docs/DENTVISION_MASTER_SPEC.md` v5.0, `docs/00_CONSTITUTION/02_PRODUCT_DNA.md`, `docs/PRODUCT/CABINET_UX_AND_WORKFLOW_STANDARD.md`, `docs/DENTVISION_IAM_ROLE_MATRIX.md`, `docs/RELEASE_ROLE_BOUNDARY_MATRIX.md`, `docs/business/DENTVISION_PARTNER_ECONOMICS.md` v1.3.

> This matrix separates implemented code, existing test coverage and release acceptance. A route or screen being present is not proof that its workflow is complete. No test result from an earlier SHA certifies a later SHA.

## 1. Acceptance rule

A workflow is accepted only when all applicable layers are evidenced on the exact candidate SHA:

1. **Entry and context:** correct identity, organization type, branch, workspace and role; the intended role reaches the correct first action.
2. **Authorization:** positive permission test and nearest negative boundary; cross-organization, cross-branch and unassigned-resource access fail closed.
3. **Business lifecycle:** create/accept → work → review/sign-off → complete/deliver → payment/settlement/refund/remake where relevant.
4. **Persistence and audit:** state survives reload; sensitive mutations have durable audit/event evidence; retries are idempotent.
5. **Data protection:** projections expose only the data necessary for the active task; patient and financial details do not leak to an unrelated role.
6. **UX and recovery:** loading, empty, error, retry, disabled, conflict and success states are usable; no dead ends, inert controls, clipped content or sub-36px critical targets.
7. **Responsive acceptance:** desktop, tablet and mobile/WebKit journeys are run on the exact SHA. A screenshot is not evidence for a skipped test.
8. **Operational dependency:** payment, legal, signing, DICOM/LIS, Android or other external dependencies are separately labelled as integrated, simulated, unavailable or not yet certified.

## 2. Canonical role inventory

### Clinic — 8 canonical roles

| Role | Expected responsibility | Critical deny boundary |
|---|---|---|
| OWNER | Organization governance, finance, staff, branches, clinical oversight only with a separate doctor capability | Owner alone is not a clinical author/signatory |
| ADMIN | Organization administration, operations, billing and staff within granted permissions | No platform governance or clinical sign-off |
| MANAGER | Assigned-branch operations, people coordination, stock and analytics | No unrestricted organization-wide or clinical authority |
| DOCTOR | Assigned patient care, diagnosis, chart, treatment plan and clinical workflow | No staff or finance administration |
| ASSISTANT | Assigned operational and chairside support, documents, lab coordination | No clinical sign-off, billing management or staff management |
| RECEPTIONIST | Patient registration, schedule, communication and allowed intake tasks | No medical write/sign-off or finance management |
| CASHIER | Invoice, payment and cashier operations | No clinical mutation or staff administration |
| ACCOUNTANT | Finance, reconciliation and authorized reporting | No medical/clinical record access by default |

### Partners — 28 canonical roles

| Vertical | Roles | Primary lifecycle |
|---|---|---|
| Diagnostic center — 9 | DIAGNOSTIC_OWNER, DIAGNOSTIC_ADMIN, DIAGNOSTIC_MANAGER, DIAGNOSTIC_OPERATOR, RADIOLOGIST, RADIOLOGY_TECHNICIAN, DIAGNOSTIC_RECEPTION, DIAGNOSTIC_FINANCE, DIAGNOSTIC_QUALITY | Referral → accept → perform study → interpret/sign → return result → settle |
| Medical laboratory — 9 | MEDICAL_LAB_OWNER, MEDICAL_LAB_ADMIN, MEDICAL_LAB_MANAGER, MEDICAL_LAB_RECEPTION, MEDICAL_LAB_TECHNICIAN, MEDICAL_LAB_VALIDATOR, MEDICAL_LAB_DOCTOR, MEDICAL_LAB_FINANCE, MEDICAL_LAB_QUALITY | Order → specimen accession/chain of custody → analysis → QC/rework → independent validation → doctor interpretation → release → settle |
| Dental laboratory — 10 | DENTAL_LAB_OWNER, DENTAL_LAB_ADMIN, DENTAL_LAB_MANAGER, LAB_COORDINATOR, DENTAL_TECHNICIAN, CAD_DESIGNER, CERAMIST, ORTHODONTIC_TECHNICIAN, QC_SPECIALIST, LAB_FINANCE | Clinic order → accept/assign → design/production → QC/remake → delivery/acceptance → settle |

Supplier, academy/lecturer, employer/recruiter, patient, student, buyer and platform-support identities also have dedicated role profiles and workflows. They are not added to the 28 specialized diagnostic/laboratory role registry above. The current browser/visual source matrices contain 49 role profiles; the release role registry is the authorization source, not the screenshot count.

## 3. Function and evidence map

| Surface | Existing source/test evidence | What exact-head acceptance must prove |
|---|---|---|
| Clinic identity, onboarding, workspace and branches | `business-owner-journeys.spec.ts`, `organization-owner-lifecycle.spec.ts`, `clinic-invitations.spec.ts`, `branch-management.spec.ts` | Create/join/invite, activate context, create/edit/archive branch, switch branch, reload, revoke membership and prove old access fails |
| Patients and clinical records | `patient-workflow.spec.ts`, `clinical-core.spec.ts`, `clinical-tenant-idor.spec.ts`, `tenant-isolation.spec.ts` | Patient CRUD/search/pagination; patient ↔ case ↔ visit; correct medical projection; branch/tenant isolation; audit |
| Appointments and waiting list | `appointment.spec.ts`, `patient-workflow.spec.ts`, `branch-management.spec.ts` | Create/reschedule/cancel/confirm, staff/doctor assignment, no double booking, reminders, branch scope, persisted wait-list lifecycle |
| Diagnosis, odontogram and treatment | `diagnosis.spec.ts`, `treatment-plan.spec.ts`, `ClinicalOdontogram.test.tsx`, `DentalChart.test.tsx` | Correct FDI tooth/surface/status, missing-data ≠ healthy, plan stages/prices, doctor authorization, signed/approved plan safety, keyboard/mobile/WebGL fallback |
| Clinic invoices, cashier and subscriptions | `finance-billing.spec.ts`, `payment.spec.ts`, `finance-partner-economics.spec.ts` | Partial/full payment, prepayment consume/refund, ledger reversals, duplicate webhook idempotency, role separation, invoice persistence and subscription entitlement behavior |
| Clinic inventory, stock and lab orders | `lab-order.spec.ts`, `tenant-isolation.spec.ts`, backend inventory/lab contract tests | Stock changes only once, own-clinic/branch ownership, order lifecycle/remake, materials, negative access and reconciliation |
| Documents, communication, reminders and patient inbox | `patient-workflow.spec.ts`, `notifications.spec.ts`, request-failure contracts | Consent-aware document access, send/retry/failure, read/unread and notification navigation, scoped delivery and audit |
| Diagnostic center | `partner-lifecycle.spec.ts` PARTNER-001, `diagnosis.spec.ts`, diagnostics settlement/payment contract tests | Referral acceptance, study, signed result visible to originating clinic only, role-specific queue, TAT, commission only after settlement, refund/reconciliation |
| Medical laboratory | `partner-lifecycle.spec.ts` PARTNER-002, `medicalLab.routes.assignments.test.ts`, `medicalLabAccess.test.ts`, specimen/QC/result/migration tests; PR #355 | Specimen barcode and custody, role/branch/assignment queue, self-QC rejection, rework, independent validator, doctor interpretation, irreversible release guard, finance and payout |
| Dental laboratory | `partner-lifecycle.spec.ts` PARTNER-003, dental-lab acceptance/materials/services/shipment/QC/finance contract tests | Clinic assignment, case acceptance, technician ownership, design/production steps, QC, remake, delivery, clinic acceptance, tenant isolation and settlement |
| Supplier / Marketplace | `marketplace.spec.ts`, `supplier-team-lifecycle.spec.ts`, supplier order/return/shipment/payout/finance contract tests | Supplier catalog/stock, buyer price validation, order accept/fulfil, shipment proof, returns/refunds, supplier payout, team role changes, owner isolation and money reconciliation |
| Academy / lecturer / learner | `academy.spec.ts`, `student-learning.spec.ts`, `payout.spec.ts` | Course/lesson authoring, audience and paid-content gates, enrolment, server-authoritative progress/exam/certificate, learner history preservation, lecturer earnings/payout |
| Employer / career | `jobs-employer.spec.ts`, `career-lifecycle.spec.ts` | Employer-scoped vacancy, candidate pipeline, invitation/application/interview/offer, contract-required boundary, tenant isolation and measurable hiring outcomes |
| Patient / buyer / student consumer contexts | `patient-workflow.spec.ts`, `student-learning.spec.ts`, content-access and audience policy tests | Consent, own record only, no professional-content leakage when switching contexts, buyer order/favourite/checkout and learner entitlements |
| AI / Jarvis / AI Employee | `ai.spec.ts`, `cross-module.spec.ts`, AI thread, tool authorization, idempotency and audit tests | Context isolation, authorization before tool use, preview/confirmation for sensitive mutations, no cross-workspace transcript/session bleed, bounded retries and auditable execution |
| Platform / support / compliance | `rbac.spec.ts`, `session-security.spec.ts`, `rb034-iam-contexts.spec.ts`, security/backup/audit tests | Platform-only API boundary, active session/revocation, least privilege, immutable audit, encrypted export and separately rehearsed restore |
| Common quality | `role-design-gate.spec.ts`, `visual-agent.spec.ts`, `mobile-design-gate.spec.ts`, `request-failure-contract.spec.ts`, `error-injection.spec.ts` | All expected roles, no unexpected API/JS failures, every critical control usable, responsive layouts, retry and recoverability |

## 4. Known acceptance gaps — do not silently mark complete

These are separate from the existence of UI, unit tests or contract tests:

1. **All clinic roles:** the route/role matrix must be supplemented by role-by-role live mutations and denial checks for each sensitive surface. A route being visible is not evidence that its API and resource-state rules are correct.
2. **Diagnostic center:** exact-head role/browser and visual runs must pass; external DICOM/PACS modality and device interoperability, signed report workflow, real provider acceptance and settlement reconciliation require their own evidence.
3. **Medical laboratory:** the current #364 candidate must pass exact-head E2E/role-context gates; public customer payment/receipt/refund, analyzer/LIS and real lab operations require separate evidence.
4. **Dental laboratory:** contract tests exist for materials, services, QC, shipment, invoices and finance, but full production/CAD-CAM integration, remake-to-settlement and real operator/device acceptance still require end-to-end proof.
5. **Suppliers:** existing tests cover marketplace order rules and several supplier contracts; one continuous supplier journey must prove accepted order → fulfilment → shipment → delivery → return/refund/dispute → final payout and finance reconciliation.
6. **Academy:** course/lesson and learner progress/certificate protection are covered. Full owner/lecturer lifecycle across schedules, audience, assessments, enrolments, revenue share, refunds and payouts needs explicit end-to-end acceptance.
7. **Employers:** vacancy-to-application/interview/offer flows are present in E2E; recurring value, time-to-hire measures, retention and all recruiter/viewer deny boundaries need exact-head evidence.
8. **Partner value / Issue #358:** each vertical needs one first-value flow under ten minutes where prerequisites exist; an actionable daily queue; KPI source, scope, calculation and freshness; and verified money sourced from canonical settlement/ledger. Do not create a parallel financial ledger or infer value from mocked data.
9. **Platform release gates:** RB-029 (PHI lifecycle, key rollout, retention, encrypted backup/restore rehearsal), RB-031 (WebKit/CORS/WebSocket), RB-033 (branch-protection evidence), RB-035 (complete route × role × tenant × organization × clinic × branch × session × mutation matrix), legal/EDS, payment provider, staging/restore, Android device acceptance and operational sign-off remain separate gates.

## 5. Required execution order

1. Fix only reproducible failures on the current exact-head PR #364 candidate without weakening request-drain, authorization, privacy or negative assertions.
2. Run the full CI, Quality Gate and RB-034 on the resulting exact SHA. Inspect role diagnostics, Playwright traces, screenshots and skipped-test counts; do not reuse ancestor-SHA statuses.
3. Run the clinic core workflow matrix and each partner lifecycle end to end with synthetic data; record pass/fail/blocked and the exact evidence artifact per scenario.
4. Close or explicitly disposition every review thread and every release blocker with owner, evidence and exact SHA.
5. Review PR #357 independently against the canonical partner economics and partner API boundaries; keep it separate until its own exact-head E2E and review pass.
6. Only after all acceptance and release gates pass may an authorized reviewer approve integration. Do not merge by default.

## 6. Current verification snapshot

- Working branch at document creation: `feature/medical-lab-role-queues-20261204`, PR #355, source head `25df53cbafcc52d2735bdd9a3719240b90ca87c6`.
- PR #355 remains open and unmerged. Its preservation ref `backup/pr355-preserve-20261212` must remain until the large change is fully reviewed, integrated or explicitly dispositioned.
- Existing E2E suites and backend contract/unit tests are evidence of intended coverage, not proof that every function has passed on this source head.
- The previous CI run `48860068994` on ancestor SHA `cc9a0f5a7e2c616a70d39bbe03fbf2e3792c1ac0` reported core E2E 265 passed / 5 skipped, Browser UX 4 passed, Mobile Design 19 passed / 5 skipped, Role & Context 173 passed / 1 failed / 273 skipped, Visual Agent 146 passed, Business Owner 11 passed, Organization Owner 8 passed. Quality Gate and RB-034 passed on that ancestor; CI did not. These are historical diagnostics only.
- New commits in this continuation add: (a) a larger touch target for Diagnostic Settlements refresh; (b) in-flight deduplication of workspace AI thread creation under React StrictMode; (c) an AI StrictMode regression test. Fresh exact-head workflow results are required.
- **Overall release: NOT READY.** No production/staging data, PHI, real payment, legal signature or production deployment has been changed as part of this acceptance pass.


## Partner-owned acquisition and direct business acceptance — 2026-12-12

The clinic-referral channel is optional for independently acquired customers; it is never a mandatory intermediary for every partner order.

| Partner vertical | Required independent acquisition | Required end-to-end proof | Current disposition |
|---|---|---|---|
| Diagnostic center | Public profile/search, mounted direct online booking/inbox, staff-entered walk-in | Center-owned encounter/worklist, modality/study, authorized report/result release, patient payment/receipt, follow-up and channel analytics without clinicId | Partial: public booking router and explicit referral bridge are mounted; `PUBLIC_ONLINE`/`WALK_IN` source tracking and authorized walk-in intake exist; full clinical conversion/result/payment remain open |
| Medical laboratory | Public tests/panels, direct eligible patient booking, reception walk-in intake | Direct order, customer identity, specimen accession/chain of custody, analysis, QC, independent validation, authorized release and payment without fake clinic | Partial: owner-enabled direct-order eligibility and branch-scoped WALK_IN conversion to a lab-owned order are implemented without a fake clinic/patient/referral/doctor; public discovery/booking, customer-facing results, payment/refund and settlement remain open |
| Dental laboratory | Independent B2B practice/dentist onboarding and direct case/quote intake | External customer, prescription/specification/files, acceptance, quote, production, QC/remake, dispatch, invoice and receivable | **PARTIAL:** public DIRECT_B2B quote retrieval/fixed-quote acceptance creates a standalone clinic-/patient-free manufacturing order with scoped production/QC; external practice history, secure files, dispatch, invoice, payment/refund and settlement remain open |
| Supplier/manufacturer | Public catalogue/storefront and direct eligible organization buyers | Buyer lead/order, fulfilment, return, payout and repeat order with acquisition source | Partial: Marketplace exists; source-level business lifecycle evidence needed |
| Academy/lecturer | Public course discovery and direct student enrollment | Signup, payment/entitlement, learning, assessment, certificate, refund/payout | Partial: public learner journey exists; full direct lifecycle evidence required |
| Employer/recruiter | Public vacancy and direct applicant acquisition | Application, screening, interview, offer and organization-scoped data | Partial: vacancy/application journeys exist; full acceptance required |

### Mandatory safety and tenant assertions

1. A direct-origin patient order must not create or require a fictitious clinic, doctor, referral or clinic Patient row.
2. Direct patient records remain scoped to the originating partner and branch. A clinic receives no automatic visibility into those records.
3. Self-booking is allowed only for services that do not require an external clinician order/prescription or other prerequisite. Eligibility, consent and preparation checks remain enforced.
4. Walk-in is an intake source, not a clinical bypass: identity, service eligibility, consent, specimen/study custody, validation and result-release rules remain in force.
5. External dental-lab customers are represented as B2B organizations/practices, not as patients.
6. Source attribution survives order conversion, payment, settlement, cancellation, refund and analytics. It is not an authorization grant or a parallel finance ledger.

The public diagnostic discovery/booking visibility bypass is corrected in the current #364 candidate and covered by route-contract tests; those changes still need exact-head CI after this commit. Diagnostic intake-to-clinical-encounter conversion, medical-lab enquiry-to-clinical-order conversion/specimen/QC/release/payment, public medical-lab discovery/booking and external dental-lab B2B onboarding remain OPEN.


## Diagnostic center branch-isolation acceptance — 2026-12-12

1. Owner/admin can see the organization-scoped booking queue; manager/operator/reception with active branch A membership can see and mutate branch A only.
2. A known booking ID from branch B returns not found/denied from branch A, including status mutation and referral bridge; branch B must not leak through status counts.
3. Revoked, inactive or foreign-organization BranchMember grants no queue, patient-contact or mutation access.
4. Public online booking uses the only active branch or unique configured default; a multi-branch center without one produces a controlled configuration error rather than arbitrary routing.
5. Historical branch backfill applies only to a unique default/sole active branch; ambiguous rows remain unassigned and source provenance is preserved.
6. Slot conflicts are branch-local, include in-progress visits and reject past-dated walk-in intake.

These assertions close only booking-intake branch isolation. Full center-owned clinical encounter, study/DICOM, signed result, patient payment/refund and history remain open.


### Direct-patient privacy acceptance

- Anonymous public diagnostic booking and partner reception walk-in both require an explicit acknowledgement linked to the published privacy policy before creating a booking.
- The API rejects a missing/false acknowledgement and persists `privacyNoticeAcceptedAt` on the accepted booking.
- Generic lifecycle events and staff notifications contain opaque booking identifiers and status/source only; they do not include patient name, phone, study or free-text notes.


### Medical laboratory direct-origin order acceptance — 2026-12-12

- Every test is blocked from direct ordering by default; owner/admin must explicitly opt in and cannot enable it while a prescription is required.
- Reception cannot alter clinical eligibility; it can only convert a contacted walk-in enquiry after privacy acknowledgement, staff-confirmed identity check, specimen selection, and preparation acknowledgement where instructions exist.
- Conversion is unique per intake and creates no clinic, patient, doctor, or referral row. The source intake, lab, and branch remain traceable.
- Direct-origin orders are visible only to authorized users in the exact owning laboratory/branch context; clinic users cannot access them through legacy clinic membership.
- Specimen accession, results, QC, independent verification and interpretation continue through the existing lifecycle. Customer-facing result delivery and direct payment/refund/settlement remain open; this does not certify the workflow for production.



## 2026-12-13 — Current vertical-state corrections and verification

The following status corrections supersede only the stale descriptions in the earlier table; prior dated checkpoints remain historical evidence.

| Partner vertical | Corrected implementation state | Still required for acceptance |
|---|---|---|
| Diagnostic center | Public booking/referral intake, branch isolation and source attribution are present. | Clinic-free center-owned encounter/worklist, modality/study acquisition, authorized signed report release, patient payment/receipt/refund, customer history and channel analytics. |
| Medical laboratory | Owner-enabled direct-order eligibility and branch-scoped WALK_IN enquiry conversion to a lab-owned order are implemented. The conversion does not create a Clinic/Patient/referral/doctor surrogate; specimen and existing QC/validation lifecycle controls remain in force. | Public test/panel discovery and eligible online booking, customer identity/history, customer-facing result access/release, direct payment/receipt/refund and settlement. |
| Dental laboratory | Public DIRECT_B2B enquiry, request-ID/phone/one-time-secret quote retrieval, fixed-quote acceptance and standalone clinic-/patient-free B2B production order are implemented. Technician assignment and audited production/QC/rework states are present. | External practice account/history, secure CAD/CAM files, dispatch/tracking/proof, invoice/tax documents, customer payment/receipt/refund and receivable settlement/payout. |
| Supplier/manufacturer | Marketplace catalogue, supplier-scoped fulfilment and delivery-zone management are present; new Shop shipping economics remain PREVIEW_ONLY. | Mixed-seller payable allocation, seller proceeds, DentCash redemption, refunds/returns/disputes, payout/settlement and source-attributed repeat purchasing. |
| Academy/lecturer | Public course and learner journeys exist. | Full direct enrollment/payment/entitlement, assessment/certificate, refund and lecturer payout end-to-end. |
| Employer/recruiter | Public vacancy and application pipeline primitives exist. | Full direct candidate, screening/interview/offer and organization-scoped recruiter/viewer acceptance. |

### Exact-head verification status

- PR #364 is the only open integration candidate. #355 is merged and preserved by its backup ref; #363 and #365 are closed without separate merges.
- CI on the preceding #364 candidate reported passing frontend/backend lint, TypeScript/build and unit tests, but browser login checks failed because E2E helpers selected `input[autocomplete="username"]` while Login renders `input[type="email"]` / `autocomplete="email"`.
- The six stale selectors in five E2E files have been updated to `input[type="email"]`. The following new exact-head CI, Quality Gate, RB-034 and Preview results are required; no browser, role/context, mobile or visual gate is marked passed by this source correction alone.
- Overall release remains **NOT READY**. Negative cross-tenant, branch, revoked-membership, assigned-resource, session-switch and mutation checks must remain enabled.
