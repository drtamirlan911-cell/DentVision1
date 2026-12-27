# DentVision1 continuation checkpoint — 2026-12-26

## Repository and preservation

- Canonical repository: `drtamirlan911-cell/DentVision1`.
- Current candidate: PR #372, branch `audit/commercial-readiness-20261219`, target `main`, OPEN / DRAFT.
- Exact HEAD inspected: `204e000b0080029c5080eec01b7f9a9760e5a841` (2026-12-25 08:43:01 UTC).
- PR currently reports 417 changed files and 1,486 commits. No rebase, merge, force-push, or direct write to `main` was performed in this audit.
- PR #355 is merged; preservation commit `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b` was fetched successfully. Preserve `backup/pr355-preserve-20261212`; do not rewrite or delete it.
- `docs/audits/OWNER_SUPERADMIN_SEPARATION_2026-12-19.md` was read from the current branch. It preserves separate PLATFORM_OWNER and SUPERADMIN identities and forbids startup promotion/deletion of the Super Admin assignment.
- Local workstation dirty/clean state cannot be observed through GitHub; it remains UNVERIFIED. Do not infer that the local worktree is clean from a remote branch.
- No production data, PHI, production database, production credentials, or live payment state was queried or changed.

## Exact-HEAD workflow evidence

CI run: `51757234693` for the inspected HEAD.

- Backend lint / TypeScript: PASS.
- Frontend lint: PASS.
- Quality Gate: PASS.
- RB-034 Context Diagnostic: PASS.
- Android CI: PASS (physical APK/device acceptance remains deferred by user direction).
- Root `lint-test`: FAIL at `Validate generated system map`. The AST generator produced changed counts/contracts (939 client request contracts vs committed 938; 352 dynamic matches vs 351; 148 routes without detected client contract vs 149; 192 Prisma models). `git diff --exit-code -- docs/SYSTEM_MAP.md` failed because the generated map was not committed in sync with source.
- Root unit tests were skipped after the system-map validation failure; no root unit-test pass is claimed for this run.
- E2E job: FAIL. Core E2E, browser entry/auth, browser UX, mobile design, role/context, business-owner journeys, organization-owner lifecycle, Playwright CLI smoke and artifact redaction completed successfully.
- Visual Agent: 22 of 98 role/viewport tests failed on the 180-second per-test timeout. The failure stack reports `page.evaluate: Target page, context or browser has been closed` from `writeEvidence()` after the timeout. This is a suite execution-budget/per-test-duration failure, not evidence that 22 product routes independently rendered incorrectly. Inspect per-journey duration and split expensive journeys or reduce redundant navigation while retaining coverage; do not simply raise the global timeout.
- Visual evidence validation also failed. The gate expected a `mobile-390` Visual Agent viewport even though the Visual Agent source defines only `desktop-1440` and `tablet-820`; phone coverage is separately exercised by mobile-design and role-design gates. The gate expectation has been aligned with the source suite in this checkpoint commit. Full E2E must re-run to prove the corrected gate.
- Playwright redaction self-test, actual artifact redaction, and bounded artifact manifest all passed in this run. This supersedes earlier historical notes that actual redaction failed on a previous candidate; do not carry that old failure forward as the current result.

## Corrective change in this checkpoint

- `quality-scripts/visual-release-gate.ts`: changed the Visual Agent viewport evidence contract to the two viewports actually exercised by `e2e/tests/visual-agent.spec.ts` (desktop 1440 and tablet 820). Mobile screenshots remain required through the dedicated responsive and role-design projects. This removes a deterministic mismatch; it does not waive mobile coverage.
- Generated `docs/SYSTEM_MAP.md` is still stale against the current AST output and must be regenerated with `npm run system-map --prefix dentvision-backend`, reviewed, committed, and then revalidated.
- Visual Agent runtime/per-test timeout remains OPEN; no claim of visual acceptance is made.

## Remaining P0/P1 blockers

1. RB-041: route/service/job tenant-context coverage and database RLS policies remain incomplete. Current transaction-local helper/smoke is not proof of tenant isolation across the application. Requires a sanitized/schema-only staging database and least-privilege runtime role; do not clone production Neon data.
2. RB-035: complete end-to-end financial acceptance (collection → allocation → partner settlement → payout → refund/reversal → period close/reconciliation) remains incomplete despite isolated PostgreSQL concurrency/recovery tests passing.
3. RB-029: PHI encryption/key lifecycle, rotation, retention/deletion, encrypted backup and restore proof remain open.
4. RB-033: `main` branch protection and required-check enforcement remain open. No main protection change was made.
5. RB-031: WebKit, CORS and WebSocket acceptance remains open.
6. RB-043: source-level Owner/Super Admin separation is documented and tested; Production identity/configuration acceptance remains blocked pending an approved release window and authorized account verification.
7. Sanitized staging API/database, restore drill, Kazakhstan legal/EDS review, official Kaspi/payment/webhook/fiscal reconciliation, DICOM/PACS/LIS integration, and complete independent clinic/diagnostic/lab/dental-lab/supplier lifecycles remain open.

