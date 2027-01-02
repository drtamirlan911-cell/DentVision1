# DentVision1 continuation checkpoint — 2026-12-23

## Repository, branch and preservation
- Repository verified through GitHub: `drtamirlan911-cell/DentVision1`, repository id `1288096127`, default branch `main`.
- PR #372: OPEN / DRAFT, base `main`, head `audit/commercial-readiness-20261219`.
- Exact PR head observed: `792edebad270601851bad8df954371d64f80efcf`.
- PR size at this inspection: 1,417 commits, 385 changed files, +39,464 / -6,248. This is a material review/merge risk; do not merge as one unreviewed unit.
- Backup branch `backup/pr355-preserve-20261212` is present. Previously recorded preserved SHA: `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`. Do not delete, rewrite or replay it.
- GitHub APIs do not expose the developer workstation's unstaged/uncommitted state. Local working-tree cleanliness remains NOT VERIFIED.
- No main-branch mutation, production deployment, production database access/write, PHI operation, live payment or role assignment was performed.

## Exact-head workflow evidence
Runs associated with the observed PR head:
- Android `51144374087`: SUCCESS. Unit tests passed; preview build and APK publication were skipped.
- RB-034 Context Diagnostic `51144374169`: SUCCESS.
- Quality Gate `51144374162`: SUCCESS (TypeScript no-emit, frontend ESLint, release-gate script).
- CI `51144374303`: FAILURE.
  - frontend-lint: SUCCESS.
  - backend-lint: SUCCESS (backend TypeScript and ESLint).
  - lint-test: FAILURE at root `npm test`.
  - E2E job: CANCELLED after earlier release gates failed; no complete E2E pass.

## Confirmed root unit-test failure
The root suite completed 5,562 passing tests and 1 failing test (5,563 total), across 530 test files. Failure:
- `src/lib/webDesignGuidelines.contract.test.ts`
- Test: “does not confuse supplier workspace lookup and dashboard failures with empty business data”.
- The contract test expects the literal `const loadAllGeneration = ++loadAllGenerationRef.current`.
- Current `src/pages/supplier/SupplierWorkspace.tsx` instead uses `const loadGeneration = ++loadAllGenerationRef.current`, and correctly checks `loadAllGenerationRef.current !== loadGeneration` after asynchronous requests.
- This is a stale source-contract assertion, not evidence of a runtime defect in the generation guard. Correct the test to assert the current variable and preserve the generation-invalidation checks; do not change working production code merely to satisfy an obsolete string assertion.

## Confirmed E2E release-gate failures
From the exact-head CI E2E job:
1. Mobile design gate failed on `/crm/inventory` in mobile Safari: edit-product buttons measured 18px high, below the gate's 36px minimum. Reported labels included “Редактировать товар: IDOR InvItem” and “Редактировать товар: TenantTest Item”. Inspect the actual button CSS and parent layout; restore a real >=36px touch target without weakening the gate.
2. Role design gate reported 78 failures. Explicit excerpts include:
   - `ReferenceError: sidebarText is not defined`;
   - clipped text in admin and doctor `/crm/lab`;
   - undersized inventory edit controls for manager;
   - primary destination not marked active for supplier-owner, supplier-manager, supplier-seller, dental-lab-admin and dental-lab-manager.
   Obtain and inspect the full retained gate diagnostics before making role/navigation changes. Do not mass-adjust snapshots or bypass assertions.
3. Playwright artifact redaction self-test passed, but the actual redaction step failed because unredacted credential material remained in generated E2E artifacts/logs. Treat as a P1 evidence-handling issue. Identify the exact artifact and token pattern from the retained artifact manifest, fix redaction and keep source artifacts unchanged; do not publish raw artifacts.
4. The isolated E2E setup applied the RB-035 period-close and payout-idempotency migrations and the “RB-035 PostgreSQL concurrency and recovery acceptance” step succeeded. This is useful isolated-database evidence, but it does not close RB-035 end-to-end or prove production behavior. The E2E database emitted expected-looking uniqueness/FK errors during cleanup and collision scenarios; inspect individual test assertions before classifying these as defects.

## System-map status
Unlike the prior 2026-12-22 checkpoint, the current exact-head CI completed both “Test system-map AST analysis”, “Generate system map” and “Validate generated system map” successfully. The earlier generated-map mismatch is not a current failure on this head. Preserve generated output and continue auditing route reachability manually; a route without a detected frontend consumer is not automatically dead code.

