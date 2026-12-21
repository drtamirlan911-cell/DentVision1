# DentVision1 continuation checkpoint — 2026-12-21

## Repository and preservation
- Repository: `drtamirlan911-cell/DentVision1`.
- Working PR: #372, branch `audit/commercial-readiness-20261219`, base `main`, OPEN / DRAFT.
- Exact current HEAD: `431560e9ae75d2b17b6cf3f2d4ed1baa9206bca2`.
- No merge or direct write to `main` was made.
- PR #355 remains merged; preserve `backup/pr355-preserve-20261212` at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`. Do not delete, rewrite or replay it.
- No new branch was created. Android APK/device acceptance remains deferred.

## CI failure investigation and correction
- Prior candidate `c0ff99b7772acf57a06f427e7104aa7fd7b9e352` CI run `50653345729` failed only in the root `npm test` step.
- The exact failure was a Vitest/esbuild parse error in `dentvision-backend/src/modules/lab/labPlatform.finance.contract.test.ts:71`: the regex source-contract assertion over-escaped closing parentheses, producing `Unexpected ")" in regular expression`.
- 5,304 tests passed; 1 suite failed at transform time. This was a malformed test regex, not a failing business-logic assertion.
- Corrected the regex escaping in commits `443257f6d558a003d997c0cf7ac1750aa2694917` and `431560e9ae75d2b17b6cf3f2d4ed1baa9206bca2`. The latter is current HEAD.
- New exact-HEAD CI run `50671115145`, Quality Gate `50671115137`, RB-034 `50671115119`, and Android `50671115133` were observed IN_PROGRESS. No result is claimed until they complete.

## Latest E2E evidence from prior candidate
Run `50653345729` completed all E2E gates successfully:
- Core: 284 passed, 5 skipped.
- Browser UX: 4 passed.
- Mobile design: 19 passed, 5 skipped.
- Role & Context: 190 passed, 314 skipped.
- Visual Agent: 147 passed.
- Business-owner journeys: 11 passed.
- Organization-owner lifecycle: 8 passed.
- Browser entry/auth, Playwright CLI smoke and visual evidence validation also passed.
Skipped tests are not counted as passed. Re-run against exact current HEAD remains required.

## Dependency audit
- Downloaded the CI audit artifact from run `50653345729`.
- Root `package-lock.json` Git blob SHA in the artifact: `ba7552241d2d6a143ba5de12af31a7f57b9cbb0f`; independently matches the current branch file.
- Backend `dentvision-backend/package-lock.json` Git blob SHA in the artifact: `5e0a0076ed848ca9eb6a018e5a298a08cc8bff08`; independently matches the current branch file.
- Both npm audit JSON reports contain zero vulnerabilities. The older 29-root / 10-backend advisory counts in previous notes are stale for these exact lockfiles. RB-042's npm-audit finding is cleared for these files, subject to continued monitoring.

## Remaining release blockers
- RB-035: full role × route × organization × clinic × branch × assignment × session × mutation authorization matrix.
- RB-041: database-level tenant isolation and RLS; requires approved schema-only or sanitized staging and a least-privilege runtime role. Do not use production data or create a normal production-data clone for RLS experiments.
- RB-029: PHI key lifecycle, retention/deletion, encrypted backup and restore proof.
- RB-033: protect main and require checks/review; current protection was previously observed disabled.
- RB-031: WebKit/CORS/WebSocket acceptance.
- Staging restore; Kazakhstan legal/EDS; payment/Kaspi/webhook and fiscal/tax reconciliation; DICOM/PACS/LIS; complete clinic/partner commercial lifecycle; physical Android/device acceptance.
- Release decision remains **NOT READY**.

## Safety
No production database, PHI, live payment, credentials, schema, migrations, production account/role assignments or production deployment were changed. Continue implementation only in PR #372. Preserve PR #355 and its backup ref. Do not merge until exact-head CI/E2E and release blockers are resolved.


## Exact-head follow-up — 2026-12-21, PR #372 HEAD `c76277746a8b39355e3426e716e09345378db054`

The PR head advanced after the earlier checkpoint. Treat this section as the later evidence snapshot; the local-worktree dirty state remains unavailable through GitHub APIs.

### Exact-head CI run 50716366243 — FAILURE

- Frontend lint: SUCCESS.
- Root lint-test job: FAILURE before unit tests. `npm run system-map` regenerated `docs/SYSTEM_MAP.md`, but the committed generated file was stale. Current generator output reports 828 unique route handlers, 756 registered HTTP routes, 115 routes without detected web/mobile consumers, and 59 diagnostics handlers; the committed file still reported 818, 748, 113 and 51 respectively. The workflow's `git diff --exit-code -- docs/SYSTEM_MAP.md` correctly failed. Root unit tests were skipped as a consequence; no unit-test pass is claimed for this head.
- Backend TypeScript: FAILURE with four diagnostics:
  - `diagnostics.routes.ts:2294`: unresolved `hasCenterBookingFinanceReadAccess` (compiler suggests `hasCenterBookingFinanceManageAccess`).
  - `medicalLab.routes.ts:1231` and `:1236`: readonly transaction where-filter is not assignable to Prisma `TransactionWhereInput`.
  - `medicalLab.routes.ts:1267` and `:1272`: readonly payment where-filter is not assignable to Prisma `PaymentWhereInput`.
  Backend ESLint was skipped because TypeScript failed.
- E2E job: FAILURE in the core suite. Two assertions expected HTTP 404 but received 403. The role/context, mobile, visual-agent, business-owner and organization-owner stages completed successfully in this run; browser entry/auth and browser UX also completed successfully. The job remains failed because the core suite did not pass. One clinic-lab-tech browser journey also reported console errors; exact failing test names and stack traces must be extracted from the uploaded failure artifact before changing authorization behavior.
- Quality Gate run 50716366249: SUCCESS. This does not override CI failures.
- Both committed-lockfile npm audit reports in this run: 0 vulnerabilities in root and backend.
- Vercel status for this head: FAILURE with provider message `build-rate-limit`; this is a hosting quota/build-rate limit, not evidence of a source build failure.

### Required corrective sequence

1. Regenerate and commit `docs/SYSTEM_MAP.md` from this exact branch using the repository's generator; do not hand-edit generated counts.
2. Resolve the missing diagnostic finance-read helper by tracing the existing permission contract and adding a regression test; do not replace it with the manage helper unless read/manage semantics are proven equivalent.
3. Correct Prisma filter typing in the medical-lab finance summary without widening the query scope or changing tenant predicates; add/retain focused tests.
4. Download and inspect the E2E failure artifact to identify the two 403/404 cases and the clinic-lab-tech console errors. Preserve intended authorization denials; update a test expectation only if the route's concealment contract explicitly specifies 403.
5. Re-run full CI, Quality Gate and preview checks on the resulting exact HEAD. No ancestor pass may be used as substitute evidence.

### Safety and state

- PR #372 remains OPEN / DRAFT against `main`; no merge or direct `main` write was made.
- PR #355 remains merged; `backup/pr355-preserve-20261212` remains the required preservation ref at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`.
- No production data, PHI, production credentials, live payments, production migrations or role assignments were accessed or changed.
- GitHub API access cannot establish whether a separate developer workstation has uncommitted changes. Do not claim a clean local tree.
- RB-035, RB-041, RB-029, RB-033, RB-031 and external integration/operational acceptance remain open. Release remains **NOT READY**.
