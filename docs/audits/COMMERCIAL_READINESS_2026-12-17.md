# DentVision1 — commercial readiness audit

Audit date: 2026-12-17  
Repository: `drtamirlan911-cell/DentVision1`  
Integrated candidate: PR #370, branch `audit/commercial-readiness-20261217`  
Main baseline observed: `c1fd82ac697537e358726b82b05950559dedc6b7`  
Candidate checkpoint before this report update: `567d8e89dae525c1f9a144b3233fb99ab7ff184b`

## Executive decision

**NOT READY FOR COMMERCIAL RELEASE.**

The integrated candidate includes the full source delta from PR #369, the project inventory/navigation/session corrections, Academy authorization fixes, and additional partner-workspace visual acceptance coverage. It is still an open PR. No direct main write, force push, production deployment, production data mutation or production migration was performed.

The uploaded `DentVision1-main (1).zip` is an old repository snapshot and is not the canonical source. GitHub `main` and the live branches are authoritative. PR #355 is merged and its recovery branch `backup/pr355-preserve-20261212` remains preserved. PR #369 is included in the #370 candidate; do not merge #369 separately. PR #371 remains a fallback copy of the Academy P0 fix, not the integration target.

Android APK creation/installation/device validation is explicitly out of scope for this pass per user direction.

## Candidate scope and current verification state

PR #370 currently contains 77 changed files and covers:
- Diagnostic partner scope and branch-limited team access from #369.
- Project route/API/role/workspace inventory and regression validation.
- Removal of the duplicate legacy `/dental-lab` rendering route; legacy path redirects to the scoped canonical workspace.
- Session-revocation enforcement for valid tokens supplied to `optionalAuth` routes, preserving guest requests.
- Academy lecturer least-privilege and registration boundary correction (RB-038).
- Lecturer registry PII/document read restriction (RB-039).
- Supplier role-specific workspace visual tests and CI evidence publication (RB-040).

At the candidate checkpoint `567d8e89dae525c1f9a144b3233fb99ab7ff184b`, GitHub reported CI pending and Quality Gate/RB-034 in progress. An earlier ancestor checkpoint had frontend/backend lint, build, lint-test and Quality Gate pass, but E2E remained in progress (51 of 84 steps) at the last poll. Those ancestor results are not final acceptance for this candidate. Vercel status reports a daily Hobby-plan deployment rate limit; Preview is **not verified**. Android workflow status is not treated as APK/device acceptance.

All new commits require checks on the exact resulting SHA. Do not merge #370 on ancestor green checks.

## Confirmed P0/P1 security findings

### RB-038 — Academy lecturer privilege escalation (P0)

The invited Academy lecturer role was seeded with `academy.manage`, which guarded platform-wide Academy registry mutations and lecturer verification endpoints without target-Academy scoping. Self-service `POST /api/lecturer/register` also accepted a supplied `academyId` and created an Academy membership without the owner invitation flow.

Candidate correction:
- Preserve the `lecturer` role, but restrict it to `academy.read`; the existing seed reconciler removes stale `academy.manage` links for that role.
- Reject a non-empty self-registration `academyId` before creating a profile or wallet; independent registration persists `academyId: null`.
- Preserve the owner's explicit one-time invitation flow and Academy-owner team routes.
- Keep `SUPERADMIN` as the platform-wide operational role and `PLATFORM_OWNER` separate.

Regression coverage includes permission resolution, registration/invitation source contracts and API E2E probes for denied Academy registry/verification mutations. Exact-head E2E and controlled release-time seed verification remain pending. Production seeding was not run.

### RB-039 — lecturer email and verification-document disclosure (P1)

Previously, authenticated-only `GET /api/lecturers` and `GET /api/lecturers/:id` returned account emails and `ExpertVerification` document URLs. The only identified UI consumer is Superadmin Academy management.

Candidate correction adds `requirePermission('academy.manage')` to both reads. The regression scenario expects a lecturer and PLATFORM_OWNER to receive 403, while SUPERADMIN retains list/detail access. Exact-head E2E remains pending. No actual unauthorized access or PHI disclosure was established by this audit.

### RB-041 — no production RLS policy layer (P0)

Read-only PostgreSQL catalog checks on the current Neon primary branch returned:
- 206 public ordinary/partitioned tables.
- 0 tables with RLS enabled.
- 0 tables with FORCE RLS.
- 0 public policies in `pg_policies`.
- The catalog connection principal was `neondb_owner` with `BYPASSRLS=true`.

Only PostgreSQL system catalogs were queried; no patient, clinic, supplier or payment rows were selected. This proves the current public schema has no RLS defense-in-depth, but it does **not** identify the live Render API runtime credential. The API principal and grants still need safe verification.

Do not bulk-enable RLS on production. Required remediation: classify all tables by tenant ownership and cross-tenant reference semantics; establish approved sanitized staging; introduce a least-privilege non-owner runtime role; create table-specific `USING` and `WITH CHECK` policies; test direct SQL and API tenant-crossing positive/negative scenarios; and prove rollback and operational recovery.

### RB-042 — dependency vulnerabilities (P1)

CI JSON audit artifacts from run `50077000348` reported:
- Root workspace: 29 findings (1 critical, 14 high, 14 moderate).
- Backend workspace: 10 findings (6 high, 4 moderate).