## Release decision

**NOT READY.** The exact-head CI is not green. No production change or dangerous main-branch operation was performed. Local uncommitted changes remain unverified because no workstation filesystem is available.


## Continuation update — 2026-12-27

- Exact candidate HEAD after this legal hardening cycle: `badea138974f21effe0edc4efb59965f736bb1f7`.
- PR #372 remains OPEN / DRAFT against `main`. No merge, rebase, force-push, direct `main` write, production deployment, production database query/write, schema migration execution, patient-data access or live payment action was performed.
- PR #355 and `backup/pr355-preserve-20261212` were not modified.

### Implemented in this continuation cycle

- Fixed over-escaped regular expressions in `inspectLegalTemplateApproval`. Published B2B templates with valid YAML front matter can now pass the existing approval parser; this affects template publication and partner document-pack creation.
- Hardened platform organization approval: it now resolves the canonical `legal_partner_contexts` mapping, checks that the organization settings pointer matches that partner, requires the complete legal document type matrix, and checks server-verified Kazakhstan EDS evidence for every required document.
- Bound EDS evidence to a canonical SHA-256 signing payload containing the document ID, number, partner ID, template ID, content revision and exact document content. A signature hash that does not match the current document revision is rejected.
- Contract edits now run under a row lock and transaction, create a new DRAFT revision, clear previous approval and all EDS evidence fields, and require review/publication/signature again. Lifecycle status changes are serialized and written to the audit log without creating fake content revisions.
- Removed known legacy demo operator-requisite values independently. Partially corrected old settings can no longer retain the remaining exact demo BIN/address/IBAN/bank/phone/signatory values for contract generation.
- Added focused tests for parser readiness, organization/partner binding, EDS payload replay after content/version/owner changes, EDS invalidation after edits, partial demo-value cleanup, and document-version lifecycle contracts.
- Corrected the legal route contract test's file path for the actual root Vitest invocation. Root Vitest explicitly includes `dentvision-backend/src/**/*.test.ts`.

### Exact validation status

- Quality Gate run `52139250601` passed TypeScript, frontend ESLint and `quality-scripts/release-gate.ts` on commit `977efde2b70ba0ac0b69ea1ea82d652cc6c3cec0`. This run is **not** an exact-HEAD pass for the later commits listed above.
- RB-034 Context Diagnostic run `52139257266` passed on the same earlier commit `977efde2...`; not an exact-HEAD test result.
- CI run `52139257175` on `977efde2...` was cancelled when newer commits arrived. Frontend lint completed successfully; the root lint/test and E2E jobs did not complete. Backend TypeScript step completed successfully before its job was cancelled; backend lint completion was not established.
- The latest observed Vercel status was a build-rate-limit failure (`upgradeToPro=build-rate-limit`), not a source compilation diagnostic. Preview is therefore not confirmed for the current HEAD.
- The newest exact HEAD `badea138...` has no completed exact-HEAD CI/Quality Gate/E2E result yet. Do not state that these new tests pass until the checks run against this exact SHA.

### Remaining legal and release blockers

- NCALayer/eGov provider integration and server-side certificate-chain/signature verification are still **not implemented**. UI correctly states this and explicitly says internal DentVision acknowledgement is not EDS. The EDS gates now fail closed; organization activation remains blocked until a real verified provider callback exists.
- No independent legal opinion or sign-off is present for Kazakhstan contract wording, privacy, patient consent, localization, retention, erasure or cross-border transfer.
- Patient consent readiness remains incomplete: child/guardian authorization, published patient-data and AI consent templates, and complete withdrawal/deletion workflows remain open.
- Kazakhstan data-residency remains unproven. The previous audit observed Neon project metadata in `aws-us-east-2`; active production connection mapping and any separate storage/log/backup regions still require authorized verification. No database region was changed.
- RLS, least-privilege production runtime role, PHI lifecycle/key rotation, encrypted backup/restore, staging API/database isolation, main branch protection and the wider RB-035/RB-041/RB-029/RB-033/RB-031 blockers remain open.

**Release decision: NOT READY.** No function is marked complete solely because source code or a test contract was added; exact-HEAD CI, isolated runtime acceptance and qualified legal review remain required.
