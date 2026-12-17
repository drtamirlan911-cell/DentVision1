# DentVision1 — continuation checkpoint

Date: 2026-12-17  
Canonical repository: `drtamirlan911-cell/DentVision1`  
Active integration candidate: [PR #370](https://github.com/drtamirlan911-cell/DentVision1/pull/370)  
Candidate branch: `audit/commercial-readiness-20261217`  
Source HEAD at checkpoint: `fb0c9848eb1a4f32a5884a5336f3e60c212e46f3`  
Main baseline: `c1fd82ac697537e358726b82b05950559dedc6b7`

## Repository and preservation state

- PR #370 is open, not merged, mergeable, and contains the complete PR #369 implementation plus the commercial-readiness audit and follow-up fixes. Do not merge #369 separately.
- PR #369 remains open as a source line but is superseded as the integration target by #370.
- PR #371 is an open draft fallback for the Academy lecturer P0 fix. Its separate E2E run failed; do not use it instead of the integrated and passing #370 candidate.
- PR #367 is stale; do not merge it wholesale.
- PR #355 is merged. Its recovery branch `backup/pr355-preserve-20261212` still exists at `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`.
- PR #364 is merged.
- `main` is unchanged at `c1fd82ac697537e358726b82b05950559dedc6b7`.
- GitHub reports `main.protected=false`. Require branch protection, required reviews/checks, stale-approval dismissal, conversation resolution, and force-push/deletion restrictions before release.
- No production deploy, production migration, production business-data/PHI mutation, or secret change was made during this audit.
- Preserve the distinct `SUPERADMIN` and `PLATFORM_OWNER` roles. The Academy correction narrows the organization-scoped `lecturer` role; it does not remove either platform role.

## Changes already incorporated in PR #370

1. Diagnostic-center branch isolation: referral access is derived from booking/referral branch links and active branch membership, with fail-closed handling for ambiguous multi-branch legacy referrals. The allowed scope is reused across worklist, detail, status/payment, assignment/equipment, comments/files, result signing/amendment, and cashier routes.
2. Partner team boundaries: organization identity is separated from legacy vertical entity IDs; employee rosters are scoped to active memberships in active branches; effective individual permissions and explicit DENY are respected; owner identity is resolved from organization-scoped assignments and protected from removal/re-role actions.
3. Navigation/session corrections: duplicate `/dental-lab` rendering was removed in favor of the canonical scoped laboratory route; legacy URL redirects; valid staff JWTs supplied to optional AI auth now go through full session and active-account validation, while guest/anonymous behavior remains supported.
4. Academy P0 (RB-038): invited lecturers retain `academy.read` rather than `academy.manage`; self-registration rejects caller-supplied Academy membership; owner-issued invitations remain the supported membership path.
5. Academy P1 (RB-039): `GET /api/lecturers` and `GET /api/lecturers/:id` now require `academy.manage`, protecting the operational lecturer directory and verification-document URL metadata.
6. Supplier visual acceptance (RB-040): specialist E2E now visits the real supplier cabinet, checks role-specific navigation and forbidden tabs, and captures desktop/tablet/mobile evidence.
7. System inventory and audit: project route/API/role/workspace inventories and regression gates are present.

## Verification on the candidate

GitHub Actions runs attached to PR source HEAD `fb0c9848eb1a4f32a5884a5336f3e60c212e46f3` completed successfully:

- Frontend lint, backend lint, TypeScript, project/system-map validation, unit tests, build, Quality Gate, and RB-034 Context Diagnostic: SUCCESS.
- CI E2E run `50080355463`: SUCCESS. The artifact manifest records the tested merge ref `refs/pull/370/merge`, merge commit `83aced73f46be6c811c89582c627290a492c9657`, based on the current PR candidate.
- E2E result lines: core 279 passed / 5 skipped; browser UX 4 passed; Mobile Design 19 passed / 5 skipped; role-design 189 passed / 307 intentionally skipped; Visual Agent 147 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and visual release gate completed successfully. The diagnostic digest reported zero unique failure signatures.
- The full role × route authorization matrix is exhaustive on desktop role-1280. Tablet/mobile use critical responsive routes, with separate Mobile Design and Visual Agent coverage; this is not a claim that every role × every route was exercised on every viewport.
- The exact-head npm audit artifacts were inspected. Root workspace: 29 findings (1 critical, 14 high, 14 moderate). Backend workspace: 10 findings (6 high, 4 moderate). These remain open; the critical Vite finding and high runtime/dependency findings require compatibility-reviewed remediation. Do not run blind mass `npm audit fix`.
- Vercel status for this candidate is FAILURE because the account hit its deployment/build rate limit. No exact-candidate Preview URL or manual Preview acceptance is available.
- Visual artifact review confirmed the supplier workspace itself is captured (not the generic AI landing page). Supplier owner/manager desktop screenshots taken after navigating to `/supplier?tab=sales` show the left portion of the sidebar clipped; tablet evidence and the same role's ordinary desktop screenshot do not show this. Treat this as an unresolved screenshot/UI parity finding until reproduced with live DOM bounds on the sales tab; do not assume it is only an artifact.
- The existing Android Actions workflow also ran automatically: unit tests, preview build, and APK upload steps passed. No manual device installation or hardware acceptance was performed. Android APK/device acceptance remains outside the requested scope for this pass.

## Open release blockers

### P0 — do not release

- **RB-041, database tenant isolation:** read-only inspection of the Neon primary branch found 206 public ordinary/partitioned tables, 0 with RLS enabled, 0 with FORCE RLS, and 0 public RLS policies. The catalog session was `neondb_owner` with `BYPASSRLS=true`; this does not prove which principal the live Render API uses. Build the table-to-tenant ownership matrix, establish sanitized staging and a least-privilege non-owner runtime role, design table-specific `USING`/`WITH CHECK` policies, prove positive/negative API and direct-SQL tenant cases, and prepare rollback. Do not bulk-enable RLS in production.
- **RB-035, authorization completeness:** finish the route × role × tenant × organization × clinic × branch × assignment × session × mutation matrix, including revoked/expired membership, archived branches, ownership transfer, direct API and cross-tenant negative tests. Current passing E2E is broad coverage, not proof this full matrix is closed.

### P1 / governance

- **RB-042, dependency vulnerabilities:** root 29 (1 critical / 14 high / 14 moderate); backend 10 (6 high / 4 moderate). Prioritize reachable runtime packages, patch-compatible upgrades first, and isolate Vite/Prisma major upgrades with full regression suites.
- **RB-033, branch protection:** `main` currently reports `protected=false`. This is a repository-settings control, not a source-code fix.
- **RB-038:** code and integrated E2E pass, but the production permission seeder has not been applied/verified. Close only after controlled rollout confirms stale `academy.manage` grants are removed and negative tests pass.
- **RB-039:** route guards and integrated E2E pass; retain operational Superadmin access and verify the production permission boundary at rollout.
- **RB-031:** WebKit/CORS/WebSocket and cross-browser network acceptance still requires evidence.
- Supplier documents: backend has a partial document contract, but the supplier UI still lacks a complete document-management tab/workflow and a verified secure upload/signed-URL policy.

### Commercial lifecycle completeness

- **Diagnostic centers:** finish consent-bound result/history access; validated DICOM/PACS acquisition and viewing; fiscal receipt/invoice; customer-side payment/refund; partial-refund reconciliation; cancellation/rescheduling/chargeback and direct-sale attribution.
- **Medical laboratories:** finish LIS/analyzer integration and independently controlled QC/validation acceptance; customer-facing payment/receipt/refund; persistent customer account/history and reconciliation.
- **Dental laboratories:** finish external-practice account/history, protected CAD/CAM files, dispatch/carrier proof, invoice/tax, customer payment/refund, receivable settlement and payout.
- **Suppliers / Marketplace:** finish platform-adjudicated quantity/line-level returns and exact seller/platform ledger refund allocation; commission reversal and payout-hold reconciliation; mixed-seller delivery allocation and immutable per-seller checkout snapshots. Keep delivery preview-only and DentCash redemption disabled until the financial model is approved and reconciled.
- **Academy:** finish paid enrollment, entitlement, completion/certificate, refund rules and payout lifecycle.
- **Employers / Jobs:** finish vacancy → application → screening → interview → offer → hire → employee onboarding/management lifecycle and offboarding boundaries.
- **Global operations:** staging backup/restore proof, monitoring/incident response, payment-provider/Kaspi live acceptance, Kazakhstan legal/EDS and fiscal/tax acceptance, DICOM/PACS/LIS integration sign-off, and operator/owner acceptance.
- Android APK creation/installation/device acceptance remains excluded from this pass by the user's instruction; record only the automatic CI workflow run above.

## Merge / release decision

**NOT READY FOR COMMERCIAL RELEASE.** Keep PR #370 open and keep `main` unchanged. Do not merge based on green code checks alone: Vercel Preview/manual review, RB-041, RB-035, RB-042 and the remaining vertical/provider/legal/operational gates are not closed. Re-run all required checks on every new candidate HEAD.

## 2026-12-17 — RB-041 first implementation slice (catalog-only, no production writes)

A fresh read-only Neon catalog check confirmed 206 public ordinary/partitioned tables, zero RLS-enabled tables, zero FORCE-RLS tables and zero policies. All 206 public tables are owned by `neondb_owner`. The Neon inspection connection itself is `neondb_owner` with `BYPASSRLS=true`, `CREATEROLE=true`, and `CREATEDB=true`; this does **not** establish the live Render API runtime identity. The Render API service is configured to deploy from `main`, has a `DATABASE_URL` environment key whose value remains hidden, and the existing startup command uses Prisma migrations before starting the API.

A first-pass catalog-only ownership inventory found 151 public tables with one or more broad scope-key-name candidates, 55 without any such candidate, 156 with at least one foreign key, and 49 without an FK (excluding `_prisma_migrations`). Candidate-name counts overlap and include personal/user and patient-child keys; they are not accepted tenant classifications.

Added to PR #370:
- `dentvision-backend/src/scripts/rlsInventory.ts`: SELECT-only system-catalog inventory for tables, columns, owner role, RLS/ FORCE RLS flags, policies, foreign keys, plus the effective runtime database principal and its RLS/superuser/role-creation attributes.
- `dentvision-backend/src/scripts/rlsInventory.test.ts`: conservative classification tests, including proof that `userId`, `patientId`, and a standalone `ownerId` are not treated as verified tenant predicates.
- `dentvision-backend/package.json`: `db:audit:rls` command.
- `docs/audits/RB-041_DATA_OWNERSHIP_MATRIX_2026-12-17.md`: catalog evidence, role-split design, context propagation requirements, rollout sequence and closure criteria.

The inventory classifies every table as requiring manual review; it never proposes or applies RLS policies. No business rows, production schema, DB role, credentials, secrets, Render environment variables, migrations, or deployments were changed. Do not apply RLS in production. Runtime-role verification requires running `cd dentvision-backend && npm run db:audit:rls` from the deployed Render API shell after this script is deployed.

**Verification qualification:** the earlier exact-head `e7f1dae` CI run was cancelled while E2E was still running because newer commits superseded it; frontend lint, backend lint, build, Quality Gate, RB-034 and the automatic Android CI job completed successfully on that SHA. This does not certify the new RLS files; their exact-head checks are queued on the current PR head and must finish before the slice is accepted.

**RB-041 remains OPEN / P0.** Runtime role identity, restricted role and separate migration URL, transaction-local context propagation, the full 206-table ownership sign-off, table-specific policies, direct-SQL positive/negative tests, staging rehearsal and controlled rollout remain outstanding. `main` remains unchanged; PR #355 and its backup remain preserved.