Notable items include Vite `<=6.4.5` (critical advisory, npm's reported remediation is a major Vite 8.4.4 upgrade), DOMPurify `<=3.4.18`, React Router/react-router-dom `7.18.4`, Happy DOM, backend Multer `<=2.4.0`, Zod below `4.6.6`, Prisma config/Effect, body-parser, Nodemailer below `10.1.4`, and qs. These audit counts are from an ancestor lockfile snapshot and must be re-run on final candidate HEAD.

No mass `npm audit fix` was run. Compatible runtime fixes should be isolated first; Vite and Prisma major upgrades require dedicated compatibility work and tests for plugins, routes, schema generation/migrations, uploads and email delivery.

## Partner workspace acceptance

### Supplier

The supplier cabinet includes overview, sales, stock, returns, promotions/ads, analytics, finance, catalog, delivery, team and profile. Current implementation/tests confirm role-gated tabs, owner-only team management, manager finance/delivery access, seller denial of restricted areas, transactional payout request handling, supplier/order ownership checks, returns/dispute boundaries, and removal of supplier membership revoking the user's scoped access.

Existing coverage includes supplier team lifecycle E2E and unit/contract tests for payouts, orders, returns, delivery, catalog and member removal. Full partner commercial acceptance is still incomplete: there is no full E2E sequence covering clinic order → supplier processing → shipping/delivery evidence → return/dispute → payout/settlement across both clinic and partner accounts.

**RB-040 — actual supplier workspace visual acceptance (P2):** previous role screenshots captured the DentVision AI landing page rather than the supplier workspace. The candidate adds supplier owner/manager/seller to the specialist partner viewport suite; it opens `/supplier`, asserts `Кабинет поставщика`, verifies role-specific team/finance/delivery boundaries, and captures the sales workspace at desktop, tablet and mobile widths. CI now uploads `partner-specialists` screenshots as a separate evidence artifact. This remains open until exact-head tests complete and those screenshots/runtime logs are manually inspected.

**Supplier document management gap (P2):** backend `GET /api/supplier-workspace/me` returns document metadata and a partial URL-based create contract exists, but the supplier UI has no document management tab or canonical upload/storage flow. Do not expose arbitrary URLs. Define approved document types, storage/signed URL policy, per-role visibility, replace/delete, expiry, retention and audit requirements before implementation.

### Diagnostic and medical/dental laboratories

The current source includes branch-aware access resolution, capability checks, scoped order reads/mutations, team management, assignment and lifecycle guards. The role-specialist suite has specific medical/dental-lab and diagnostic workspace routes. Existing tests cover branch scoping, direct order access, lifecycle transitions, quality/result workflows, assignments and selected finance/payout invariants. The visual evidence still requires exact-head review. Full LIS/DICOM/CAD-CAM, external customer access, document handling, delivery, invoices/tax and settlement lifecycle evidence remain partial.

## Production hosting and recovery posture

### Vercel frontend
- Connected project is on the Hobby plan; commercial plan/terms suitability and public-domain strategy must be resolved before launch.
- Latest production domain observation pointed to frontend SHA `7f16eec...`, while the live Render API was on main SHA `c1fd82...`; the observed frontend was four commits behind main/backend. Reconfirm deployment SHAs before any release.
- Preview checks have been blocked by the daily build/deployment limit. Preview is not accepted as green.
- Vercel-managed domain SSO/public partner/clinic access was not proven.

### Render backend
- Live backend was observed on main SHA `c1fd82...`, Free service plan, with dashboard health-check configuration differing from `render.yaml`.
- Render dashboard build/start commands and health-check path need reconciliation. A commercial service plan, capacity, uptime and health monitoring must be established.
- Runtime database credential identity has not yet been safely confirmed.

### Neon
- No configured snapshot schedule and no listed snapshots were observed; restore history was six hours at the time of inspection.
- Production branch access controls/allowlisting need review. Do not use live medical data for ad hoc staging.

### GitHub release governance
- `main` was observed with branch protection disabled and no active repository rulesets. Required CI/review enforcement cannot be assumed. An authorized repository administrator must enable PR review, required CI/Quality/RB-034 checks, stale-approval dismissal, conversation resolution and force-push/deletion restrictions.
- No force push or direct main write was performed.

## Other open release gates

- RB-029: PHI lifecycle, key rotation, retention/deletion, encrypted backups, restore and rollback.
- RB-031: WebKit, CORS, WebSocket and cross-browser/network evidence.
- RB-033: branch protection and required checks.
- RB-035: complete route × role × tenant × organization × clinic × branch × assignment × active/revoked/expired-session × mutation allow/deny matrix.
- Approved sanitized staging and recovery test.
- Kazakhstan legal documents, EDS and operational signatures.
- Official payment-provider/Kaspi merchant and callback evidence, webhook reconciliation, fiscal/tax and refund/settlement.
- DICOM/PACS/LIS integrations and dental-lab CAD/CAM file access.
- Full clinic and partner lifecycles, including supplier multi-seller checkout, delivery economics, refunds, returns, disputes and settlement.
- Academy, employer and education provider-backed lifecycle acceptance.
- Physical Android device acceptance and APK review are deferred by explicit user direction.

## Safety and change boundary

- No production data/business rows or PHI were queried or modified in this audit; the Neon check accessed system catalogs only.
- No production schema change, migration, RLS toggle, production seed, credential rotation, payment-provider action or deploy was performed.
- The owner/superadmin separation and existing superadmin role were preserved.
- The #355 recovery branch remains untouched.
- The candidate is an open PR; this document does not close any blocker.

**Final classification: NOT READY FOR COMMERCIAL RELEASE.**