## Owner / Super Admin contract
The branch contains `docs/audits/OWNER_SUPERADMIN_SEPARATION_2026-12-19.md`. It specifies separate dedicated PLATFORM_OWNER and SUPERADMIN identities; bootstrap must not promote or mutate an existing Super Admin, delete its platform assignment, reactivate an inactive account, or silently create a competing owner. Source-contract and policy tests are described there. Code-level separation is not production account acceptance: distinct production identity configuration and controlled owner/Super Admin login-denial tests remain unverified. Do not inspect or alter production account values during this audit.

## Next safe implementation sequence
1. Update the stale supplier workspace source-contract assertion to match the current `loadGeneration` variable, retaining all race-invalidation assertions; run the focused test and root suite.
2. Inspect the full mobile inventory failure artifact and make the edit control a genuine >=36px target; add a focused responsive regression test.
3. Inspect the complete role-gate failure artifacts. Fix the `sidebarText` runtime reference, lab text clipping and active-navigation state in the shared role-aware navigation implementation; add role-specific regressions rather than relaxing the gate.
4. Trace the unredacted artifact reported by the redaction script, improve redaction coverage, and rerun its self-test plus the full artifact pass.
5. Rerun exact-head CI, Quality Gate, RB-034 and E2E after changes; report each run by exact commit SHA.
6. Continue RB-041 RLS/tenant isolation only in a sanitized schema-only or synthetic staging environment. Current project history says production is the only Neon branch; do not create a data-copy branch from production.
7. Keep RB-029 PHI lifecycle/key rotation/retention/encrypted restore, RB-033 branch protection, RB-031 WebKit/CORS/WebSocket, legal/EDS, payments/fiscal reconciliation, DICOM/PACS/LIS and complete clinic/partner acceptance open until evidence exists.

## Release decision
**RELEASE NOT READY.** Exact-head CI failed root tests and E2E release gates. Quality Gate, backend/frontend lint, RB-034 and Android unit tests passed, and system-map validation passed. These successes do not override the failed root suite, mobile/role gates, or artifact-redaction failure.


## Follow-up fixes prepared — 23 December 2026

The latest CI run on the checkpoint head completed the mobile design gate successfully. Earlier mobile evidence had shown an undersized Inventory edit target; the follow-up adds a 36px baseline and the shared 44px coarse-pointer target without changing the separate stock/history actions.

Confirmed role/navigation defects are being corrected:
- Supplier owner/manager/seller canonical home now opens the same "Заказы клиник" tab the sidebar marks active.
- Dental-lab admin/manager canonical home now opens the same "Мои приоритетные задачи" tab the sidebar marks active.
- Role E2E now keeps the sidebar text variable in scope for both compact-tablet and other viewports. The old block-scoped variable caused synthetic ReferenceErrors during evidence writing.
- The long clinic-to-dental-lab transfer action wraps within narrow cards instead of clipping.

The supplier workspace contract test now asserts the implemented `loadGeneration` variable once and retains the generation race guards; the previous assertion was stale and duplicated.

Playwright artifact redaction coverage is being expanded to password-like JSON fields and auth query/form parameters. The prior run reported an unredacted network trace at `e2e/test-results/visual-agent/.playwright-artifacts-35/traces/0d44794a923d0c55bd9a-3268af25bf7d165ed8fe-retry1.network`; no raw trace or credential value is included in this checkpoint. The next exact-head CI must pass both the redaction self-test and the full recursive scan before any trace artifact can be published.

**Release status remains NOT READY** until the exact latest HEAD passes root unit suite, complete role/context gate, mobile and visual release gates, and artifact redaction. Main and PR #355 remain untouched.


## Follow-up unit and system-map audit — 23 December 2026

On exact HEAD `30f3578`, the root unit suite ran 5,565 assertions: 5,561 passed and 4 failed across three test files. All failures were navigation expectation mismatches introduced by the prior landing-route adjustment:
- Supplier's actual default is Overview, not the sales tab. Overview becomes a first-class sidebar item and the canonical route remains `/supplier`.
- Dental-lab admin/manager default to the Production Board; personal priority tasks remain a separate view.
No permission or tenant-scope regression was found in this evidence. The follow-up aligns role acceptance and tests to the actual default state.

A separate system-map analyzer false negative was identified: its client path resolver only followed top-level variable declarations. Finance API wrappers build `suffix` variables inside function blocks; those lexical query suffixes were therefore treated as path-segment dynamics. The analyzer follow-up resolves nearest enclosing block declarations and strips query-only expansions while preserving dynamic URL path segments. A focused AST regression test is added for the lab finance ledger route.

The Playwright redactor now also checks escaped JSON embedded inside HAR request `postData.text`, in addition to top-level JSON, cookie headers, JWTs and query/form auth fields. The recursive leak scan remains mandatory before artifacts can be uploaded.

The root suite and E2E release gate remain open until the new exact HEAD completes all tests, role/context checks and artifact redaction. Release remains NOT READY.
