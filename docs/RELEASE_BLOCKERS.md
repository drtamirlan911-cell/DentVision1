# Current release decision — 2026-12-16

## 2026-12-20 — Platform role exclusion from tenant branch scope

- **Source status: IMPLEMENTED; exact-head verification pending.** The shared auth branch-manager classifier now normalizes dotted role keys and explicitly excludes `platform_*` governance roles before applying the tenant owner/admin suffix rule.
- This keeps platform ownership/support authorization separate from clinic and partner branch scope; canonical tenant roles such as `diagnostic.owner` remain recognized as organization managers.
- Added regression coverage for PLATFORM_OWNER, platform admin/support aliases and SUPERADMIN. RB-035 remains OPEN / P0 until the full route × role × tenant × branch × session matrix is executed in an approved isolated environment.

## 2026-12-20 — Supplier workspace permission overrides

- **Source status: IMPLEMENTED; verification pending.** Supplier write, finance-read, payout-management and team-management routes now use a single explicit permission policy rather than relying only on the coarse `owner/manager/seller` title.
- Baselines remain backward-compatible: owner receives shop/finance/team administration; manager receives shop write and finance management but not team administration; seller remains read-only by default.
- Active, unexpired personal ALLOW/DENY exceptions are loaded only for the authenticated request's exact organization scope. DENY is applied after baseline grants and ALLOW exceptions using the shared permission action hierarchy. No organization-scoped override is borrowed across supplier tenants.
- Wallet visibility requires `billing.read`; requesting a payout requires `billing.manage`; team operations require `staff.manage`. An owner or authorized manager can grant a narrower capability to an employee through the existing personal-permission mechanism, while an explicit DENY removes inherited access.
- Added focused policy tests for role baselines, scoped ALLOW, DENY precedence, the finance read/write boundary and unknown-role fail-closed behavior. Tests have not been run in this implementation block, by request.
- Legacy supplier contexts without a canonical organization keep their existing member-role baseline and do not load personal overrides. They cannot inherit overrides from any other organization.
- **RB-035 remains OPEN / P0** until the complete route × role × tenant × branch × session matrix is executed on an approved isolated environment. No schema, production data, secrets, payment-provider state or deployment settings were changed.

## 2026-12-20 — Supplier finance projection and workspace permission alignment

- **Source status: IMPLEMENTED; verification pending.** The supplier `/me` response now includes effective permission keys from the active supplier Organization, including personal ALLOW/DENY exceptions.
- Dashboard and analytics financial fields use the same scoped policy as the wallet endpoint. An explicit `billing.read` DENY removes finance KPIs and payout history even for a baseline owner/manager. A scoped ALLOW can expose finance-read data without granting payout mutation.
- Supplier navigation and controls now use effective permissions: finance requires `billing.read`, delivery management requires `shop.write`, team requires `staff.manage`, and payout requests require `billing.manage`.
- The payout route contract protects the dedicated `billing.manage` guard instead of generic catalogue-write permission; the UI hides payout mutation from finance-read-only members.
- Focused frontend/backend contract tests were updated for scoped permission visibility, DENY-projected tabs and the finance read-versus-mutation boundary. No tests, lint, typecheck, build, E2E or CI were run in this block, by request.
- No schema, production data, secrets, payment-provider state, deployment settings or `main` changes were made. RB-035 remains OPEN / P0; release remains **NOT READY**.

## 2026-12-20 — Supplier team, invitation and member-access IAM alignment

- **Source status: IMPLEMENTED; verification pending.** Supplier invitations now require the same exact supplier membership and organization-scoped `staff.manage` capability as supplier team routes. Owner keeps the default baseline; manager/seller need an explicit scoped grant. A personal DENY overrides the baseline.
- IAM member-access GET/PUT resolves the actor and target against canonical `SupplierMember.role` plus active organization-scoped ALLOW/DENY exceptions; it no longer relies on the mirrored legacy `seller` PersonRole or a mismatched `supplier.manage` shortcut.
- The member-access dialog's role and effective permissions now reflect the real supplier role (`owner/manager/seller`), while scoped exceptions remain editable and audited.
- Supplier team UI receives the effective `staff.manage` capability from the active workspace read model and does not call team/invitation APIs when the capability is absent.
- Focused invitation and UI contract coverage is being added in this implementation block. No tests, lint, typecheck, build, E2E or CI were run, by request.
- RB-035 remains OPEN / P0 pending the full route × role × tenant × branch × session matrix. No schema, production data, credentials, payments, deployment settings or `main` changes were made. Release remains **NOT READY**.

## 2026-12-20 — Supplier catalogue mutation authorization

- **Source status: IMPLEMENTED; verification pending.** Supplier quick-add, product create, update and delete now require the canonical `shop.write` capability. A read-only seller can no longer mutate products merely because a supplierId is present in the token.
- The shared middleware re-reads active SupplierMember membership on each request, checks supplier activation/suspension, validates any active Organization claim against the exact supplier, and loads personal ALLOW/DENY only for that organization. Legacy supplier contexts without a canonical Organization retain role baselines but cannot inherit cross-tenant overrides.
- Authorization is fail-closed: revoked membership or foreign context receives 403; unavailable permission resolution receives 503. The same middleware does not trust supplierRole from a stale JWT.
- Added focused middleware and route-contract coverage for owner/manager/seller policy, explicit ALLOW/DENY, foreign organization claims, disabled suppliers and failure behavior. No tests, lint, typecheck, build, E2E or CI were run, by request.
- RB-035 remains OPEN / P0; final release remains **NOT READY** until the full role × route × tenant × branch × session matrix is executed in an isolated environment.

## 2026-12-20 — Independent supplier storefront discovery

- **Source status: IMPLEMENTED; verification pending.** The public supplier directory now supports company-name search and returns only active `verified` / `official_partner` suppliers with an active-product count, public logo/description/contact details, minimum order value, return policy and configured delivery zones.
- Supplier legal identity, BIN, legal address, bank details, payout configuration, personal documents and team membership are not serialized in the public directory response. The server may use legalAddress internally to resolve a display city but does not return it.
- Each directory card opens the supplier's own product catalogue. The marketplace product-list endpoint accepts an exact `supplierId` filter while retaining the same active-and-verified supplier visibility predicate; it cannot expose pending/suspended supplier products.
- Supplier-specific catalogue mode preserves the supplier filter while searching, selecting categories and changing cities; platform-wide banners/recommendations are hidden in this mode to avoid mixing competitors' products into a partner storefront.
- API mapping and supplier-integrity contract tests were extended. No tests, lint, typecheck, build, E2E or CI were run, by request.
- RB-035 and RB-041 remain OPEN / P0; release remains **NOT READY** pending isolated security/tenant verification. No schema, production data, secrets, payments, deployment settings or `main` changes were made.

## 2026-12-20 — Supplier order PII and fulfilment permissions

- **Source status: IMPLEMENTED; verification pending.** Supplier orders and return records are now separately protected from catalogue access. Only `orders.read` exposes order rows containing buyer/clinic identity, delivery address, order-line and return data. Aggregated counters remain available without exposing those records.
- Supplier owner and manager receive the default `orders.manage` capability (which implies read); seller receives no order access by default. Explicit organization-scoped ALLOW can provide `orders.read` without mutation, and DENY still overrides inherited role grants.
- `GET /orders` and order fulfilment details require `orders.read`. Shipment creation, proof-of-delivery confirmation, status changes, supplier cancellation/refund retry and dispute responses require `orders.manage`. Dashboard payloads remove `orders` and `returns` arrays if the active member lacks `orders.read`.
- The supplier workspace now hides Sales and Returns tabs from users without `orders.read`, and disables operational handlers and controls without `orders.manage`.
- The global supplier context middleware now verifies any organization claim against the live `SupplierMember` for the same supplier before permission overrides are loaded. Archived, foreign, malformed or non-supplier organizations fail closed with `SUPPLIER_CONTEXT_MISMATCH`; legacy no-organization contexts retain only role baseline permissions.
- Contract coverage was added for buyer-data projection, read/manage separation, fulfillment mutations and exact organization binding. No tests, lint, typecheck, build, E2E or CI were run, by request.
- RB-035 and RB-041 remain OPEN / P0. Release remains **NOT READY** pending isolated route/tenant/RLS validation. No schema, production data, credentials, payments, deployment settings or `main` were changed.

## 2026-12-20 — Supplier permission catalog and delegation UX

- **Source status: IMPLEMENTED; verification pending.** Added `shop.write`, `orders.read` and `orders.manage` to the canonical `PERMISSIONS` registry. The existing permission seed reconciles every `Object.values(PERMISSIONS)` key into the IAM Permission table, so these capabilities become selectable in the current personal-permission matrix on the next approved seed rollout; no new role-wide grants are introduced by this registry addition.
- Permission delegation retains least privilege: a manager who already has `orders.manage` can grant `orders.read`, but only an actor with `staff.manage` can grant a sensitive `*.manage` capability such as `orders.manage`. Owners can delegate the higher capability; DENY remains available to remove inherited rights.
- The IAM dialog now presents the supplier-specific keys with human-readable labels and descriptions, distinguishing order PII viewing from shipment/status/return mutation.
- Added focused permission-catalog and delegation-policy coverage. No seed, database, tests, lint, typecheck, build, E2E or CI were run. The next deployment/seed must be approved and performed on a controlled environment.
- RB-035 and RB-041 remain OPEN / P0; release remains **NOT READY**.

## 2026-12-20 — Supplier self-service onboarding hardening

- **Source status: IMPLEMENTED; verification pending.** Self-registration validates company name, database-defined company kind, Kazakhstan BIN format, international phone and email before creating records. Invalid or unknown input returns a specific `SUPPLIER_REGISTRATION_INVALID` response instead of persisting arbitrary company data.
- Supplier, owner SupplierMember and canonical Organization are provisioned inside one transaction with an advisory lock for same-user/same-name submissions. A duplicate retry now reuses the existing membership and Organization instead of returning a dead-end 409; this also lets a retry recover a previously failed workspace-context synchronization.
- New registration is audited in the same transaction. Legal trust package creation and starter product import remain supplementary and non-fatal; a failed context synchronization returns a distinct retryable `SUPPLIER_CONTEXT_SYNC_PENDING` response with the persisted supplier/organization identifiers.
- The registration form now exposes the valid company types: supplier, manufacturer, distributor and brand representative. A company remains `pending`; copied starter products do not bypass the verified-public-catalogue boundary.
- Added parser and registration-contract coverage for field validation, transaction/idempotency, context recovery and allowed company kinds. No database seed, tests, lint, typecheck, build, E2E or CI were run, by request.
- RB-035 and RB-041 remain OPEN / P0. Release remains **NOT READY**. No production data, schema, credentials, payouts, deployments or `main` were modified.

## 2026-12-20 — Supplier cashback rule integrity

- **Source status: IMPLEMENTED; verification pending.** Product-level cashback now uses one canonical `scopeKey` field from the supplier UI through the API, database rule and DentCash resolver. A prior mismatch (`productId` sent by UI, `scopeKey` persisted by API) meant product overrides were not consistently attached or found.
- Product-scoped rules verify that the target product belongs to the active supplier. Category rules require that the category exists in that supplier's own assortment. `ALL` and `OWN_BRAND` rules clear scope keys rather than carrying unrelated identifiers.
- Default/category/product rules are upserted by supplier + scope + scope key when an explicit rule id is not supplied, preventing repeated saves from creating duplicate rows. A zero-rate inactive rule can now turn off a product override.
- Cashback rates, caps and active flags are validated; start/end dates must be valid and ordered. Rule creation, update and deletion are written to the audit log in the same transaction as the mutation.
- Added focused contract coverage for the UI/API/engine key, cross-supplier product rejection, input bounds and audit events. No tests, lint, typecheck, build, E2E or CI were run, by request.
- RB-035 and RB-041 remain OPEN / P0; release remains **NOT READY**. No schema, production data, credentials, payouts, deployments or `main` were changed.

## 2026-12-20 — Supplier product photo upload validation

- **Source status: IMPLEMENTED; verification pending.** Supplier product photo upload is now aligned with the existing browser flow: raster Data URLs from JPG, PNG, WEBP and GIF are accepted up to the client-side 5 MiB limit. The previous generic 2,000-character imageUrl limit rejected practically every real photo.
- The backend validates base64 encoding, decoded byte size and the file signature against the declared MIME type. SVG, malformed or mislabeled Data URLs, javascript/protocol-relative/http URLs, credentials embedded in HTTPS URLs and unknown local paths are rejected.
- Secure HTTPS CDN URLs and known local storage paths (`/uploads/`, `/storage/`, `/api/storage/`) remain available. An explicit null/empty image still clears the photo on update.
- The API body parser limit is 10 MiB, sufficient for the 5 MiB source image plus base64/JSON overhead; no global request-limit increase was made.
- Added parser coverage for accepted photos, unsafe URL schemes, malformed MIME/base64 and oversized uploads. No tests, lint, typecheck, build, E2E or CI were run, by request.
- No schema, storage bucket, production data, secrets or deployment settings were changed; RB-035 and RB-041 remain OPEN / P0.

## 2026-12-20 — Supplier promotion transaction consistency

- **Source status: IMPLEMENTED; verification pending.** Promotion creation now revalidates the target product inside the supplier-locked transaction and requires that it still be active and owned by the same supplier. A deactivated or reassigned product cannot receive a new public campaign.
- Cashback percent input is limited to 0–15% with no more than two decimal places, preserving exact basis-point conversion instead of silently rounding an arbitrary floating-point value.
- Promotion creation, replacement of prior product targets, replacement/deactivation of the old cashback rule, creation of the new rule and the audit entry now commit or roll back together. Audit failure is no longer swallowed after the business mutation has already committed.
- Added a route contract for lock ordering, active product ownership, atomic audit and precise cashback basis points. No tests, lint, typecheck, build, E2E or CI were run, by request.
- Release remains **NOT READY**; RB-035 and RB-041 remain OPEN / P0. No database, production data, payments, secrets or deployment settings were changed.

## 2026-12-20 — Supplier profile input and Organization synchronization

- **Source status: IMPLEMENTED; verification pending.** Supplier `PATCH /me` now parses a strict allow-list of editable fields and normalizes company name, BIN, address, city, contact person, phone and email. Length, control characters, BIN digits, phone and email format are validated before any transaction starts.
- The profile API rejects system-controlled fields such as status, verification, commission rate and activation flags; empty or unknown payloads are rejected instead of silently ignored.
- Legal identity fields remain locked once the supplier leaves `pending`; phone, email, city and public contact details can still be updated through their separate validated fields.
- On profile update, canonical active `SUPPLIER_COMPANY` Organization presentation fields (name, phone and email) are synchronized in the same transaction, preventing stale names/contact values in context switching and IAM screens.
- Profile changes are recorded through the same transaction's audit entry with changed field names only; sensitive field values are not copied into audit details. The profile UI now exposes the public city field used by directory search.
- Added parser and route-contract coverage. No tests, lint, typecheck, build, E2E or CI were run, by request. RB-035/RB-041 remain OPEN / P0; release remains **NOT READY**.

## 2026-12-20 — Supplier registration BIN uniqueness

- **Source status: IMPLEMENTED; verification pending.** Self-registration now serializes submissions by normalized legal BIN in addition to same-user/same-name idempotency. Concurrent accounts cannot create two supplier records for the same 12-digit BIN through this route.
- If the current user is already a member of the company with that BIN, registration resumes the existing company/workspace. If the BIN is already claimed by a different supplier account, the route returns `409 SUPPLIER_BIN_ALREADY_REGISTERED` and directs the requester to obtain an owner invitation or contact support; it never auto-attaches an unverified user or discloses the other owner.
- The uniqueness guard runs inside the same transaction/advisory lock as supplier creation. No schema uniqueness migration or production data mutation was attempted because RB-041 still blocks production-only schema work.
- Added focused route-contract coverage. No tests, lint, typecheck, build, E2E or CI were run, by request. Release remains **NOT READY**.

## 2026-12-17 — RB-042 Dependency vulnerability backlog

- **Status: OPEN / P1 (dependency security); Critical toolchain finding requires immediate triage.** Findings were read from CI's JSON npm audit artifacts, not inferred from a text summary.
- **Root workspace:** 29 vulnerable package records — 1 critical, 14 high, 14 moderate.
- **Backend workspace:** 10 vulnerable package records — 6 high, 4 moderate.
- **Critical:** Vite is resolved at or below 6.4.5; the recorded advisory includes network-exposed development-server and path-handling risks. npm reports its available remediation as a Vite 8.4.4 major upgrade.
- **High-risk direct runtime dependencies include:** DOMPurify (root, <=3.4.18; template/sanitization bypass advisories), React Router / react-router-dom (7.18.4; denial-of-service and prototype pollution advisories), Multer (backend, <=2.4.0; pending async fileFilter DoS), Zod (backend version below 4.6.6; constrained-collection memory exhaustion), and Nodemailer (backend below 10.1.4; address-parser recipient parsing issues). Other transitive findings include brace-expansion, browserslist, js-yaml, happy-dom, ws, source-map-js, body-parser, qs, semver and Prisma's Effect config dependency.
- **Remediation decision:** no mass npm audit fix was executed. The report proposes major-version changes for Vite and Prisma; blind overrides can break Vite plugins, React Router route data/loading behavior, Prisma generation/migrations, file upload contracts and email delivery. Patch compatible runtime dependencies first in isolated commits, then evaluate Vite/Prisma majors with dedicated compatibility branches and regression suites.
- **Acceptance:** regenerated root/backend audit reports must show zero critical/high production-reachable advisories or a documented exception with reachability analysis, compensating controls and signed release approval. Verify lockfile reproducibility, lint, typecheck, unit/API/E2E, build and preview on exact HEAD.
- **Evidence caveat:** audit report reflects the lockfiles used by CI run 50077000348 (ancestor candidate SHA), not the newer candidate HEAD. Re-run on final HEAD before closure. No dependency or production change was made by this report review.


## 2026-12-17 — RB-041 Production database has no row-level security policies

- **Status: OPEN / P0.** Verified by read-only PostgreSQL system-catalog queries against the current Neon primary branch. No application/business records were selected or modified.
- **Measured result:** 206 public ordinary/partitioned tables; 0 with relrowsecurity=true; 0 with relforcerowsecurity=true; 0 rows in pg_policies for schema public. The database connection role used for this catalog check was neondb_owner, whose rolbypassrls=true attribute is enabled.
- **Important qualification:** this establishes that the current public schema has no RLS defense-in-depth. The catalog probe does not establish which exact credential the live Render API uses; runtime DB principal, connection pooling and grants must be independently verified without revealing secrets.
- **Impact:** tenant isolation currently depends on application/API authorization and query scoping alone. A future missing tenant predicate, unscoped service or IDOR/BOLA defect could expose or mutate another organization's records; there is no database policy layer to independently deny such access. No specific exploit or unauthorized read was demonstrated by this read-only audit.
- **Safe remediation boundary:** do not enable RLS indiscriminately on all 206 tables or change the production database role during this audit. Build a verified table-to-tenant ownership map, classify public/system vs tenant-owned tables and cross-tenant reference tables, create an isolated approved staging environment with sanitized data, introduce a least-privilege non-owner runtime role, add RLS policies with explicit USING and WITH CHECK, test positive and negative cross-tenant cases through both API and direct SQL, then plan a monitored reversible rollout with owner/admin recovery paths.
- **Acceptance:** no commercial release until RB-041 has a reviewed policy matrix, staging proof across all tenant-bearing tables, runtime principal proof, direct SQL/API negative tests, restore/rollback and operational sign-off.


## 2026-12-17 — RB-040 supplier workspace visual acceptance evidence

- **Status: OPEN / P2 verification gap.** The candidate now adds supplier owner/manager/seller to the same specialist partner acceptance matrix used for diagnostic and laboratory workspaces. Close only after exact-head E2E passes and actual screenshots are visually reviewed at desktop, tablet and mobile widths.
- **Root cause:** the general role screenshot test navigated authenticated supplier users back to the DentVision AI landing page before capturing `roles/supplier-*/role-*.png`. Supplier delivery authorization was tested separately, and supplier backend team/payout/returns have contract coverage, but no dedicated actual supplier workspace screenshot was part of the specialist partner artifact set.
- **Correction:** `e2e/tests/role-design-gate.spec.ts` now opens `/supplier?tab=sales` for owner, manager and seller; asserts the real `Кабинет поставщика` heading; checks team/finance/delivery navigation boundaries; visits the owner team screen; and writes role-specific screenshots/runtime evidence on desktop 1280, tablet 820 and mobile 390.
- **Acceptance:** inspect the produced evidence; verify there is no horizontal overflow, clipped primary action, inaccessible mobile drawer, console/API error or unauthorized tab rendering. Existing supplier end-to-end lifecycle and contract tests remain required.


## 2026-12-17 — RB-039 Academy lecturer directory/document disclosure

- **Status: OPEN / P1.** The read endpoints have been restricted in the integrated candidate PR #370; exact-head backend and E2E verification is pending.
- **Root cause:** `GET /api/lecturers` and `GET /api/lecturers/:id` previously required authentication only. Both returned lecturer account email and `ExpertVerification` records including document URLs, although the only identified consumer is the operational Superadmin Academy management screen. Academy owners, invited lecturers and unrelated authenticated users do not need platform-wide registry data.
- **Correction:** both read endpoints now require `academy.manage`, matching the operational Academy registry/verification mutation boundary. The Academy tab remains available to SUPERADMIN; PLATFORM_OWNER remains a separate governance role and is not given this operational permission.
- **Regression coverage:** backend route-contract assertions verify both GET guards. Academy E2E now asserts an invited lecturer can read their own lecturer profile, but receives 403 for the directory and lecturer detail endpoints. Exact-head CI/E2E must pass before closing this blocker.
- **Impact statement:** code review confirms exposure of user email and verification-document URL metadata to authenticated callers; no evidence of actual unauthorized access or PHI disclosure was established in this audit.



## 2026-12-17 — RB-038 Academy lecturer cross-organization privilege escalation

- **Status: OPEN / P0.** The remediation is now incorporated into the integrated candidate PR #370 on branch `audit/commercial-readiness-20261217`. The candidate includes #369 and the Academy privilege correction; all CI, E2E, Quality Gate and Preview checks must rerun on the final combined HEAD before acceptance.
- **Root cause:** Academy invitation acceptance creates an organization-scoped PersonRole `lecturer`; the seeded `lecturer` role also carried `academy.manage`. Academy registry create/update/delete and lecturer level/verification endpoints checked only that permission and did not bind target IDs to the active Academy. This allowed an invited lecturer in one Academy to exercise registry governance against unrelated Academies and lecturers.
- **Second entry point:** `POST /api/lecturer/register` accepted caller-supplied `academyId` and materialized the same organization-scoped role through `syncPersonFromLecturer`, bypassing owner invitation.
- **Correction in candidate:** retain the existing `lecturer` role with only `academy.read`; existing permission reconciliation removes stale `academy.manage` links. Self-registration rejects a non-empty Academy ID before profile/wallet writes and only creates independent profiles with `academyId: null`. The explicit Academy invitation flow and owner-only team routes remain intact.
- **Role boundary:** `SUPERADMIN` keeps the global wildcard; `PLATFORM_OWNER` remains distinct and retains its limited platform governance permissions. No role is removed or merged.
- **Regression coverage:** organization-scoped permission resolver test; backend contract tests for lecturer role, invitation acceptance and self-registration; E2E verifies an invited lecturer can access their own profile but receives 403 for Academy create/update and lecturer-level verification. The E2E probes use empty or nonexistent targets and do not mutate business records.
- **Safety:** no production DB seed, migration, business-data mutation, deployment or secret change was executed. Do not close RB-038 until the integrated candidate passes exact-head checks and the release applies the permission seeder; verify the resulting lecturer role grant and a negative authorization probe during controlled rollout.



## Active candidate and exact-head status — PR #369

- Canonical repository: `drtamirlan911-cell/DentVision1`; active branch `fix/diagnostic-workspace-team-scope-20261216` → `main`; source checkpoint before this update: `c1aeb73bc47e4c6178462a1021036d9261348ab0`.
- PR #355 and #364 are merged; #355 recovery ref remains preserved. PR #367 is stale and is not merged wholesale. PR #369 remains open / mergeable; `main` is unchanged.
- Delivered in the current candidate: diagnostic-center branch allow-list across read/mutation surfaces; employee-name whitespace fix; owner/admin + staff permission gate for organization-wide branch controls; deny-first tab mounting; exact `diagnostics.manage` equipment controls; explicit Super Admin-only guard on `/bi/network` and `/bi/iin-coverage`; Platform Owner / Super Admin separation tests.
- CI, Quality Gate and RB-034 were started on exact source SHA `c1aeb73bc47e4c6178462a1021036d9261348ab0` but were not all complete at checkpoint. Ancestor green results do not certify the current source SHA; the documentation commit requires a fresh exact-head run.
- Vercel Preview remains unavailable due the daily free build/deployment cap. No current visual acceptance is claimed.
- **Decision: NOT READY.** Keep PR #369 open. No release blocker is closed by this source slice.

## Independent release blockers remain OPEN / PARTIAL

RB-029 PHI lifecycle/key rotation/retention/deletion/encrypted backup-restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection/required checks; RB-035 complete route × role × tenant × organization × clinic × branch × assignment × session × mutation matrix; approved staging restore; Kazakhstan legal/EDS; official payment-provider/Kaspi/webhook reconciliation; fiscal/tax; DICOM/PACS/LIS; physical Android/device acceptance; and complete clinic/partner financial and operational lifecycles remain open or unverified.

---

# Historical release decision — 2026-12-15
## Academy learner entitlement and purchase refund — implemented, end-to-end acceptance partial

- **Owner access control:** both responsive Academy learner lists expose suspend/restore. The API requires an Academy-owner context, scopes the enrollment through its course's Academy, requires a reason (8–400 characters), and compare-and-sets enrollment/course/user/status/expiry in a serializable transaction. Audit event records the action and reason. Payment, paid amount, progress, assessments and certificates are unchanged.
- **Refund control:** full course refund requires the canonical paid enrollment snapshot and a matching Finance Core sale. Partial refunds and completed/certificate-bearing course refunds are blocked pending an explicit academic policy. Full refund updates the exact entitlement to `refunded`.
- **DentCash accounting:** the full refund also reverses the exact enrollment's cashback earn in the same transaction. Available value returns from learner wallet to the recorded Academy/Lecturer/Platform funder; spent value creates a pending clawback obligation; pending earn is reversed without wallet movement. The user wallet is not driven negative.
- **Tests:** helper transition coverage, refund service contract tests and Academy E2E owner-flow coverage are present. The current unit/browser gates passed, including 11 Business Owner journeys and 8 Organization Owner lifecycle journeys. These aggregate gates do not certify provider-backed Academy collection, lecturer payout or the still-open post-completion/certificate refund policy.
- **Still open:** complete provider-backed Academy purchase → learning → assessment → certificate → refund journeys in a live browser; certificate treatment for refunds after completion; lecturer/Academy revenue-share, payouts and tax/settlement reconciliation. Academy is not a fully certified independent commercial lifecycle.

## 2026-12-13 — employee-specific permission management

- **Implemented in PR #364:** organization-scoped individual permission overrides (ALLOW / DENY) layered over existing clinic and partner roles. The policy is stored separately from PersonRole in person_permission_overrides, supports an optional expiry, and is audit-logged in the same transaction as the change.
- **Enforcement:** the active organization is resolved from the authenticated workspace token; the API does not accept a tenant ID from the caller. Explicit DENY is checked before inherited role/action permissions. An override cannot cross organizations or create platform/admin/security access.
- **Grant boundary:** a manager can only add a permission they already hold. Sensitive manage/delete, clinical sign-off, audit and backup rights require staff.manage. Self-escalation and changes to protected owner/director accounts are blocked. Role assignment/removal is separate and requires staff.manage.
- **Scope boundary:** personal permissions do not add branch membership or task ownership. Branch/assigned-resource filtering remains a separate access constraint and must still be enforced by each resource query.
- **Management UI:** a shared permissions editor is connected to clinic staff, diagnostic-centre/medical-lab teams, dental-lab teams, supplier teams and academy lecturer teams. It shows role inheritance and supports per-permission inherit/allow/deny with optional expiry. The employer workspace now exposes its employee directory, invitations, invitation revocation, role management and the shared per-person inherit/allow/deny editor with optional expiry, so it is included as a connected team screen. Existing roles remain the source of baseline rights; this is not a free-form role-creation tool.
- **Remaining validation:** exact-head CI, migration execution, tenant/role/branch matrix, session revocation/expiry and all vertical acceptance must pass before release. This feature does not close RB-035 or change the overall release decision.
## 2026-12-13 exact-head review — dental-lab direct B2B order (production implemented / finance and delivery open)

- **Implemented in PR #364:** verified public dental-lab/service discovery; strict external-practice `DIRECT_B2B` quote intake; one-time-secret quote retrieval (request ID + normalized phone + credential; only hash stored); customer acceptance of a fixed quote; row-locked/idempotent creation of a standalone lab-owned `DentalLabDirectOrder`; branch/role-scoped work queue; technician assignment; audited production/QC/rework/delay/cancel/completion transitions.
- **No clinic fabrication:** the direct order is linked to the external B2B customer, inquiry and lab. It has no Clinic or Patient foreign key and does not reuse legacy clinic-bound `LabOrder`.
- **Commercial-field security correction in the current PR #364 line:** the direct-order API now returns agreed amount, payment status, quote note and external practice contact details only to manager roles. Technician, QC, coordinator, logistics and finance-only roles receive redacted fields. UI controls apply the same restriction; regression tests cover allow/deny roles.
- **Still OPEN:** external-practice account/history; secure CAD/CAM file exchange; direct-order dispatch, carrier tracking and delivery proof; invoice/tax documents; customer payment, receipts, partial/full refund and receivable settlement/payout; repeat-order history. New direct orders currently begin as unpaid.
- **Clinical/privacy boundary:** the public commercial form must continue to reject patient identifiers and clinical identifiers. Patient-specific files or case details require separate consent, legal purpose, authenticated account binding and controlled file permissions.
- **Verification:** CI 49358103068, Quality Gate 49358103099, RB-034 49358103101 and Vercel Preview passed on PR merge candidate ea0eec13dd4dc6a32d05e0695b1c80936833912c (source HEAD e50926da61b1709960db259f133cc5f90fdbafd2). Any later commit requires new exact-head evidence.
- **Security:** latest exact-head npm audit: web 15 High / 13 Moderate; backend 6 High / 2 Moderate. Review reachability/patch compatibility; do not accept incompatible major upgrades or automated Prisma/Vite downgrades.
- **Release: NOT READY.** RB-029/031/033/035, staging/restore, legal/EDS, official provider/payment acceptance, DICOM/PACS/LIS, Android and full clinic/partner lifecycle acceptance remain independent release gates.

## Marketplace returns and multi-seller refunds — 2026-12-15 (fail-closed guard implemented / workflow OPEN)

- Buyer return requests persist canonical order-line, supplier and quantity snapshots. Supplier replies are evidence for platform review, not a financial instruction. There is no complete platform adjudication route that creates the matching financial reversal.
- The generic refund endpoint and refund service reject `order/shop_order` payments before any seller/platform ledger lookup or wallet/payment mutation. This prevents a buyer-selected partial amount from being distributed across arbitrary seller rows.
- Regression coverage: route security and refund service unit tests enforce the deny boundary; E2E PAY-009/PAY-010 prove full and partial direct refunds return 409, leave payment `paid` and create no refund ledger entry.
- **Still OPEN:** platform adjudication bound to approved return line/quantity snapshots; exact supplier and platform sale-row allocation; agreement §4.4.2 shipping treatment for normal-quality returns, §4.4.3 defective-goods full refund and supplier recovery, §4.4.5 commission reversal; payout holds, chargebacks, tax/fiscal documents, webhook/idempotency reconciliation and buyer notifications. Do not reopen generic refunds until this complete path is tested.
- Delivery remains `PREVIEW_ONLY`; DentCash redemption remains paused. No delivery amount is charged or allocated to a seller in the current safe checkout path.

## P1 — Independent partner acquisition and direct intake

**Status: OPEN / PARTIAL.** Clinic referrals must be one acquisition source, not the exclusive path to partner revenue.

- Diagnostic centers now have public discovery/booking plus an independently owned operational journey for `PUBLIC_ONLINE` and role-gated `WALK_IN` origins. Accepted direct bookings are materialized into center-owned encounters without creating a clinic, Patient or referral surrogate. The partner inbox exposes branch-scoped worklists, assignment of center staff and modality, status transitions, assigned-radiologist signed/versioned reports, append-only corrections with a mandatory reason, and an auditable result handoff. A correction clears the prior delivery proof and returns the case to `COMPLETED`, requiring a fresh handoff. Finance roles can issue a server-priced diagnostic-booking payment; confirmed payments are posted to partner economics. The payment service already supports idempotent partial/full reversal against the exact `DIAGNOSTIC_3D` partner-economics transaction, including wallet/payout holds; the center's finance UI now exposes a reason-required full refund using a stable idempotency key. **Still open / PARTIAL:** real modality acquisition and DICOM/PACS transfer/viewing, complete customer history/result portal, receipts and fiscal documents, a customer-facing payment/refund experience, cancellation/reschedule policy after clinical work starts, refund-to-case reconciliation UI for partial refunds, and direct-sale reconciliation/analytics. Current code-level flow is not production certification.
- Medical labs have public discovery/direct intake, a branch-scoped WALK_IN enquiry queue, clinic-free eligible order conversion, immutable per-test price snapshots, prescription/preparation checks, specimen chain of custody, QC/independent validation and credentialed public result access. Analyzer/LIS integration, customer payment/receipt/refund, fiscal documents and persistent customer account/history remain OPEN.
- Dental-lab direct acquisition is now beyond lead capture: PR #364 includes one-time-secret quote retrieval, fixed-quote acceptance and an independent clinic-/patient-free `DentalLabDirectOrder` with audited role/branch-scoped production/QC/rework. Practice account/history, secure files, dispatch/proof, invoice/tax, payment/refund and independent receivable settlement remain OPEN; this vertical is still partial.
- Supplier Marketplace, Academy learner signup and Employer candidate funnels provide partial direct channels; prove the complete conversion-to-settlement/entitlement lifecycle and source analytics.

**Diagnostic branch control status:** the diagnostic booking intake stores a canonical Branch relation and applies the active-organization/branch resolver to inbox reads, counts, status mutations, encounter worklists, staff assignments and result operations. Owners/admins remain center-wide; manager/operator/reception are branch-scoped; assigned radiologists see only their assigned encounters. Public booking resolves a unique default/sole branch and refuses ambiguous multi-branch routing. Both direct public and walk-in intake require a privacy acknowledgement and store its timestamp. This closes the code-level branch scope for the implemented encounter workflow only; independent cross-tenant/role matrix, physical modality isolation, clinical acquisition and full billing lifecycle remain open.

**Release/market acceptance:** each partner must complete a synthetic direct journey appropriate to its vertical: diagnostic/medical-lab B2C and walk-in where the service is eligible; dental-lab external B2B clients; supplier direct buyers; Academy direct learners; employer direct candidates. No fake clinic/doctor/customer records. Keep this open until end-to-end evidence, negative tenant tests, consent and finance reconciliation are attached to an exact SHA.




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


## Current blocker disposition

| Gate / workstream | Current disposition |
|---|---|
| PR #364 CI | PASS on source head `6525141edd1f3cc07ac6aeca732074ec983edad5`; rerun after this documentation commit |
| Quality Gate | PASS on source head `6525141edd1f3cc07ac6aeca732074ec983edad5`; rerun after this documentation commit |
| RB-034 Context Diagnostic | PASS on source head `6525141edd1f3cc07ac6aeca732074ec983edad5`; rerun after this documentation commit |
| Role & Context E2E in PR #364 | PASS in CI run `48982816030`; older red main run `48949517420` is historical evidence for the unmerged main baseline |
| Vercel Preview | BLOCKED / NOT VERIFIED: GitHub status reports build-rate-limit restriction |
| RB-029 | OPEN: PHI inventory/lifecycle, key deployment and rotation evidence, retention/deletion, backup/restore and operator sign-off |
| RB-031 | OPEN: WebKit, CORS, WebSocket and cross-browser environment proof |
| RB-033 | OPEN: main currently reports branch protection disabled and required checks enforcement off |
| RB-035 | OPEN / PARTIAL: full route × role × tenant × organization × clinic × branch × session × mutation allow/deny and lifecycle coverage |
| Supplier checkout and settlement | OPEN: per-supplier delivery allocation, immutable price snapshots, refunds and settlement reconciliation |
| External vertical acceptance | OPEN / PARTIAL: legal/EDS, payment-provider acceptance, DICOM/PACS/LIS, Android devices, staging restore and operator/clinic/partner sign-off |

The old main-line Role & Context failure must not be described as a failure of the current #364 candidate: the exact candidate E2E role/context gate passed. Conversely, the candidate's green test gates must not be described as production readiness or as evidence that unmerged main has already received these changes.

---

## Unified candidate checkpoint — 2026-12-12 (single PR #364)

**Integration structure:** the former #363 authentication/context change and former #365 documentation reconciliation are consolidated into PR #364, the sole candidate targeting `main`. The source branches remain preserved. Do not merge or close the remaining candidate content separately from #364.

**Exact-head gate rule:** pre-consolidation #364 head `352a15be3a3560823622e2c227fef4743c6650ba` had CI `48981810261` in progress, Quality Gate `48981810264` successful and RB-034 `48981810241` successful. These results are not valid evidence for the consolidated head. Rerun every required gate on the exact resulting SHA.

**Release decision: NOT READY.** The known Role & Context E2E failure on main remains unresolved. RB-029 PHI lifecycle/key management/retention/restore, RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection proof, RB-035 full authorization matrix, payment-provider and settlement acceptance, legal/EDS, DICOM/PACS/LIS, Android device acceptance, staging/DR and full clinic/partner vertical lifecycle/operator acceptance remain open or partial.

**Supplier checkout safety:** delivery-zone selection is a preview only. Checkout must not charge a zone tariff until per-supplier delivery allocation, server-side recomputation, immutable price snapshots, refunds and ledger/settlement reconciliation are implemented and accepted.

**Authentication acceptance:** verify normalized email is used consistently for throttling and lookup; verify Super Admin global context and regular-user clinic context; verify current-session-only transactional rotation and negative authorization boundaries. Do not weaken role/context assertions to obtain a green gate.

---

## Release checkpoint — 2026-12-12 (post-#355 mainline reconciliation)

**Overall release decision: NOT READY.** This is a current-state reconciliation, not a release approval.

- **Main baseline:** `9a60b707f431a69fb8964f8b419cf49c4e80a903`; includes PR #355 (merge commit `f8820e5802d31c67df52327965a853a1cf96d087`) and #362. PR #355's 193-file integration is retained in main and its preservation ref remains `backup/pr355-preserve-20261212` → `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`.
- **Main verification:** Quality Gate runs on main passed; full CI `48949517420` failed the Role & Context E2E gate. Exact diagnostics include live API/lazy-chunk requests not settling within the request-drain contract and supplier-manager `/api/auth/me` / `/api/auth/refresh` 401 responses. Do not call the role gate passed or weaken the pending-request / authorization assertions.
- **Supplier zone candidate:** PR #364 latest code head `adae5c12a4f8a50e298286c43a871b52eca6ddc8`. CI `48980315259` is queued, RB-034 `48980315209` and Quality Gate `48980315232` are in progress. Legacy `Order.supplierId` is now the exclusive fallback owner for unsnapshotted lines. Full exact-head CI remains required; no full-CI pass is claimed.
- **Authentication candidate:** PR #363 head `0ad5904a2e6646a3c99dadee66e06387b197925c`; Quality Gate passed, but full CI `48977445025` remains in the Role & Context release gate since 13:02:45Z. Lint, main E2E, browser UX and mobile design stages succeeded; diagnose the outstanding gate before acceptance.
- **Partner economics/security:** PR #357 is closed as superseded after all ten changed paths were verified present in current main (including the 8% canonical rate and Super Admin Partner Program boundary); its stale branch is preserved. The older PR's failed CI is not a separate current main failure. Retain the canonical rates in `docs/business/DENTVISION_PARTNER_ECONOMICS.md` v1.3.
- **Unmerged overlapping supplier work:** PR #361 is not to be merged wholesale alongside #364. Selective changes are in #364; remaining unique diff review is pending. PR #351 remains preserved as Draft.

### Release gates still OPEN / PARTIAL

- **RB-029 P0 — PHI lifecycle and key management:** approved data inventory and PHI consumer sweep, historical ciphertext counts, key ID/version/retention/old-key operational evidence, worker drain, staging migration/backfill/rollback, audit/exception ledger, backup/restore rehearsal and operator sign-off. Code support is not rollout evidence.
- **RB-031 — browser/network:** WebKit, CORS, WebSocket and cross-browser behavior require exact environment proof.
- **RB-033 — source governance:** branch protection and required status/review rules require settings evidence; do not infer them from a green PR.
- **RB-035 P0 — authorization and lifecycle:** complete route × role × tenant × organization × clinic × branch × active/revoked/expired-session × mutation allow/deny matrix, including partner role boundaries, branch transitions and resource ownership.
- **Payments / settlement:** official provider acceptance (including Kaspi where applicable), webhook/idempotency/refund and ledger reconciliation; supplier payouts and split-supplier orders need persisted per-supplier delivery-price snapshots before checkout can charge delivery. The current selected-zone preview is not the authoritative checkout total.
- **Legal / EDS:** legal acceptance, terms/versioning, signatures and operational evidence.
- **DICOM / PACS / LIS:** real modality/analyzer integration, interoperability, signing/release and operational tests.
- **Android / physical devices:** real hardware acceptance for scanner, camera, notifications, connectivity and offline recovery.
- **Partner lifecycle:** one end-to-end accepted journey per vertical (diagnostics, medical labs, dental labs, suppliers, Academy/lecturer and employers), including returns/remake/refund/payout where relevant; synthetic fixtures alone do not constitute production operator acceptance.
- **Clinical/mobile and odontogram:** clinically reviewed correct 32-tooth FDI representation, surfaces/statuses, accessible editing, small-screen behavior and WebGL/2D fallback.
- **Staging / DR / operator sign-off:** isolated staging rehearsal, backup restoration, rollback and release-owner sign-off.

No production/staging data, PHI, live payment, secret/key, legal signature or deployment was accessed or changed during this repository reconciliation.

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
- **Source-of-truth alignment:** this preserves the master specification distinction between a saved clinical finding and missing data, and the cabinet UX rule that critical clinical state must be explicit. Missing data is not a healthy finding.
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

## Follow-up checkpoint — 2026-12-11 (visual evidence integrity)

- The next exact-head verification must include the backend import correction and diagnostic center/laboratory header correction now present in the PR branch.
- Visual Agent artifact `visual-evidence-agent-48713289522` covers 49 roles × 3 viewport sizes (desktop 1440, tablet 820, mobile 390); all 147 runtime summaries have empty console/page/failed-request/HTTP/server error arrays.
- White PNGs in the role-design ZIP were not failed layouts: their runtime metadata was `skipped`. The role-gate `afterEach` hook captured `about:blank` for skipped projects. It now deletes skipped PNGs and records `screenshotCaptured: false`; failed tests still keep diagnostic screenshots, and passed projects keep their actual captures.
- Exact-head CI must confirm the artifact change and role/context workflow. Do not infer extra viewport acceptance from skipped role screenshots or close the visual blocker without the separate agent/mobile results.

**Release classification: NOT READY.**

---

## Current continuation checkpoint — 2026-12-11 (PR #355)

- Active integration remains `feature/medical-lab-role-queues-20261204` → PR #355 → `main`; no new branch, merge, main write or history rewrite.
- Run `48713289522` is the visual/E2E evidence baseline on pre-change HEAD `c62fdba5da535654218d4d332a73ada835f3c85f`. Quality Gate and the sampled browser/mobile/visual gates passed. Role/context design still failed one assistant `/crm/schedule` scenario with an unresolved `GET /api/branches`.
- A root-cause correction is now in the integration branch: the global workspace selector receives the active branch display label from `/api/iam/me/contexts` and no longer requests the complete branch inventory while closed. The full list is loaded only on explicit menu open; the query's cancellation signal reaches `fetch`.
- **Do not mark the role/context E2E blocker closed yet.** Exact-head CI and visual runs must pass after this correction. The retry's `401 /api/auth/me` and `401 /api/auth/refresh` are tracked separately until a fresh run confirms whether they were secondary to the prior scenario or an independent session defect.
- Remaining OPEN/PARTIAL release boundaries are unchanged: RB-035 route × role × tenant × organization × clinic × branch × session allow/deny and mutation coverage; RB-029 PHI lifecycle/restore; legal/EDS; official payment-provider acceptance; staging restore; browser/network and branch-protection evidence; DICOM/PACS/LIS; Android hardware; complete partner vertical lifecycles; and clinical/mobile acceptance of the odontogram.

**Release classification: NOT READY.**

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
## 2026-12-02 security follow-up — root dependency audit

- Vercel's 2026-12-02 Preview install log reported **29 npm advisories**: 1 critical, 14 high, 13 moderate and 1 low. This is a package-install audit finding, not evidence of production exploitation.
- The root lockfile contained one resolved `cross-spawn@7.0.6` package, pulled transitively by ESLint 9.39.5 (`cross-spawn: ^7.0.6`). The backend lockfile contains no `cross-spawn` entry.
- GitHub-reviewed advisory `GHSA-ghv9-86vm-4v8m` / `CVE-2026-137199` marks `cross-spawn >=7.0.0 <7.1.0` as critical and lists 7.1.0 as the first patched version. The candidate moves the one root lock entry to **7.1.2**, which remains inside ESLint's declared `^7.0.6` range. The upstream v7.1.2 release also fixes a Windows batch-file path regression introduced by 7.1.0; the tarball integrity and three unchanged transitive dependencies were cross-checked against a separate v7.1.2 package lock.
- No forced major upgrade, direct ESLint version change, backend package change or production/staging operation was made.
- **Remaining security work:** the remaining 28 audit advisories still need package-level npm audit JSON and reachability review. A name-only scan of the latest 200 public GitHub high-severity npm advisories did not produce an exact lockfile match, but this does not prove that all high/moderate/low npm audit findings are absent; npm and GitHub advisory datasets may differ. Do not mark dependency risk closed until the exact post-install audit report is captured and each remaining item is classified.

---

## Current release checkpoint — 2026-12-02 (deterministic CRM visual fixtures, PR #353)

- Mobile visual evidence now explicitly activates `E2E Clinic A` after login and asserts that the seeded patient and appointment are rendered before saving CRM screenshots. The former mobile gate checked layout geometry but could capture another first-listed clinic membership with no seeded CRM records.
- E2E appointment fixture now sets `Appointment.branchId` to the same active default branch already assigned to the patient. The appointments API filters by active branch; a branchless fixture could disappear after a branch was selected.
- This change corrects the E2E validation context and seed consistency; it does not imply a production CRM data defect or certify tenant authorization. RB-035 remains OPEN.
- Previous exact-head parent `01aa386c364f1a598cdf48563baaaf0fa2239f4b`: Quality Gate and RB-034 succeeded; core E2E, browser UX and mobile geometry gate succeeded; role/context gate was still running when this follow-up was prepared. All checks must run again on the new exact head.
- Performance follow-up remains OPEN: Vite build reported the main entry chunk at 741.68 KB minified / 233.47 KB gzip and vendor-charts at 432.22 KB / 123 KB gzip. Do not raise or suppress the chunk warning threshold; evaluate route/feature lazy loading in a separate verified change.
- Existing legal/EDS, PHI retention/restore, branch-protection, complete RB-035, official payment provider, DICOM/PACS/LIS, mobile clinical odontogram and partner lifecycle blockers remain OPEN or PARTIAL.

**Release classification: NOT READY.**

---

## Current release checkpoint — 2026-12-02 (canonical role/browser matrix parity, PR #353)

- **Canonical repository:** drtamirlan911-cell/DentVision1. Continue only on PR #353 / branch integrate/jarvis-product-knowledge-20261125; target main remains 88ac207cefad1ba42e3b272b3e4a868662eb91bb. PR #353 is OPEN / not merged. PR #351 remains separate and is not a wholesale merge target.
- **Reviewed source parent:** 55d2797e2196b73bf3e5972494cb9caa20f1d3c3. At this parent, role-design E2E declares 27 base profiles plus 22 specialist partner profiles (49 unique role identities); Visual Agent declares the same 49 identities and runs responsive desktop/tablet/mobile journeys.
- **Canonical inventory parity:** the source registries contain 8 clinic roles and 28 diagnostic / medical-lab / dental-lab scoped roles. The 49 browser identities include all 36 canonical roles. A new source-level E2E regression reads both canonical registries and asserts that every clinic/partner role has a matching role-design and Visual Agent identity. MEDICAL_LAB_TECHNICIAN maps explicitly to the seeded medical-lab-tech identity.
- **Acceptance boundary:** profile enumeration is not full authorization certification. The specialist partner acceptance suite checks context switching, primary navigation, prohibited navigation and selected denied deep links; the Visual Agent checks sampled journeys at three viewports. The complete RB-035 route × role × tenant × organization × clinic × branch × session negative matrix, mutation workflows and full partner lifecycle acceptance remain OPEN.
- **Exact-head evidence on reviewed parent 55d2797:** CI run 6624 was CANCELLED; Quality Gate run 11259 SUCCESS; RB-034 run 1650 SUCCESS; Vercel commit status SUCCESS. The code and documentation update in this commit advances the PR head. All required checks must be re-read on the new exact SHA; old green results do not certify it.
- **Other OPEN gates:** RB-029 historical PHI inventory, retention/deletion, key rollout and verified restore/rollback; RB-031 WebKit/CORS/WebSocket; RB-033 branch-protection evidence; legal/EDS; official Kaspi provider; physical Android; DICOM/PACS/LIS; Dental Lab D10 settlement; Marketplace/Supplier returns and payouts; Academy/Community completion; employer lifecycle; public discovery; and clinical/mobile acceptance of the odontogram remain OPEN or PARTIAL.
- **Commercial policy unchanged:** diagnostic/3D centers, medical-analysis laboratories and dental laboratories retain separate active-branch subscriptions plus settlement-based transaction commissions. Clinic CRM SaaS remains a separate revenue stream.
- **Environment boundary:** no production/staging database, PHI, secrets/keys, live payment provider, legal signature or production deployment was accessed or modified.

**Release classification: NOT READY.**

## Current release checkpoint — 2026-12-01 (Academy owner / supplier role coverage, PR #353)

- **Main baseline:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. **Candidate:** [PR #353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, target `main`; OPEN / not merged. PR #351 remains separate and is not a wholesale merge target.
- **Source HEAD before this checkpoint:** `ca5f251ea267e8a0309ff580453771777007b69d`. The release-blocker document update advances the branch again; all checks and Preview must be re-read on the post-documentation HEAD.
- **Previous exact-head evidence:** at `a5be366725008b9a8d4208657bc0e1042a830ab3`, backend lint, frontend lint, unit tests, Quality Gate and RB-034 all passed. E2E was cancelled after later commits superseded that head. This does not certify the current candidate.
- **Current candidate at checkpoint time:** CI (backend lint, frontend lint, unit tests and E2E), Quality Gate and RB-034 were in progress on `ca5f251`. Vercel Preview was QUEUED, not READY. A queued/building/limited Preview is not deployment verification.
- **Academy owner:** self-service organization creation now assigns `academy_owner`, returns to `/academy/workspace`, and repairs legacy generic `owner` / `lecturer` assignments on idempotent retries. The scoped role receives only `academy.read`; course, learner and team operations also check immutable `Academy.ownerId` and the active Academy organization. It does not receive clinic `OWNER` rights or platform-wide `academy.manage`.
- **Supplier staff:** E2E identities now represent supplier owner, manager and seller as real `SupplierMember.role` values. Their UI/Visual Agent journeys are distinct; team is owner-only and finance is owner/manager. No clinic-wide `MANAGER` role is granted to a supplier manager.
- **Role sample:** role-design and Visual Agent matrices now each contain 27 identities. This is still a sample, not certification of all 8 clinic + 28 specialized diagnostic/laboratory role definitions. `job_seeker` remains a presentation alias; candidate lifecycle is exercised under the existing `STUDENT` account, not a distinct backend IAM role.
- **Academy partial scope:** courses, students and team are connected in the owner workspace. Content, assessments, certificates, schedule and finance remain partial and must not be represented as completed.
- **Remaining release blockers:** RB-029 historical PHI inventory/backfill, key lifecycle/rotation, retention/deletion and verified restore/rollback remain OPEN / P0; RB-031 WebKit/CORS/WebSocket and RB-033 branch-protection evidence remain OPEN; RB-035 full route × role × tenant × organization × clinic × branch × session authorization matrix remains OPEN. D1/D2 staging and restore, legal/EDS, official Kaspi evidence, Android runtime, DICOM/PACS/LIS, Dental Lab settlement, Marketplace/Supplier returns/payouts, Academy/Community completion, employer lifecycle and odontogram clinical/browser acceptance remain OPEN or PARTIAL.
- **Commercial policy unchanged:** partner branch subscriptions plus transaction commissions remain active for diagnostic/3D centers, medical analysis laboratories and dental laboratories. Clinic CRM SaaS remains separate.
- **Environment boundary:** no production/staging database, PHI, secrets/keys, payment provider, legal signature or production deployment was accessed or modified.

**Release classification: NOT READY.** Cabinet-role improvements and green source checks do not establish complete role certification, operational readiness, regulatory compliance or production readiness.

---

## Current release checkpoint — 2026-11-30 (RBAC / clinic cabinet coverage follow-up, PR #353)

- **Main baseline:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. **Candidate:** [PR #353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, target `main`; OPEN / not merged. PR #351 remains OPEN/DRAFT and is not a wholesale merge target.
- **Source snapshot before this checkpoint:** `3939205282f66aae07becc9b57f11ec29dafd381`. The previous source SHA `fadf7d0dce118ddbb2470db185dd6b6484dbc9d7` passed Quality Gate and RB-034; CI was cancelled when later commits landed. The current candidate's CI, Quality Gate and RB-034 were running at this snapshot. The documentation commit changes the SHA again; exact-head checks must be re-read after it.
- **Workspace identity:** `selectWorkspaceContext` now treats `scopeId` and `organizationId` as one identity pair and fails closed for stale or ambiguous matches. Tests cover reused scope IDs, mismatched organization claims, ambiguous organization-only matches and duplicate legacy scopes.
- **Clinic RBAC:** `billing.write` is an action capability and no longer expands to the clinic Finance, Cashier or SaaS subscription navigation. `billing.manage` remains the elevated page grant. The canonical `RECEPTIONIST` role has an explicit page allowlist for front-desk workflows and the price list; medical charting, clinic administration, Finance, Cashier, inventory and subscription management remain excluded.
- **Clinic browser/visual coverage:** role-design gate and Visual Agent now each declare 24 sample identities, including separate cashier, accountant and receptionist profiles. Receptionist browser journeys cover schedule, patients, visits and price list; cashier Visual Agent journeys cover the cash desk and public Shop. The sample still does not cover the full 8 clinic + 28 diagnostic/lab scoped-role inventory.
- **Other role gaps remain:** supplier manager/seller, academy owner, job seeker and most diagnostic / medical-lab / dental-lab specialists still need independent identities, scoped switching, direct-route and mutation checks, tenant/branch isolation and responsive evidence. Academy owner workflows beyond courses, students and team remain partial.
- **Vercel Preview:** combined status currently reports `failure` with `build-rate-limit`. This is a provider build-capacity limit, not proof of an application build failure and not a successful Preview. A deployment on the exact final PR SHA is still required.
- **Commercial policy remains unchanged:** partner branch subscriptions plus transaction commissions remain active for Diagnostic / 3D centers, Medical Analysis laboratories and Dental laboratories. Clinic CRM SaaS remains separate.
- **P0 / other OPEN release blockers:** RB-029 historical PHI inventory, key lifecycle/cutover, derivatives, retention/deletion and verified restore/rollback; RB-031 WebKit/CORS/WebSocket; RB-033 branch-protection evidence; RB-035 complete route × role × tenant × organization × clinic × branch × session authorization; D1/D2 staging and restore; Kazakhstan legal / EDS; official Kaspi provider evidence; physical Android acceptance; DICOM/PACS/LIS; Dental Lab D10 settlement; Marketplace/Supplier returns and payouts; Academy/Community; employer lifecycle; public discovery; and 32-tooth odontogram browser/clinical/mobile acceptance remain OPEN or PARTIAL.
- **Environment boundary:** no production/staging database, PHI, secrets/keys, payment provider, legal signature or production deployment was accessed or modified.
- **Release classification: NOT READY.** Navigation and scoped permission improvements do not certify all roles, partner workflows, production data lifecycle, legal/provider readiness or deployment readiness.

---

## Current release checkpoint — 2026-11-30 (RB-029 / RB-035 source remediation, PR #353)

- **Main baseline:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. **Candidate:** [PR #353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, target `main`; OPEN / not merged. PR #351 remains OPEN/DRAFT and is not a wholesale merge target.
- **Source HEAD before this documentation commit:** `87c3c5db2c741d8a543f34c9c3b48e8a735c9b74`. Exact-head CI and RB-034 were in progress/queued. Vercel READY Preview was not established. This documentation commit creates a new SHA; all gates and Preview must be rechecked on it.
- **RB-029 source improvements:** versioned AES-256-GCM field cipher with key IDs and a reader-deployment write gate; backward-compatible legacy reads; PHI re-encryption helpers; guarded dry-run/target-bound backfill with `--rotate-keys` for structured medical history and encrypted IIN; count-only preflight; optimistic compare-and-set; stable IIN blind index explicitly preserved.
- **RB-029 backup export:** explicit `backup.read` plus active IAM organization/branch authorization; branch-aware queries; per-type exclusion manifest; browser-side AES-256-GCM encrypted download with PBKDF2-derived key; local passphrase not sent to server; explicit user confirmation before data fetch. No restore/import rehearsal is implemented or claimed.
- **RB-029 AI thread deletion:** authenticated server route already exists, deletes only caller-owned active-workspace session transactionally and creates a new session; transcript children cascade. Route/lifecycle/store tests cover foreign-scope denial. Earlier inventory note saying the route was missing is superseded. AI Memory/derived PHI retention, deletion and downstream copies remain open.
- **RB-035 source improvement:** per-request active session check is centralized in `hasActiveSession`, binding the active session to both session ID and authenticated user and failing closed when missing/expired/revoked/unverifiable. Existing canonical IAM branch access and tests cover archived/revoked branch states, branch allow-lists and tenant mismatch. Complete route × role × tenant × branch × session matrix remains OPEN.
- **HMAC/key boundary:** do not change `ENCRYPTION_KEY` until a separately versioned/dual-read HMAC blind-index migration for `Patient.iinHash` is designed and tested. V2 field-key rotation uses the separate keyring and does not reindex the blind index.
- **No execution evidence:** no historical count/backfill, V2 key deployment, HMAC migration, staged snapshot, backup restore, rollback rehearsal or provider reconciliation was performed. All source safeguards remain unproven against staging data.
- **Other OPEN/PARTIAL release gates:** RB-031 WebKit/CORS/WebSocket; RB-033 branch protection; D1/D2 staging and restore; legal/EDS; official Kaspi provider; physical Android; DICOM/PACS/LIS; Dental Lab D10 settlement; Marketplace/Supplier returns and seller settlement; Academy/Community; employer lifecycle; public discovery; 32-tooth odontogram browser/clinical/mobile acceptance.
- **Commercial policy remains unchanged:** partner branch subscriptions plus transaction commissions remain active for Diagnostic / 3D centers, Medical Analysis laboratories and Dental laboratories. Clinic CRM SaaS remains separate.
- **Environment boundary:** no production/staging DB, PHI, secrets/keys, payment provider, legal signature or production deployment was accessed or modified.
- **Release classification: NOT READY.** Source remediation does not constitute deployed key management, historical PHI closure, restore evidence, complete route authorization acceptance or operational readiness.

---

## Current release checkpoint — 2026-11-29 (PR #353 platform-role context return)

- **Main baseline:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`. **Candidate:** [PR #353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, target `main`; OPEN / not merged. PR #351 remains OPEN/DRAFT and must not be merged wholesale.
- **Source HEAD before this documentation commit:** `3111683cdee829204954c98c740de9eff97e92df`. The final documentation commit will change the PR HEAD again. Exact-head CI, Quality Gate and RB-034 were not yet available for `3111683` at checkpoint time; do not reuse prior SHA results as current certification.
- **Previous verified source SHA only:** `e7fb325f8abada2f695b8c339809aa6c2d9de78b` passed CI [46277879563](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/46277879563), Quality Gate [46277879584](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/46277879584) and RB-034 [46277879561](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/46277879561). E2E: core 263 passed / 5 skipped; Browser UX 4 passed; Mobile Design 16 passed; Role & Context 148 passed / 28 skipped; Visual Agent 48 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and Visual Release Gate passed. This evidence belongs only to `e7fb325`.
- **Navigation remediation:** Jobs header actions are width-bounded and wrap; Super Admin statistics use responsive grid breakpoints and wrap long values; patient/student users return to personal cabinets. A later visual review found the same incorrect organization-connect prompt for global `superadmin` and `support` roles. Current source maps those roles to `/admin` and `/help?view=queue`, respectively, and gives their personal/platform home priority when no organization is active. Regression tests include multiple membership contexts.
- **Context-switch boundary:** authenticated server-side workspace switching remains the only way to activate an organization. The switch event resets the shared query cache and AI state; branch changes remain explicit. This is a navigation/data-cache correction, not permission expansion.
- **Vercel Preview:** current combined status was PENDING at the time of this checkpoint (deployment target: [Vercel deployment](https://vercel.com/drtamirlan911-5163s-projects/dent-vision1/4TMveoxJUijMQ1SDa8vTbdDstUGi)). PENDING is not READY; no older deployment can certify the latest SHA.
- **Release blockers remain OPEN:** RB-029 P0 historical PHI inventory/lifecycle, key rotation/old-key handling, legacy-worker drain, encrypted derivatives, retention/export/deletion, backup/restore and rollback; RB-031 WebKit/CORS/WebSocket; RB-033 branch-protection evidence; RB-035 full route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix; D1/D2 staging/restore; Kazakhstan legal / EDS; official Kaspi provider evidence; physical Android acceptance; DICOM/PACS/LIS; Dental Lab D10 settlement; Marketplace/Supplier returns and settlement; Academy/Community; employer lifecycle; public discovery; and browser/clinical/mobile acceptance of the 32-tooth odontogram.
- **Commercial policy remains unchanged:** partner branch subscriptions **plus** transaction commissions remain active for Diagnostic / 3D centers, Medical Analysis laboratories and Dental laboratories. Clinic CRM SaaS remains separate. The withdrawn commission-only amendment is not active policy.
- **Environment boundary:** no production/staging database, PHI, secrets/keys, payment provider, legal signature or production deployment was accessed or modified.
- **Release classification: NOT READY.** Passing source gates on an earlier SHA and navigation improvements do not establish regulatory, data-lifecycle, preview, provider, mobile or operational readiness. Rerun exact-head CI, Quality Gate, RB-034 and Preview after this documentation commit.

---

## Previous release checkpoint — 2026-11-29 (before platform-role context return)

- **Candidate:** [PR #353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, target `main`. PR remains OPEN / not merged. PR #351 remains a separate draft and must not be merged wholesale.
- **Code checkpoint before this documentation update:** `7e5cdce34a6b6e9f10c46c987effcd24dae49bd2`. Exact-head Quality Gate and RB-034 were in progress; CI was queued. Vercel Preview was pending at that time. These statuses are not a release pass; rerun/check all required gates on the final post-documentation head.
- **Global navigation included:** active-context-only selection, one-click return to role-specific cabinet, organization type and scoped role labels, search by organization/type/role for larger memberships, shortened role-first sidebar with ecosystem destinations in a secondary area, and mobile bottom navigation returning to the active workspace.
- **Protected route behavior:** supplier, employer, lecturer and diagnostic/lab deep links are scoped to the selected organization; diagnostic tab routes are matched to the active role's allowed sidebar destinations. Backend endpoints remain authoritative.
- **Release blockers remain OPEN:** RB-029 P0 historical PHI lifecycle and verified backup/restore; RB-031 WebKit/CORS/WebSocket; RB-033 branch-protection evidence; RB-035 full patient/clinical/billing route × role × tenant × branch × session matrix; D1/D2 staging and restore; Kazakhstan legal / EDS; official Kaspi provider evidence; physical Android acceptance; diagnostics/PACS/DICOM and LIS; Dental Lab D10 settlement; Marketplace/Supplier returns and settlement; Academy/Community; employer lifecycle; public discovery; and WebGL odontogram browser/clinical acceptance.
- **Commercial policy:** partner branch subscriptions plus transaction commissions remain active for Diagnostic / 3D centers, Medical Analysis laboratories and Dental laboratories. Clinic CRM SaaS remains separate. The withdrawn 2026-11-26 commission-only amendment is not active policy.
- **Environment boundary:** no production/staging database, PHI, secrets, payment provider, legal signature or production deployment was accessed or modified.
- **Release classification: NOT READY.** Navigation fixes and passing source checks do not establish production, legal, provider, mobile or operational readiness.

---

## Historical release checkpoint — 2026-11-26 (superseded by 2026-11-27 policy / source audit)

- **Current main:** `88ac207cefad1ba42e3b272b3e4a868662eb91bb`; PR #352 is merged.
- **Current candidate:** PR [#353](https://github.com/drtamirlan911-cell/DentVision1/pull/353), branch `integrate/jarvis-product-knowledge-20261125`, verified code SHA `96ef732508d3097ef0466018aa4831b129a4e895`. It is 100 commits ahead / 0 behind main, 126 changed files, OPEN / not merged. PR #351 remains OPEN/DRAFT; do not merge its older overlapping branch independently.
- **Exact source gate results on `96ef732508d3097ef0466018aa4831b129a4e895`:** CI [45626319064] SUCCESS; Quality Gate [45626319150] SUCCESS; RB-034 [45626319094] SUCCESS. E2E detail: Core 262 passed / 5 skipped; Browser UX 4 passed; Mobile Design 16 passed; Role/Context 147 passed / 28 skipped; Visual Agent 48 passed; Business Owner 11 passed; Organization Owner 8 passed; Playwright CLI smoke and Visual Release Gate passed. Frontend lint, backend lint and lint-test jobs succeeded. PR review threads: 0 unresolved.
- **Vercel Preview is still a blocker for this SHA:** no Vercel deployment was found for `96ef732508d3097ef0466018aa4831b129a4e895`; GitHub combined status links to the Vercel build-rate-limit gate. The last READY deployment found on the branch used older SHA `8133e87f0d5b69de4d1e8104157c7127122dcf31`; it is not current Preview evidence.
- **Do not clear release blockers based on source CI.** The PR #353 changes add branch ownership and safer, read-only AI workspace projections but do not complete partner workflows, production integration, historical data protection or regulatory acceptance.
- **RB-029 remains P0 / OPEN:** historical Patient/AI derivative PHI inventory and count/backfill; legacy worker drain and strict cutover; key versioning/rotation and old-key handling; retention/export/deletion; encryption of derived copies; verified backup/restore and rollback; exception reconciliation; approved staging dry-run/apply remain outstanding. No historical PHI operation was performed.
- **RB-031 remains OPEN:** WebKit OPTIONS/CORS/WebSocket behavior and production-equivalent evidence are not closed.
- **RB-033 remains OPEN / NOT VERIFIED:** required main-branch protection and required-check policy still need authoritative repository settings evidence.
- **RB-035 remains OPEN:** full patient/clinical/billing route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix, partner-branch coverage and an explicitly authorized archive-history read policy remain outstanding.
- **Other OPEN/PARTIAL release gates:** D1/D2 approved staging and verified backup/restore; legal templates and EDS/signature; official Kaspi merchant and callback/provider evidence; physical Android runtime; diagnostics/PACS/DICOM and complete medical-lab/LIS workflows; Dental Lab D10 logistics/settlement; Marketplace/Supplier returns and seller settlement; Academy/Community full workflows; employer lifecycle; public discovery; and true 32-tooth WebGL odontogram.
- **Environment boundary:** migrations were exercised only in the isolated GitHub Actions E2E database. No production/staging database, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified.
- **Release remains NOT READY.** The new documentation-only commit changes the PR head and must receive fresh exact-head CI, Quality Gate, RB-034 and Preview checks; the currently recorded green source checks refer to `96ef732508d3097ef0466018aa4831b129a4e895` before that documentation commit.

---

## Current checkpoint — 2026-11-19 (RB-035 expanded source review)

- **Current main remains** da1257fc650f536c76583bdff570906290b92bcd; PR #349 is merged with exact CI/Quality Gate/Vercel success. The next candidate is PR #350 / security/rb035-inactive-branch-access-main-20261119; it is not merged.
- RB-035 now covers more than stale JWT rejection: active-only patient/finance/diagnostic/inventory scopes; diagnostics referral list and direct reads; branch-filtered diagnostics dashboard aggregates; appointments, analytics, treatment cases, dental-lab and medical-lab filters; archived workspace/switch/default/assignment guards; owner/admin restore; legacy clinic context recovery.
- **Additional confirmed parity fixes in PR #350:** diagnostics dashboard totals/status/overdue/recent referrals now use the same active branch allow-list as the referral catalogue; medical-lab direct reads require the active clinic context and branch allow-list instead of membership-only cross-clinic fallback; clinic branch assignment/enable/disable/unassign now synchronizes legacy ClinicMember and canonical BranchMember in one transaction. IAM/auth accept a legacy assignment only for an active branch mapped to the exact clinic; a non-null mismatched organization_id is never bypassed.
- Branch-management E2E now assigns a real seeded doctor through POST /api/branches/:id/members/:userId, issues a branch-scoped token, verifies stale-token 403 BRANCH_ARCHIVED, refreshes to drop the claim, restores the branch and reuses the preserved assignment.
- **Verification pending for the latest PR #350 HEAD:** CI, E2E, Quality Gate and RB-034 must complete on the exact current SHA. Previous SHA runs do not certify later commits.
- RB-035 remains OPEN for the full patient-route × role × tenant × organization × clinic × branch × active/revoked/expired-session matrix, partner-branch coverage, and a separately authorized archive-history read policy.
- RB-029 historical PHI lifecycle, RB-031 WebKit/CORS/WebSocket, RB-033 branch-protection evidence, D1/D2 staging and restore, legal/EDS, Kaspi provider, physical Android, diagnostics/medical-lab workflows, D10 settlement, Marketplace/Supplier, Academy/Community, employer lifecycle, public discovery and true 32-tooth WebGL remain open/partial.
- **Release remains NOT READY.** No production/staging DB, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified.

---

## Current checkpoint — 2026-11-19 (post PR #349)

- **Current main:** `da1257fc650f536c76583bdff570906290b92bcd`. PR #349 was squash-merged as `da1257fc650f536c76583bdff570906290b92bcd`; raw AI Admin booking exception logging is removed and a regression test proves patient name/phone do not reach console logs.
- **PR #349 exact HEAD:** `3dd1d17bc1978a0f7d695adbadc59969950505cf`; CI [44376106619](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44376106619) SUCCESS (lint-test, backend-lint, frontend-lint, E2E); Quality Gate [44376106517](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44376106517) SUCCESS; Vercel Preview SUCCESS.
- **RB-029:** the raw booking-exception logger defect is closed in source. RB-029 overall remains P0/OPEN for historical PHI inventory/count/backfill, legacy worker drain, strict cutover, key lifecycle, retention/export/deletion, encrypted derived copies, verified backup/restore, rollback and approved staging reconciliation. No historical PHI write or live cutover was performed.
- **New RB-035 source finding:** `branches.active=false` previously hid a UI control but did not consistently revoke stale JWT claims or legacy/canonical branch assignments in auth and patient/finance/diagnostic/inventory scope readers. Candidate `security/rb035-inactive-branch-access-main-20261119` validates active state, drops inactive branch claims on refresh, denies operational use, filters inactive assignments, blocks opening/switch/default/staff assignment and adds owner/admin restoration without deleting history.
- RB-035 candidate includes executable tests for all four scoped readers, auth refresh/recovery policy, branch route contract and E2E direct API denial plus owner restore. **Candidate CI has not yet been verified.**
- RB-035 broader patient-route × role × organization × clinic × branch × active/revoked/expired-session matrix remains OPEN, including partner organization branches and explicitly authorized historical archive reads.
- RB-031 WebKit OPTIONS/CORS/WebSocket, RB-033 branch-protection proof, D1/D2 staging/restore, Kaspi provider evidence, physical Android runtime, diagnostics/medical lab, D10 settlement, Marketplace/Supplier, Academy/Community, employer lifecycle, public discovery and 32-tooth WebGL remain open/partial.
- **Release remains NOT READY.** No staging/production database, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified.

---

## Current release reconciliation — 2026-11-22 (candidate PR #352)

- **Current main:** `758ffe7f39112848df701a8b988f44af03845597`.
- **Partner-workspace candidate:** PR [#352](https://github.com/drtamirlan911-cell/DentVision1/pull/352), branch `fix/partner-workspace-context-ux-20261120`, current documented source/document head before this reconciliation: `dc682d5eabe0a4438fd8b380ee8e77a9a6278db9`. PR is **OPEN / UNMERGED**. The branch contains 651 commits ahead of the common base and 142 changed files; despite being up to date with current main (0 commits behind), this is a large accumulated candidate and must not be merged without full diff/history review and green exact-head checks.
- **Partner workspace corrections in the candidate:** distinct `diagnostics.read` vs `lab.read` authorization; active-membership access to private center/laboratory catalogues while keeping public discovery gated; exact static staff route before dynamic referral detail route; IAM-gated partner workspace tabs; role-scoped referral redaction for clinical, finance and attachments; finance-only dashboard omits recent patient referrals. Regression coverage was added for route matching, partner catalog access, family-specific read permissions, minimum data projection and finance-only dashboard behavior.
- **Exact-head verification:** CI / Quality Gate / RB-034 were still queued or in progress for the latest source/document head at the time of this entry. Earlier attempts on intermediate heads were cancelled after subsequent branch updates. No green exact-head result is claimed. Do not merge PR #352 until the final SHA has successful CI, Quality Gate and RB-034, the 142-file diff has been reviewed for unrelated changes, and required approvals are present.
- **Release classification:** diagnostic center, medical laboratory and dental laboratory remain **PARTIAL**. This candidate addresses workspace routing/permissions/data boundaries only; it does not close DICOM network/PACS viewer, full LIS accession and QC/analyzer integration, dental-lab remake/logistics/settlement, staging evidence, Android/operator acceptance, or other release blockers.
- **Environment boundary:** no production/staging database, PHI, secret/key, payment provider, migration, legal signature or production deployment was accessed or changed. Main was not modified or merged.

---

## Current release reconciliation — 2026-11-18

- **Current main:** `7289f369b1effa28db94e3e1e4541e4500bc5ee0`. PR #346 merged as `4bbd61a339d5f3c4d40d1d5990f633a7b9a87864`; PR #347 merged as `ad2b8651432073ba3c1426a59f3b31f704479557`; PR #348 merged as `7289f369b1effa28db94e3e1e4541e4500bc5ee0`. PR #322 is also merged as `462c6fcc1994c345b51feabff5f2357debdfffba` and contains isolated Codespaces developer infrastructure.
- **PR #348 exact-head verification:** head `3647184c2f082486614d676981eab55b99546f99`; CI [44128085041](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085041) SUCCESS across frontend-lint, backend-lint, lint-test and E2E; Quality Gate [44128084855](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084855) SUCCESS; RB-034 [44128084888](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128084888) SUCCESS; Android [44128085039](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44128085039) SUCCESS; Vercel Preview SUCCESS. The unit suite reported 2,702 tests across 303 files. E2E: Core 253 passed / 5 skipped; Browser UX 4; Mobile Design 16; Role/Context 139 passed / 28 skipped; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed.
- **Jobs/Employer implementation is now merged, not a candidate:** first-class EMPLOYER Organization context, scoped owner/recruiter/viewer roles and invitations, organization-bound vacancies, candidate discovery/application reads, constrained status transitions, audit events, employer workspace UI, legal activation gate and public listing scope. Verified E2E covers onboarding, recruiter invitation/authorization, application pipeline and cross-employer isolation. This remains a **partial cabinet**, not complete hiring operations: approved employer legal templates/EDS, vacancy edit/close, real interview scheduling, formal offer/contract records, candidate communication/matching and employer Android cabinet remain incomplete.
- The Jobs concurrent-application lock was corrected to Prisma `$executeRaw` because PostgreSQL advisory-lock functions return `void`; partner onboarding E2E now validates persisted IAM organization/branch state after redirect rather than relying on a response body after navigation.
- **RB-029 remains P0 / OPEN.** Source protections and guarded backfill utilities are merged, but the AI Admin external ID still dual-writes the legacy plaintext column in compatibility mode until all legacy webhook/queue workers are drained and strict mode is explicitly approved. Historical PHI inventory/backfill, key rotation/reindex and old-key handling, retention/export/deletion, verified backup/restore, rollback, exception reconciliation and approved staging dry-run/apply remain outstanding. Do not run historical-data writes as part of this source audit.
- **New RB-029 source finding on main:** `dentvision-backend/src/modules/ai-admin/llm/tools/book_appointment.tool.ts` logged the raw caught exception. A Prisma/provider error can carry patient/contact details. A source-only candidate on `security/rb029-ai-admin-booking-log-redaction-20261118` replaces that with a fixed PHI-free diagnostic message and adds a regression test proving the patient name/phone are not logged. Exact-head CI is pending; do not mark this correction verified until CI passes.
- Other open/partial release requirements remain: D1/D2 approved staging and retention proof; RB-031 WebKit/CORS/WebSocket production evidence; RB-033 main branch protection (rulesets query returned no rulesets; classic branch-protection API is inaccessible to the integration with HTTP 403, so required-check protection is **not verified**); RB-035 full patient/IAM/tenant/branch/session negative matrix; approved legal templates/signature; official Kaspi merchant/callback evidence; Android physical-device runtime; diagnostics/medical-lab workflow depth; D10 settlement/logistics; public discovery; and a true 32-tooth WebGL odontogram.
- **Release remains NOT READY.** Green source CI does not establish staging/production, provider, legal-signature, historical-PHI, backup/restore or physical-device readiness. No staging/production database, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified in this checkpoint.

---

## Current release reconciliation — 2026-11-17

- Current main: `462c6fcc1994c345b51feabff5f2357debdfffba`; PR #347 is merged as `ad2b8651432073ba3c1426a59f3b31f704479557`. Its AI Admin external-identifier source changes, guarded backfill and supporting migration are now in main; PR #322 adds isolated Codespaces development infrastructure only.
- **RB-029 remains P0 / OPEN.** Merging source does not mean strict-write cutover, legacy-worker drain, historical PHI inventory/backfill, key rotation, retention/export/deletion, verified backup/restore, rollback or approved staging reconciliation has happened. No historical data operation was run.
- PR #348 remains the existing candidate for employer/Jobs and organization-legal parity. Pre-sync HEAD `f05a38ccdefc292c90008f3411f2fe601e84709f` had Quality Gate [44126395133](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/44126395133) and Vercel Preview SUCCESS; full CI/E2E, Android and RB-034 on the exact post-sync HEAD remain unverified.
- Candidate corrections: advisory lock now uses Prisma `$executeRaw` for PostgreSQL `void`; onboarding E2E checks persisted Organization/Branch context after redirect. This does not close the remaining Jobs workflow or legal-template gaps.
- **Release remains NOT READY.** D1/D2 staging, RB-031, RB-033, RB-035, approved legal templates/EDS, official Kaspi evidence, Android runtime, diagnostic/medical-lab workflow depth, D10 settlement and the 32-tooth WebGL odontogram remain open/partial.
- No staging/production DB, PHI, secret/key, payment provider, legal signature or production deployment was accessed or modified.

---

## Candidate source update — 2026-11-13 (PR #346 AI history hydrator race)

### RB-029 — AI thread hydration lifecycle
- Candidate fix: the independent AIConversationSync /api/ai/history hydrator now shares the AI store's conversation generation with loadConversation(). A late history response from a previous thread is discarded after new-chat/delete/reset or workspace teardown; the conditional commit is generation-checked by the store.
- Regression coverage reproduces a pending old history request, creates a new server-backed thread, then resolves the old request and proves old messages are not restored.
- Local verification on the candidate: 2,613/2,613 unit tests across 295 files, targeted AIConversationSync 1/1, AI thread lifecycle 6/6, TypeScript, frontend/backend build, frontend lint (13 warnings / 0 errors), Release Gate 6/6 and diff check all passed.
- Exact-new-head GitHub CI/E2E, Quality Gate and Codex re-review are pending after publication. PR #346 remains open/unmerged.
- RB-029 remains OPEN/P0 for historical PHI inventory/backfill, AiAdminSession.externalUserId protection, key versioning/rotation and old-key handling, retention/deletion/export/backup, restore/rollback, PHI-free exception ledger and approved staging reconciliation. No staging/production data was accessed or changed.
- PR #347 defaults to compatibility dual-writes so legacy webhook workers can still resolve sessions. Strict hash-only writes and backfill now require explicit confirmation that every legacy worker has been drained; no cutover/backfill has been performed.

## Candidate source update — 2026-11-13 (PR #346 Codex P1/P2 findings)

### RB-029 — active workspace scope / Digital Twin
- Candidate source corrections implemented; exact-new-head CI pending. The authentication middleware now preserves a verified active organization when a legacy JWT also carries a clinicId. The Digital Twin no longer infers an arbitrary clinic membership when the active clinic scope is absent.
- Regression coverage includes verified partner organization vs. stale clinic claim, no-active-clinic Digital Twin behavior and explicit clinic scope. Local verification: 2,612/2,612 unit tests across 294 files; frontend typecheck, backend TypeScript build, frontend lint (13 warnings / 0 errors), targeted backend ESLint and diff check passed.
- PR #346 remains OPEN and unmerged pending a fresh exact-head GitHub CI/E2E run, Quality Gate and Codex re-review.
- RB-029 remains OPEN / P0. Historical PHI inventory/backfill, AiAdminSession.externalUserId protection, key versioning/rotation and old-key handling, retention/deletion/export/backup, restore/rollback, PHI-free exception ledger and approved staging reconciliation remain outstanding. No staging/production data was accessed or changed.

## Exact-head checkpoint — 2026-11-10 (RB-030 merged)

### RB-030 — offline appointment edit / reconnect / sync
- **Status: RESOLVED in code and exact-head verification.** PR [#345](https://github.com/drtamirlan911-cell/DentVision1/pull/345) was merged to `main` as `4c779b371c1c6a049630913a214ee27f3f8bd41b`. The duplicate PR #344 was closed as superseded; its remote branch and history were retained.
- Verified PR head: `3577a57d46d58c0fbfbbd26a6bf8696c85cb0a8b`. CI [42511766232](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42511766232), Quality Gate [42511766117](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42511766117), and Vercel Preview all succeeded.
- Exact-head unit suite: **2,561 tests across 288 files passed**. E2E: Core 251; Browser UX 4; Mobile Design 16; Role Design 140; Visual Agent 48; Business Owner 11; Organization Owner 8; Playwright CLI smoke and Visual Release Gate passed.
- The sanitizer now exempts opaque reference/context fields from generic phone-number text detection. This prevents timestamp-shaped appointment IDs from being stripped while generic text containing phone/IIN patterns and all configured clinical/PHI fields remain redacted. Regression coverage exercises timestamp-like IDs and phone-text redaction.
- Offline replay remains bound to clinic, organization, workspace, branch, user and role; missing or changed context fails closed. Queue ordering/retry, create→delete sequencing, concurrent edits, scoped day cache and reconnect persistence are covered.
- **Offline boundary remains explicit:** changes to notes, diagnosis, tooth number, free-text reason, and service changes on an existing appointment require a network connection. Do not tell the clinician these fields were saved offline. Local browser storage is not a PHI store.
- No Prisma schema/migration, staging/production DB operation, historical PHI backfill, external provider operation, secret change or production deployment was performed.

### Remaining release blockers
- RB-029 remains OPEN / P0 for full historical PHI inventory/backfill, key lifecycle, backup/restore and approved staging evidence.
- RB-029 candidate PR [#346](https://github.com/drtamirlan911-cell/DentVision1/pull/346) adds exact-clinic AI few-shot isolation, blocks unscoped free-form learning/global fact replay, and disables clinic-derived digital-twin fallback without an active clinic. Keep this pending exact-head CI/Quality Gate and merge; it does not close the remaining historical-data/key/retention/backup/staging requirements.
- RB-029 AI thread lifecycle candidate in PR [#346](https://github.com/drtamirlan911-cell/DentVision1/pull/346) now adds an owner + active-workspace-scoped `DELETE /api/ai/threads/:threadId`, atomic deletion plus replacement-session creation, a confirmed web delete action, and a server-backed New Chat action. Session snapshot sync no longer uses `upsert` (preventing a deleted session from being recreated), and stale/foreign requested session IDs create a fresh session rather than falling back to another transcript. This is candidate source only until exact-head CI/Quality Gate pass and merge; it does not close historical PHI/backfill, key lifecycle, backup/restore, retention/export or staging requirements.
## RB-029 active-workspace scope follow-up — 2026-11-13 (PR #346)

A read-only source review found that partner tokens can retain a legacy `clinicId` for compatibility. Although the context builder recognized non-clinic organizations, some AI routes and the branch resolver still read the raw claim. This could feed an old clinic into few-shot/learning retrieval, deterministic AI context, digital-twin/proactive endpoints, insights, or branch context while a partner workspace is active.

The candidate centralizes the effective clinic scope in `activeAiClinicId()`: guest and partner workspaces resolve to `null`; only a verified clinic context uses its clinic ID. The helper is used for AI tool access, memory/few-shot learning, orchestrator and deterministic context, greeting/briefing, digital twin, proactive context, insights, and audit metadata. Authenticated non-clinic users no longer fall back to `DEMO_CLINIC_ID`. Branch context must match the active organization or active clinic; stale `branchIds` / `assignedBranchId` claims alone cannot reattach a clinic branch.

Regression tests cover partner tokens retaining a legacy clinic ID and clinic branch claims. These are candidate source changes pending exact-head unit, lint, Quality Gate and full E2E. No database, staging, production, PHI backfill, key or deployment operation was performed.
- D1/D2 approved staging migration and retention proof remain OPEN.
- RB-031 WebKit OPTIONS/CORS/WebSocket evidence; RB-033 branch-protection verification; RB-035 full authorization matrix; official Kaspi merchant contract/callback; Android runtime; D10 independent dental-lab lifecycle remain OPEN/PARTIAL.
- Master Spec 5.0 compliance remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE. Release remains NOT READY.
- This checkpoint supersedes older RB-030 OPEN statements below; those entries are retained as historical audit evidence.

## Exact-head checkpoint — 2026-11-08 (current main)

### RB-037 — clinical diagnostic sign-off
- **Status: RESOLVED in code and exact-head CI.** PR #341 merged at `21641389dafcd478aef6ff79be55177ec4b51016`.
- Exact-head CI [42374982404](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42374982404) and Quality Gate [42374982372](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42374982372) succeeded. CI jobs passed: backend/frontend lint, unit/lint-test, core E2E, browser UX, mobile design (16), role/context (139 passed / 28 skipped), visual agent (48), business owner (11), organization owner (8), Playwright CLI and visual release validation.
- Clinic-side AI-result confirmation and patient-chart signing require an organization-scoped `DOCTOR` PersonRole, referral assignment and persisted clinic/branch access. Authorization checks the complete scoped role set, preserving the Master Spec 5.0 `OWNER + DOCTOR` case; the ordinary OWNER, ADMIN, DIRECTOR, MANAGER, ASSISTANT and SUPERADMIN without clinic clinical membership remain denied. Missing clinic/branch context and archived organizations fail closed.
- Partner diagnostic-center and laboratory signing remain separately scoped and do not create a clinic Visit. Rejected callers are verified not to sign, complete referrals or create Visit rows.

### RB-029 — PHI encryption and historical-data protection
- **Status: OPEN / P0.** EventStore new-write controls are merged and exact-head verified in PR #330 at `0de83c7331bc062444cd4d6701948cb97f6f44f5`; CI [42344016473](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42344016473), Quality Gate [42344016403](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42344016403) and RB-034 [42344016344](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42344016344) passed.
- **AI Admin new-write controls: MERGED and exact-head verified** in PR #343 at `6d2d0b4c875f5b915ec7eb92ea6e3a7c12e07455`. CI [42465473760](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42465473760) and Quality Gate [42465473744](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42465473744) passed. The exact head passed 2,536 unit tests across 288 files, TypeScript/build, backend/frontend lint, core E2E, Browser UX, Mobile Design, Role/Context, Visual Agent, Business Owner, Organization Owner, Playwright CLI and visual evidence validation.
- The merged AI Admin controls encrypt new WhatsApp/Instagram queue payloads and queue errors; `AiAdminMessage.content` and tool-result JSON; `AiAdminEscalation.reason` and `lastUserMessage`. Readers decrypt those values while keeping legacy plaintext/object rows readable. General AI Admin audit no longer duplicates conversation text, owner alerts are generic, and worker/orchestrator/provider plus `/api/ai/query` error paths no longer persist/log raw exception text.
- No Prisma schema/migration change or historical backfill was included. `AiAdminSession.externalUserId` remains a searchable external contact identifier; protecting it requires a separate blind-index/ciphertext design and schema change. This item remains open.
- Historical plaintext `AIEvent.payload/result/error`, `AIMessage`, `AISession`, `Patient.medicalHistory`, `PatientConversation`, `AiApproval`, AI Admin queue/message/escalation/audit rows have not been counted or backfilled. Broader Memory/learning, few-shot, realtime, notification/export/audit/error-log, Android/browser-cache, retention/deletion, key versioning/rotation, old-key handling, backup/restore, exception ledger and approved staging reconciliation/rollback remain outstanding. No production/staging query or backfill was performed.

### Other release blockers
- D1/D2 migration and post-expiry/archive retention evidence still require approved staging.
- RB-031 WebKit OPTIONS/CORS/WebSocket evidence; RB-033 branch protection verification; official Kaspi merchant contract/callback; Android runtime remain OPEN.
- RB-036 resolved only for premature delivered-triggered dental-lab economics; D10 remains OPEN/PARTIAL for full independent lab operations and financial lifecycle.
- Master Spec 5.0 compliance remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE in the current register. Release remains NOT READY.
- No live database/backfill, production deployment, secret change or payment-provider operation was performed in this checkpoint.

## RB-035 exact-head test follow-up — 2026-11-06

- Candidate source fix is implemented in PR #330 but not yet accepted as verified. Exact baseline `1da8313edb413a44a4cfae79799108e0a76cec2c` had 2,494 unit tests pass and one new recipient test fail because its Prisma mock did not apply the explicit `userId in ['doctor-b']` predicate. The production resolver passes that predicate to Prisma; the fixture returned both doctor rows.
- Corrected the test fixture to return only the filtered doctor-b row. This is test-only and does not relax any security assertion or change runtime code. Exact-head CI and E2E for the child commit are mandatory before accepting the fix.
- RB-035 remains OPEN for exact-head verification and the broader patient-route/role/tenant/branch/expired-session/revoked-session/financial-field matrix.

## Current exact-head checkpoint — 2026-11-06

### RB-035 — clinical AI notification recipient authorization
- **Status: OPEN until candidate exact-head CI and the full negative matrix pass.** Source review confirmed doctor-agent notifications included ASSISTANT, empty explicit `notifyUserIds: []` triggered broad role lookup, and patient-linked result data/links went to that audience.
- Candidate correction in existing PR #330: clinical doctor recipients are limited to active clinic-scoped `PatientAssignment(role='treating_doctor')`, current organization-scoped DOCTOR PersonRole and canonical branch helper approval. ASSISTANT removed; empty explicit lists deny all; explicit recipient IDs intersect the active assignment; missing/branchless/conflicting patient contexts deny delivery.
- Regression coverage: assigned same-branch doctor; unassigned doctor; wrong branch; empty explicit recipient; explicit recipient not assigned; missing/cross-clinic patient; conflicting patient IDs; no patient context. Candidate CI is pending.
- Baseline HEAD `90635b7beef04102bed3a13d28868ae206d16cfb` CI [42162267260](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42162267260), Quality Gate [42162267180](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42162267180) and RB-034 [42162267129](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/42162267129) passed. This baseline does not verify the recipient correction.
- The broader patient-route/role/tenant/branch/expired-session/revoked-session and financial-field matrix remains OPEN.

### Other blockers
- RB-029 remains OPEN/P0 for legacy PHI inventory/backfill, memory/learning, notification/export/audit/error-log review, retention, key rotation and backup/restore.
- D1/D2 four migrations and post-expiry/archive proof require approved staging. RB-030 offline sync; RB-031 WebKit/CORS/WebSocket; RB-033 branch protection; official Kaspi contract/callback; Android runtime remain OPEN.
- RB-036 premature delivered-triggered dental-lab economics is resolved in code/E2E; D10 remains OPEN/PARTIAL for QC, remake, dispatch, services/pricing, invoice/payment/settlement/payout/refund/chargeback and partner lifecycle. Delivery must not recognize commission or mutate wallets.
- Master Spec 5.0 compliance remains recorded as 18 PARTIAL / 4 OPEN / 2 GUIDANCE. Release NOT READY.
- No staging/production DB operation, migration, PHI backfill, payment-provider call, secret/environment change, production deployment or main merge.

# DentVision — Release Blockers & Deferred Work Register

## Current source/security checkpoint — 2026-11-05 (latest update)

### RB-035 — personal AI activity/approval tenant boundary
- **Narrow source defect: FIXED; parent exact-head CI VERIFIED.** Commit `8ada4be8efb6ed09dba630ca344ef5f7049b5d09` scopes personal Agent Activity and AI Approval rows to the verified active clinic/organization and denies PHI when clinic membership cannot be verified. SUPERADMIN platform visibility and existing `bi.read` widening remain unchanged. Parent HEAD `3a7e299d3eb126010f01ae75980a7b529b51bae6` passed CI [41969627116](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41969627116), including the new regression tests.
- **Overall status: OPEN.** The complete patient-route/role/tenant/branch/expired-session/revoked-session and patient financial-field negative matrix is still required. Do not close RB-035 based only on this visibility fix.

### RB-029 — derivative PHI persistence
- **Status: OPEN / P0.** New patient-clinic conversation body/reason, AI transcript text/session mirrors, AI Approval params/decision notes and AI Event payload JSONB are encrypted at application level; diagnostic/patient event payloads and notifications are minimized; AI Employee task rows no longer duplicate raw event payloads.
- **New source correction prepared in code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe`:** new `AIEvent.result` JSON and `AIEvent.error` strings are encrypted before persistence. `getEvents()` / `getEventById()` decode them; legacy plaintext result/error values remain readable. Regression tests cover encrypted persistence, reader round-trip, legacy compatibility and fail-closed decryption. Exact-head CI for this new commit is PENDING; parent-head success does not verify it.
- Historical plaintext event/result/error rows have not been counted or backfilled. Still open: full memory/learning, realtime/notification/export and audit/error-log inventory; retention/deletion; key versioning/rotation; verified backup/restore; PHI-free exception ledger; approved staging dry run/backfill/reconciliation/rollback. No historical PHI write was performed.

### Other release blockers
- D1/D2: all four pending migrations and post-expiry read/negative-write/archive-retention proof require approved staging.
- RB-030: real offline appointment edit → reconnect → sync persistence E2E.
- RB-031: WebKit OPTIONS/request lifecycle plus production CORS/WebSocket verification.
- RB-033: branch protection is not verified; rulesets list was empty and classic protection read returned 403, so repository-admin confirmation is required.
- RB-036: resolved only for premature delivered-triggered DENTAL_LAB economics; D10 remains OPEN/PARTIAL pending independent lab invoice/payment/settlement/payout/refund/chargeback and full partner lifecycle.
- Master Spec 5.0 remains 18 PARTIAL / 4 OPEN / 2 GUIDANCE. Release status NOT READY.

> Canonical working register for issues discovered during autonomous audit/release work. Items remain open until verified by tests/evidence.



## Candidate follow-up — 2026-11-01 (D10 dental-lab handoff)

- PR #330 candidate commits `8dacdb0` and `e777520` harden the clinic ↔ dental-lab handoff: only verified/public dental-lab partners can be selected; same-lab assignment is idempotent; reassignment and clinic-side edit/delete/status mutation after handoff are rejected; status/QC/technician events are written transactionally; QC ready/remake events notify the clinic; CRM removes clinic lifecycle controls after transfer.
- Regression E2E assertions were added for eligibility filtering, medical-lab exclusion, assignment idempotency, cross-lab reassignment, direct-assignment denial, clinic edit/delete denial and QC-ready notification. They are not yet counted as passed at this checkpoint.
- Exact-head evidence on `e777520`: Quality Gate and RB-034 passed; frontend/backend lint, TypeScript, build and Command Center audit passed; Vercel preview passed. CI unit tests were skipped because `docs/SYSTEM_MAP.md` still said 693 handlers while the generator reported 694. E2E remained in progress. The System Map snapshot is corrected in this documentation update; exact-head rerun is mandatory.
- D10 remains OPEN; remaining work includes full independent lab services/pricing, invoicing/settlement/payout, delivery/dispatch, complete owner/manager/technician authorization matrix, AI exception coverage and the rest of Master Spec 5.0. Release remains NOT READY. No live DB operation, migration, deployment or merge to main.
## Audit follow-up — 2026-10-29## Audit follow-up — 2026-10-29 (DentVision1 main audit D1–D10)

This entry supersedes stale source-level claims below where explicitly noted, but does not close items that require live database, deployment, provider, branch-rule or end-to-end evidence.

### Implemented on candidate branch `fix/d1-d10-trial-archive-signing-api-20261029`

- **D1 — Trial and expiry:** both supported clinic-creation paths now create an Enterprise `trialing` subscription with `periodEnd = now + TRIAL_DAYS`; a backfill migration assigns legacy `DEMO` clinics without subscriptions a 30-day period from `clinics.createdAt`. Expiry marks the subscription `expired` without setting `Clinic.active = false`; designated read routes remain available and clinic write-gate middleware rejects writes. Public booking and public document signing also check expiry. Do not mark the release condition closed until migrations are applied on staging and post-expiry positive-read/negative-write tests pass.
- **D2 — Organization archive:** archive is a soft update to `Organization.archivedAt` plus archived lifecycle metadata. It does not delete or deactivate the linked `Clinic`, branches, members, documents, patients or audit history. Active-context resolution and the workspace switcher reject archived contexts; an already issued token cannot continue using the archived context but may switch to another active context.
- **D2 retention E2E (2026-11-01, exact-head pending):** `ORG-009` creates an isolated clinic and patient, archives only the canonical Organization context, verifies the archived workspace disappears and the old owner token is blocked, then reads the retained Clinic/patient count through SUPERADMIN and restores the context. Cleanup restores the organization even if a later assertion fails. It avoids archiving the shared E2E Clinic A. Staging migration/retention proof remains outstanding.
- **D3 — Document signing:** staff API helpers now target `/api/files/documents/:id/...`; public sign links now use `/sign/:token`, matching the frontend route and token lookup.
- **D4 — Frontend routes:** the legacy `/register` URL redirects to the existing registration flow at `/login?register=1`; the listed canonical `/medical/*` and `/admin/*` paths now redirect to existing permission-guarded CRM, settings, billing, audit, security or backup screens. These aliases restore URL reachability without duplicating implementations, but the final screen-by-screen workflow matrix is still needed to prove functional equivalence.
- **D6 — Supplier delivery zones:** the four standalone helpers now use `apiRequest` and pass HTTP verbs in request options rather than as the supplier bearer token.
- **D7 — Auth route ownership:** the current router mounting shows `/api/auth/invitations` and `/api/iam/invitations` serve different invitation models and scope contracts; this is not evidence of duplicate handlers that can safely be deleted.
- **D8 — Schema/migration:** the candidate adds nullable `Organization.archivedAt`, an index, and timestamped SQL migrations. Neither migration has been applied to a live PostgreSQL database in this audit.
- **D9 — Verification:** prior main-branch CI evidence is not evidence for this candidate. New branch CI and a non-cancelled E2E run are required before merge.

### Still open pending evidence/ownership

- **D5 / RB-029, RB-013, RB-018, RB-033 / payments:** production PHI backfill must be run and audited; production CORS/WS configuration and external WebSocket server authentication must be checked; GitHub branch protection requires repository-admin verification; official Kaspi integration requires the merchant-issued API contract and live callback verification. Static source review alone cannot close these.
- **D10 — Master Spec and deployment:** a complete route/workflow matrix for all cabinets and all sections of the Master Spec, plus production environment and end-to-end verification, remains outstanding. This branch fixes specific confirmed defects rather than claiming every workflow is release-verified.

## Candidate verification follow-up — 2026-10-30

- Candidate: PR [#330](https://github.com/drtamirlan911-cell/DentVision1/pull/330), branch `fix/d1-d10-trial-archive-signing-api-20261029`. No merge or production operation was performed.
- **D1 idempotency defect found during post-implementation review:** `POST /api/auth/demo-clinic` looked only for an active OWNER clinic with `plan = DEMO`, but the shared clinic-creation service now creates `ENTERPRISE` + `trialing`, and the legacy migration upgrades eligible DEMO rows to ENTERPRISE. Repeated calls could therefore create another clinic/trial. The lookup now accepts both DEMO and ENTERPRISE, preserving legacy compatibility and the 30-day trial identity. Code commit: `c83cbd010f59399d4d1647366f3a6752e8e892a6`.
- **IAM regression contracts:** the failing mocks were stale relative to archive-aware `organization.findFirst` lookups and the canonical-Person fail-closed rule. Tests now mock both lookups, reject archived Organization/Clinic access even when a legacy ClinicMember row exists, and assert a roleless canonical Person cannot fall through to an unrelated legacy membership. Commit: `e6c3147604f21acf0bf8766048f802540c54c015`.
- **Trial contract test:** replaced the obsolete expectation that self-service clinic creation remains DEMO with assertions for Enterprise/trialing/30-day semantics and DEMO/ENTERPRISE idempotency. Commit: `411ae782f2bdb9964c4c8e5b40378c267ae8aaa1`.
- **Prior exact candidate CI:** [run 40870315832](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/40870315832), PR merge ref `51a4e1f8dcc53b6284932127f482ccbb48d46c80`, head `469b32d3403614a67151b649de9bf73f03ef9d15). Frontend/backend lint passed; Quality Gate and RB-034 context diagnostic passed. Unit tests: 2,301 passed, 4 failed across two files (the test contracts addressed above). E2E overall job was cancelled; core had 240 passed / 5 skipped / 1 failed (BRANCH-003 picker option outside viewport), Browser UX had 3 passed / 1 failed (403 resources on `/crm/patients` and `/crm/treatment-plans`), and mobile design passed 16/16. The compact diagnostics, core checkpoint and Browser UX checkpoint were inspected; full successful-path DOM/trace artifacts were not ingested.
- **Related PR #328 is not yet a validated fix:** its own CI run [40843992280](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/40843992280) failed backend lint at `planGate.ts(102,51)` (`_res` is undefined) and one stale `crm.routes.security.test.ts` assertion; E2E was cancelled. Do not treat its picker/403 work as green or copy it blindly.
- **PR #329 / RB-029:** Quality Gate and lint/unit jobs passed on its head, but E2E was cancelled. The RB-029 inventory document still reflects the earlier source-only state; the open #329 candidate adds the structured-envelope portal writer fix. Full downstream consumer/concurrent-writer audit, backup/rollback review, staging dry run and approved backfill remain open.
- **D5 / Kaspi:** `docs/KASPI_CLINIC_SETUP.md` explicitly labels the sample HMAC callback as DentVision's adapter contract for a compatible third-party gateway, not the official Kaspi Pay/acquiring contract. Direct integration remains unverified until the merchant-issued technical specification and live callback are checked. Clinic-cash manual confirmation must never confirm platform SaaS/Academy/Shop payments.
- **D9/D10 remain OPEN.** The new exact-head CI after these commits is pending. Both migrations remain unapplied to staging; no live DB/backfill, production CORS/WebSocket inspection, official Kaspi verification, branch-protection proof, full Master Spec workflow matrix or deployment has been performed.

### Exact-head candidate follow-up — 2026-10-30

- Exact-head CI [41004898403](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41004898403) on pre-correction PR #330 HEAD `6b02e31eba480084ba57d481b130fcafafe037f5`: lint/build/type/system-map, Quality Gate [41004898300](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41004898300) and RB-034 diagnostic [41004898478](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41004898478) passed; unit suite failed 10/2,326 (2,316 passed). Three failures were stale source-contract assertions; seven were referral-access test fixtures omitting Express `req.method`. Candidate corrections preserve the runtime expiry and tenant-access gates; exact-head rerun is required.
- IAM source review found generic `admin` / `org_admin` in the organization archive allow-list despite the canonical IAM matrix describing ADMIN as a daily operational role, not owner governance. The candidate restricts archive to scoped owner-level roles and adds a regression contract. Do not close until exact-head tests pass.
- E2E run 41004898403 is **not passed**: core 240 passed / 5 skipped / one BRANCH-003 viewport timeout; browser UX 3 passed / one failure with 403 resources on `/crm/patients` and `/crm/treatment-plans`; mobile design gate succeeded with 15 passed / one flaky WebKit navigation; role/context was cancelled and downstream gates skipped. The failing API request URLs behind the 403s were not captured in the compact artifact. Preserve the security assertion and investigate the actual endpoints. BRANCH-003 belongs to the separately maintained PR #328; do not copy that branch without its own verification.
- Compact evidence inspected: artifact 12956934527 (2,249 B), 12954883562 (7,605 B), 12956065610 (10,396 B). Bulk traces/HTML/screenshot packages were not ingested.
- Parallel PRs were preserved: #328 open at `966512b54a2937472732e2c94d23fd819de2edb0` (CI failed, Quality Gate passed); #329 open at `c2e5951ba631da1762bd3380c3bbc35c51953770` (CI cancelled, Quality Gate passed); #322 open draft. No sibling branch edits.
- D9 remains OPEN; D10 remains OPEN. No staging/production migrations, PHI backfill, production CORS/WebSocket or official Kaspi verification was performed. Release remains NOT READY.


## Open

> RB-037 is resolved; its evidence is recorded in the exact-head checkpoint dated 2026-11-08 above. It is intentionally excluded from the active blocker list.

### RB-029 — Patient clinical history JSON is not encrypted at rest
- **Status:** OPEN — versioned application-layer encrypted JSON envelope and compatibility paths implemented on the current candidate; staging dry run and release verification remain outstanding
- **Priority:** P0
- **Area:** PHI / clinical data protection
- **Evidence:** the static inventory [`docs/security/RB-029_MEDICAL_HISTORY_ENCRYPTION_INVENTORY.md`](security/RB-029_MEDICAL_HISTORY_ENCRYPTION_INVENTORY.md) found 58 explicit `medicalHistory` references across 23 files and 85 textual Prisma Patient ORM-call lines across 33 backend paths. The candidate adds a versioned `__dentvisionEncryptedV1` JSON envelope, decode-before-read/merge, encrypt-before-write for canonical Patient CRUD and odontogram paths, and decoding in AI tool/event consumers. The Prisma JSON column is unchanged.
- **Compatibility / migration:** legacy plaintext JSON and the previous patient-portal scalar `ENC:` format remain readable during rollout. The guarded `db:backfill:medical-history` command defaults to dry-run, validates existing ciphertext and structured object roots, counts unsupported non-object roots and aborts before any write if present, then uses bounded JSONB compare-and-set updates; production writes require explicit matching target confirmations. It is not called at startup.
- **Risk:** until a backfill runs against an explicitly verified target, existing structured history rows may remain plaintext at rest. Phone, email, address and notes also remain searchable plaintext fields by current design and require a separate documented threat-model decision.
- **Required fix:** complete the audit of all readers, writers, filters, exports/reports, AI/event copies, portal/odontogram/cross-clinic consumers and concurrent legacy writers; review a backup and rollback plan; run a read-only staging dry run; verify count/round-trip/integrity reconciliation before any approved write.
- **Verification:** focused PHI/odontogram/backfill tests passed 63/63 on an earlier candidate, not this merged exact head. Fresh exact-head CI and consumer/security review remain required. No production database query, backfill, schema migration or deployment has been performed.
- **Patient-history API write-boundary follow-up (candidate branch `security/rb029-patient-portal-history-envelope-20261026`, code commit `2368ff723efd5ea02349fd39dfec47c6ff87360e`):** the Portal profile writer previously coerced structured JSON into a string, and the canonical Patient create/upsert + PATCH writers also needed to reject caller-supplied root `ENC:` ciphertext / `__dentvisionEncryptedV1` envelopes. The candidate uses `encryptMedicalHistory` for Portal writes and a shared input guard at all three HTTP write boundaries, with regression coverage. Follow-up also minimizes the complaint narrative in durable PatientCreated AI events and rejects malformed reserved envelopes when decryption keys are unavailable. Exact-head CI and the broader reader/writer/concurrency, backup/rollback, and staging dry-run review remain pending. RB-029 remains OPEN; no database read/write, backfill, or deployment was performed.

#### Follow-up — optimistic concurrency on Patient PATCH and atomic deposits (2026-10-31)
- Source review found that `PATCH /api/patients/:id` merged encrypted `medicalHistory` from a previously read row and then used an unconditional `patient.update`. A concurrent portal/CRUD/odontogram writer could commit first and then have its clinical changes overwritten by this stale PATCH snapshot.
- The PATCH path now uses `updatedAt` compare-and-set via `updateMany` inside a transaction. A stale writer receives HTTP 409 (`PATIENT_HISTORY_CONFLICT`) rather than silently overwriting the newer chart. Odontogram `Tooth` mirroring and an authorized branch reassignment share the same transaction.
- Branch reassignment is validated before any patient mutation. The branch SQL helper now accepts a transaction client so a failed chart/teeth write cannot leave a partially moved patient.
- The patient deposit route now uses a database-side integer increment rather than read-then-write arithmetic, preventing concurrent cash deposits from overwriting one another. Non-integer and unsafe amounts are rejected at the API boundary.
- Source/test changes are in implementation commit `b77552f8078382beabc376ad2af37ba2cb60abff` on the existing PR #330 branch. Exact-head CI is required; no local test run or staging/production operation is claimed. RB-029 and RB-035 remain OPEN pending broader test matrices and staging evidence.


#### Follow-up — medical-history backfill root-shape guard (2026-11-01)

- **Finding:** the backfill classified every non-null value that was not an `ENC:` scalar or new envelope as plaintext. That would include JSON arrays and scalar roots; serializing these as encrypted history would preserve bytes but not restore the documented structured Patient DTO contract.
- **Fix in PR #330:** the preflight now requires plaintext history and decrypted versioned envelopes to have an object root. Unsupported roots are counted without logging patient content/identifiers and the run aborts before dry-run success or write mode. The write pass repeats the root-shape guard defensively. The historical patient-portal scalar `ENC:` compatibility path remains separately readable and is not rewritten.
- **Tests:** added pure root-shape contract coverage for object vs array/string/number/boolean/null. Exact-head CI remains required; no DB query or backfill was run.
- **Remaining:** a per-record PHI-free exception ledger, approved staging dry run, backup/restore drill, reconciliation and key lifecycle evidence are still required. RB-029 remains OPEN.


#### Follow-up — structured medical-history root enforcement (2026-11-01)

- **Finding:** the Patient Portal profile writer encrypted arbitrary JSON roots, including strings and arrays. The canonical Patient create/PATCH writers also accepted non-object roots and normalized them inconsistently. Such rows would be classified by the guarded backfill as unsupported roots and violate the structured Patient DTO contract.
- **Fix in PR #330:** shared `isStructuredMedicalHistoryRoot()` now accepts JSON object roots only. Patient Portal `PUT /api/patient-portal/me/profile`, Patient `POST /api/patients` and Patient `PATCH /api/patients/:id` reject scalar and array history values before encrypting or merging. Null remains supported as no-history; root-level client ciphertext/envelopes remain rejected. Legacy scalar `ENC:` rows remain read-compatible and are not reintroduced as client writes.
- **Regression coverage:** shared PHI unit tests cover object/null acceptance and array/string/number/boolean rejection; Patient route and Patient Portal route contracts lock the write boundary. Exact-head CI remains required.
- **Remaining:** all consumers/concurrent legacy writers, exception ledger, approved staging dry run, backup/restore, key rotation and data reconciliation remain open. No database operation or PHI backfill was run; RB-029 remains OPEN.

### RB-030 — Offline appointment queue privacy redaction may drop required sync fields
- **Status:** OPEN — behavior requires end-to-end verification
- **Priority:** P1
- **Area:** Offline schedule / data integrity / privacy
- **Evidence:** `src/lib/syncQueue.ts` sanitizes queue payloads before persistence and removes patient names, phone, notes, diagnosis and other fields; `flushSyncQueue` later submits the sanitized payload to `api.upsertAppointment`. This protects localStorage from PHI but may silently turn an offline edit into a partial appointment update if the API requires any redacted field.
- **Required fix:** verify the exact upsert contract and define an explicit offline-safe payload containing only durable IDs and editable non-PHI fields, or move the sensitive queue to an appropriately encrypted storage mechanism with a key lifecycle. Never reintroduce plaintext PHI to localStorage to make sync pass.
- **Verification:** E2E must create/edit an appointment offline, reconnect, flush, and verify server-side state and patient association without storing patient names, contact data, clinical notes or raw errors in browser storage.


### RB-031 — WebKit role-gate API calls fail with access-control/network errors
- **Status:** OPEN — the latest completed exact-head run still reports WebKit access-control/page errors; the current IAM candidate does not change CORS policy, so closure is pending a fresh run and request/OPTIONS-header evidence
- **Priority:** P1
- **Area:** CI browser compatibility / API connectivity
- **Observed:** run `39355354936` passed Chromium-based core E2E, Browser UX and mobile design, but the WebKit responsive role gate collected repeated page errors for `/api/guest/session` and `/api/ai/proactive` when calling `http://localhost:3001`. They are counted as runtime errors and must not be suppressed as harmless noise.
- **Follow-up:** CI's browser-facing API base was switched to `http://127.0.0.1:3001` so WebKit is not dependent on how `localhost` resolves inside the runner. The page origin remains `http://localhost:3000`, which is explicitly allowed by the development CORS policy.
- **Latest exact-head evidence (2026-10-23):** run `39970030360` on `f681f4b8f0784a1f8553da5612c58634593b2ab9` still failed the role/context gate. WebKit reported page errors for `/api/guest/session` and `/api/ai/proactive` at `http://127.0.0.1:3001` due to access-control checks. The browser page origin remained `http://localhost:3000`; changing only the API host did not establish a consistent loopback-origin setup. CORS failures remain real failures; do not suppress the collector.
- **Follow-up in current candidate:** align the CI page origin to `http://127.0.0.1:3000`, keep the API at `http://127.0.0.1:3001`, update direct probes to use the same API base, and leave production CORS rules unchanged.
- **Remaining:** exact-head CI must show no WebKit page/request/server errors and explicit CORS policy tests must pass. If it fails, inspect the exact request/OPTIONS response headers and browser console before changing policy.

#### Follow-up — latest completed exact-head evidence (reviewed 2026-10-28)
- Run `40361059735` on `c06c1a02ad508d1ff07b94fd1c78ebab5e59307f` still failed the role/context gate. The runner uses UI origin `http://127.0.0.1:3000` and API base `http://127.0.0.1:3001`; the development CORS allowlist includes both loopback UI origins and the current workspace headers. This does not yet identify whether WebKit is rejecting a preflight/header, receiving an error without CORS headers, or hitting a network/route failure.
- Candidate `56ab3ecfe5d1f0d02cc8be00816151a69dd30dce` changes IAM page policy and anonymous test setup only; it does not claim to resolve RB-031. Inspect the next run's request/OPTIONS response headers and bounded console excerpt before changing CORS rules. Do not suppress the error collector or broaden production CORS.

#### Follow-up — WebKit request evidence (2026-10-30, run 41092300195)
- Inspected the failed role-mobile-safari traces. Many API requests returned HTTP 200 with `Access-Control-Allow-Origin: http://127.0.0.1:3000`, matching the page Origin. A smaller set of requests had no response status/headers (status -1), while the trace recorded `Load request cancelled` for guest-session and other in-flight requests.
- The failed request/page-error summary names `/api/ai/proactive` and related calls, but the trace does not yet establish a rejected preflight or a missing/incorrect CORS response header for those requests. Identical-origin API calls often succeed.
- **Status remains OPEN.** Do not broaden production CORS, suppress request/page errors, or classify these failures as harmless. Capture the exact failing request lifecycle/OPTIONS exchange on a fresh exact-head run and fix the actual cancellation/network cause.

### RB-032 — Successful-path E2E DOM dumps inflate role/visual artifacts
- **Status:** IN PROGRESS — artifact policy corrected in the follow-up; exact-HEAD verification pending
- **Priority:** P1
- **Area:** CI reliability / E2E evidence / developer-agent efficiency
- **Evidence:** the role matrix persisted full `body.outerHTML` and page text for every permitted route under `e2e/visual-evidence/.../roles`, while CI uploaded that directory on successful runs. Mobile/Visual Agent tests also wrote complete HTML snapshots into successful evidence. This duplicated route state, increased artifact size/count, and violated the failure-only diagnostic policy.
- **Required fix:** keep all browser/role/tenant/branch/viewport assertions and release-required screenshots; limit successful artifacts to screenshots, compact runtime/geometry/accessibility data, and bounded text at meaningful checkpoints. Full DOM snapshots and traces must be failure-only. Replace unconditional sleeps with state-based waits without suppressing errors or widening allowed routes.
- **Verification:** on the same exact HEAD, confirm all selected tests execute; role/context, Visual Agent, business-owner, organization-owner, mobile/responsive and visual-release gates pass; the manifest confirms no successful-path HTML dumps and a bounded artifact footprint. Leave open until this evidence exists.

- **Latest artifact evidence (run `39970030360`):** aggregate `playwright-artifacts` was 186,463,087 bytes and `playwright-traces` was 175,929,159 bytes, while compact diagnostics were 2,548 bytes. This run had 58 role-gate failures plus three Visual Agent failures, so failure-only traces are large but are the current evidence. Preserve them; do not delete traces or reduce coverage. After root-cause fixes, re-check the successful-path artifact manifest and whether retries generate redundant failure traces.

### RB-010 — Payment amount, subscription entitlement and metadata trust
- **Status:** IN PROGRESS — exact-HEAD CI verification pending
- **Priority:** P0
- **Area:** Payments / Billing / IAM
- **Implemented on branch:** subscription creation checks clinic billing authorization and derives plan/month amount from the canonical subscription service; Academy enrollment/event creation derives price and seller from the persisted course; client metadata cannot override server-owned payer/scope/merchant fields; payment-reference ownership checks remain in place.
- **Regression coverage:** `payments.routes.creation-security.test.ts` covers underpayment, invalid plans/months, unauthorized clinic billing, client metadata spoofing, and Academy underpayment.
- **Additional branch protections:** optional callback amounts are checked against the immutable payment amount; out-of-order non-paid callbacks update only a still-pending payment; gateway fallback attempts reuse one idempotency key. **Remaining:** exact-HEAD CI plus verification against each actual provider contract.

### RB-011 — Clinic gateway SSRF and payment-status trust
- **Status:** IN PROGRESS — regression verification pending
- **Priority:** P0
- **Area:** Payments / SSRF
- **Implemented on branch:** validate HTTPS gateway URL at save/use time; reject IP literals, localhost and unsafe hostnames; resolve all DNS records and reject any private, link-local, metadata, documentation or reserved address; pin one validated public address for the outbound TLS request; reject redirects; enforce an 8-second timeout and 64 KiB response cap; reject clinic callbacks outside API mode and prevent platform payment references from using the clinic callback.
- **Regression coverage:** `clinicPayments.test.ts` covers unsafe IP ranges including expanded IPv6 special-use forms, IPv6 literals, DNS answers, redirect rejection, DNS pinning, host allowlist and stable fallback idempotency; `payments.routes.creation-security.test.ts` covers clinic confirmation, static callback rejection, amount mismatch and callback race protection.
- **Remaining:** run exact-HEAD tests and verify payment amount/status semantics against each real gateway's documented callback contract.

### RB-012 — Patient field encryption fail-open and startup configuration
- **Status:** IN PROGRESS
- **Priority:** P0
- **Area:** PHI / Encryption
- **Implemented on branch:** production config now exits if ENCRYPTION_KEY is missing/short; encryptPatientFields and decryptPatientFields fail closed in production; derived AES key is cached per configured key without changing salt or ciphertext format; Render and Docker configuration require the key.
- **Verification:** round-trip, legacy ciphertext, cache and production fail-closed tests exist; exact-HEAD CI remains pending. Legacy rows already stored as plaintext are not automatically encrypted by this change and require a separately approved, audited backfill. No key rotation or format change was made.


### RB-013 — Credentialed CORS allowlist must match deployment
- **Status:** OPEN — current source has a restrictive allowlist; actual production environment values have not been independently verified
- **Priority:** P0
- **Area:** API / Browser Security
- **Current evidence:** `dentvision-backend/src/lib/cors.ts` derives allowed origins from configured `CORS_ORIGIN`, `FRONTEND_URL` and explicitly scoped Vercel preview origins. The implementation rejects wildcard/invalid production origins and checks preview-team ownership. The stale claim that current code has a wildcard fallback is not supported by the source inspected for this audit.
- **Risk:** a production environment could still configure an unintended origin; code review cannot prove actual Render/Vercel runtime values.
- **Required next action:** inspect live production environment variables and run credentialed preflight tests against the real production and preview hostnames.
- **Closure criteria:** production values match approved origins, disallowed lookalike origins are rejected, and exact deployed CORS tests pass.

### RB-014 — Access-token expiry and Kaspi production configuration
- **Status:** IN PROGRESS
- **Priority:** P1
- **Area:** Authentication / Payments
- **Implemented on branch:** access JWT default is 15m in backend config, backend .env.example, Docker Compose and Render; platform sandbox confirmation now requires explicit PAYMENTS_SANDBOX=true; Kaspi mock payment creation is disabled in production without merchant credentials; callback secret minimum is 32 characters in the verifier.
- **Verification:** not run. Frontend refresh, Android AuthInterceptor/TokenAuthenticator, callback regression tests, and full CI remain required.

### RB-015 — Upload permission must precede multipart parsing
- **Status:** IN PROGRESS — verification pending
- **Priority:** P1
- **Area:** File upload / Resource exhaustion
- **Finding:** the upload route previously buffered up to 60 MiB before checking `patient.write`, allowing authenticated but unauthorized users to consume upload memory.
- **Fix on branch:** moved `requirePermission('patient.write')` ahead of the concurrency limiter and Multer parsing.
- **Remaining:** verify route middleware behavior and upload negative paths in CI; preserve the 60 MiB clinical imaging limit and file-signature validation.

### RB-016 — Clinic gateway callbacks must respect configured payment mode
- **Status:** IN PROGRESS — regression verification pending
- **Priority:** P0
- **Area:** Payments / Clinic cashier
- **Finding:** a valid/stale clinic webhook secret could otherwise reach callback processing while the clinic was configured for static/manual confirmation.
- **Fix on branch:** clinic callback now rejects requests unless the persisted clinic payment mode is `api`; static mode remains authorized staff confirmation only.
- **Regression coverage:** a negative integration test asserts static-mode callbacks return 403 and never query/settle a payment.
- **Additional branch protections:** non-paid callbacks can update only pending records; optional callback amounts are compared with the stored amount; late failed/pending callbacks cannot downgrade a paid/terminal payment. **Remaining:** exact-HEAD CI and actual provider lifecycle/contract verification.

### RB-017 — Production security-header policy is not consistent across hosts
- **Status:** OPEN — deployment behavior not proven
- **Priority:** P1
- **Area:** Frontend delivery / Browser security
- **Finding:** `vercel.json` sets CSP as `Content-Security-Policy-Report-Only`, while `nginx.conf` enforces a different CSP; the Nginx policy permits generic `wss:` and broad HTTPS image/font sources. The deployed path and CSP violation evidence have not been reconciled.
- **Required:** identify the active production delivery path, collect CSP violation evidence, then converge on one tested policy. Do not switch to enforcement blindly without validating Google sign-in, Sentry, WebSocket, imaging and document workflows.

### RB-018 — WebSocket bearer token is placed in the URL query string
- **Status:** OPEN — protocol/hosting ownership needs verification
- **Priority:** P1
- **Area:** Authentication / Realtime
- **Finding:** `src/services/websocket/socket.ts` constructs `/ws?token=<access-token>`. URL credentials can leak into proxy/application logs. No matching WebSocket upgrade handler was found in the backend entry points inspected in this branch; the actual `VITE_WS_URL` service owner and authentication contract remain unverified.
- **Required:** verify whether realtime is an external service and how it authenticates. Replace long-lived bearer query credentials with a short-lived, audience-bound, single-use connection ticket or an authenticated first-frame protocol only after the server contract is confirmed. Do not invent a parallel endpoint or break realtime blindly.

### RB-019 — Platform Kaspi API contract and network bounds
- **Status:** OPEN — official payment-provider contract not independently verified
- **Priority:** P1
- **Area:** Payments / External API
- **Finding:** public Kaspi partner documentation describes applying, signing a contract and then accepting payments, but the public pages reviewed do not publish the endpoint, authentication headers, response schema or callback-signature contract used by this platform adapter. The documented Shop API is a separate catalog/order integration and must not be treated as the online-payment API.
- **Implemented on branch:** outbound request timeout (8 seconds), redirect rejection, bounded 64 KiB response reads, cancellation of provider error bodies, generic error messages, and payment-amount safe-integer bounds.
- **Remaining:** verify the actual contract supplied to DentVision by Kaspi/provider, constrain production API base URL to its approved host(s), and validate status/amount/idempotency/callback semantics against that contract. Do not treat the generic HMAC callback scheme or the current `/api/v1/payments` path as officially compatible without primary contract evidence.
- **Primary sources reviewed 2026-10-20:** [Kaspi payment partnership](https://kaspi.kz/webpay/partnership) describes the application/contract onboarding route; [Kaspi Shop API guide](https://guide.kaspi.kz/partner/ru/shop/api/general/q3193) describes product/order operations, not the technical acquiring contract.

### RB-020 — Clinic gateway fallback idempotency
- **Status:** IN PROGRESS — exact-HEAD test pending
- **Priority:** P1
- **Area:** Payments / Duplicate invoice prevention
- **Finding:** fallback attempts across compatible gateway endpoints could previously generate a new idempotency key per attempt.
- **Fix on branch:** all endpoint attempts for one logical payment creation reuse a single idempotency key.
- **Regression coverage:** `clinicPayments.test.ts` asserts the key is identical across fallback attempts; exact-HEAD CI remains pending.

### RB-021 — Cancelled CI runs continue launching E2E suites
- **Status:** IN PROGRESS — workflow verification pending
- **Priority:** P1
- **Area:** CI reliability / Release evidence
- **Finding:** E2E gates used `if: always()`, so a cancelled run could continue launching later Playwright suites after dependency installation was interrupted. The resulting missing-package failures were not valid application regression evidence and consumed runner time.
- **Fix on branch:** test/install/release-gate steps now use `if: ${{ !cancelled() }}`, which still allows later gates to run after test failures but skips them after cancellation. Artifact uploads and compact diagnostics remain `always()`.
- **Remaining:** validate on the next exact-HEAD workflow run that cancellation stops test execution and that a non-cancelled run reaches the actual E2E gates.

### RB-022 — Offline schedule queue persists raw error text
- **Status:** IN PROGRESS — exact-HEAD regression verification pending
- **Priority:** P1
- **Area:** PHI / browser storage / offline sync
- **Finding:** failed appointment sync stored the raw API/network exception in the persistent browser queue as `lastError`. Error strings can reflect request or validation data; the Schedule UI only uses the queue count and has no need to persist them.
- **Fix on branch:** queue sanitization drops `lastError` from both new and legacy queue entries when saved/read. Identifier-like phone/IIN text in scalar array values is also removed; opaque appointment, clinic, patient and doctor IDs in named fields remain available for sync.
- **Regression coverage:** `src/lib/syncQueue.test.ts` exercises legacy queue scrubbing and raw-error removal; `src/lib/localStoragePrivacy.test.ts` covers scalar array redaction and opaque ID preservation.
- **Remaining:** verify on the exact HEAD through unit/CI checks and the release gates. This heuristic guard is not a claim of complete PHI-at-rest protection.

### RB-001 — Medical/Dental Laboratory 403 Forbidden
- **Status:** OPEN
- **Priority:** P0
- **Area:** Diagnostics / Laboratory / RBAC
- **Observed:** medical-lab and dental-lab roles produce HTTP 403 on diagnostics-related requests in E2E.
- **Required:** trace exact method/URL, role, organization/laboratory context, authorization middleware, scope resolver and DB membership/tenant scope.
- **Finding (2026-09-21):** unified auth stores `organizationId` as the `Organization.id`, while laboratory/diagnostic scope checks and memberships require the underlying `Laboratory.id` (`Organization.originalId`). The authenticated context did not preserve that original entity ID, causing partner-lab scope checks to compare different identifiers and return 403.
- **Fix applied:** auth now carries `organizationOriginalId`; diagnostics, dental-lab platform, and medical-lab scope resolution use the original entity ID when resolving laboratory access.
- **Remaining:** CI verification is required; the same run also showed 500 responses for medical-lab roles, so those must be traced separately if they persist.
- **Verification:** positive/negative tests for medical-lab owner/technician and dental-lab owner/technician plus cross-lab isolation and CI evidence.

### RB-002 — Visual release gate: unnamed interactive controls
- **Status:** IN PROGRESS
- **Priority:** P0
- **Area:** Accessibility / Visual Release Gate
- **Observed:** prior E2E runs reported unnamed interactive controls, including diagnostics/lab roles.
- **Verification:** rerun after fixes; inspect DOM + screenshot + computed state; check hidden/mobile controls.

### RB-003 — Visual release gate: undersized touch targets
- **Status:** IN PROGRESS — exact-HEAD visual recheck pending
- **Priority:** P0
- **Area:** Responsive / Accessibility
- **Observed:** Patient Portal / Shop and consent-related controls were below the required touch target. E2E run `39341057868` additionally reported 32×32px document action controls, the Schedule date picker at 35.99998px, and School catalog actions measured just below 36px. The 36px assertion is intentional and remains unchanged.
- **Fix on branch:** Schedule date picker now has an explicit 40px height; School catalog action buttons enforce 40px minimum height; document icon actions enforce 40×40px targets and may wrap without horizontal overflow. Reminders tabs use a responsive two/four-column grid with wrapping labels.
- **Latest exact-head evidence (run `39970030360`):** Visual Agent reported a patient-portal booking anchor at 149×24 with no design-system classes, and the diagnostics `Все` action at approximately 36px. Source inspection found the shared `Button asChild` passed a React Fragment to Radix `Slot`, so variant/size/className were not forwarded to the anchor; `DiagnosticsDashboard.tsx` used the extra-small variant for `Все`.
- **Follow-up in current candidate:** forward loading/icon/text into the actual slotted child element, add a regression test for link class/variant propagation, and set the diagnostics action to `min-h-11`.
- **Verification:** exact-head Visual Agent and role matrix must prove no undersized controls across critical mobile/tablet widths and role contexts, including keyboard/touch interactions and screenshots. Keep the 36px assertion unchanged.

#### Follow-up — Academy course breadcrumb target (2026-10-30)
- Exact-head role gate run 41092300195 inspected the authenticated `/school/course/e2e` view and measured the visible `Academy OS` breadcrumb button at 92×16px across 11 role-1280 failures.
- The source button is the breadcrumb navigation back to `/school`. The follow-up sets a 36px minimum height and maintains the breadcrumb row alignment with internal horizontal padding and a matching negative left margin.
- The role gate's 36px minimum remains unchanged. Re-run the exact-head role and Visual Agent gates and inspect screenshots/DOM geometry before marking RB-003 fixed.

### RB-004 — Full visual/design release evidence
- **Status:** OPEN
- **Priority:** P0
- **Area:** Release Gate
- **Required evidence:** screenshots, DOM/accessibility, computed styles, console/network, trace/video, real interactions across critical routes, roles, states and viewports.
- **Rule:** screenshots alone do not close this blocker.

### RB-005 — Browser/role/context regression after current fixes
- **Status:** OPEN
- **Priority:** P0
- **Area:** E2E / RBAC / UX
- **Required:** complete CI rerun after each root-cause fix; verify neighboring scenarios and negative authorization paths.

#### Follow-up — role-surface reconciliation (2026-10-28)
- Run `40361059735` on the previous PR #328 head failed the role/context gate for mismatches between the backend page set and the E2E role oracle: ASSISTANT Medical Card, clinic LAB patient CRM, read-only price list, partner referral queues, and the `/diagnostics/patients` alias. The same artifact showed anonymous storage access failing on the opaque initial origin.
- Candidate commit `56ab3ecfe5d1f0d02cc8be00816151a69dd30dce` restricts the ASSISTANT/LAB page surfaces, aligns the allowed price-list/referral-queue policy, maps the route alias, and fixes the anonymous setup without removing assertions. Exact-head CI is pending.
- Remaining in the previous artifact: owner/admin Clinic Settings unnamed controls and role-wide WebKit page/console errors. These remain blockers and must be fixed at their source.

### RB-007 — Mobile laboratory drawer visual regression
- **Status:** FIXED — pending CI visual recheck
- **Priority:** P0
- **Area:** Responsive navigation / Mobile UX
- **Evidence:** failure artifact contained 24 screenshots across laboratory owner/technician variants. On 390px screenshots the open drawer shared the bottom-navigation z-layer, leaving bottom navigation visible above/through the drawer; the drawer width also left a large uncovered content area; the header rendered duplicate DentVision wordmark text.
- **Fix:** mobile drawer now uses a wider bounded width, z-layer above bottom navigation/backdrop, modal interaction semantics, Escape close and body scroll lock; duplicate header wordmark text removed.
- **Verification:** inspect all 390/412px lab-role screenshots after CI and exercise open/close/Escape/outside-click/touch behavior.

### RB-008 — Academy lecturer without organization scope
- **Status:** PARTIALLY FIXED — production identity remediation remains open
- **Priority:** P1
- **Area:** Identity / Academy / Data integrity
- **Observed:** production unified-schema migration on 2026-09-29 reported one lecturer role without an organization scope and skipped its scoped PersonRole.
- **Runtime evidence:** migration completed successfully, but one lecturer was skipped because no Academy organization scope could be resolved.
- **Implementation hardening:** Academy course CRUD now accepts scoped `academy.manage` and requires an active Academy organization; E2E seeds a real scoped lecturer and rejects cross-Academy mutation.
- **Required:** identify the affected lecturer/academy relationship in production, restore the canonical Academy organization link if the source relationship is valid, then rerun/verify IAM context generation. Do not assign a synthetic tenant.

### RB-009 — Public catalog response vs authenticated catalog policy
- **Status:** FIXED — pending exact-head CI verification
- **Priority:** P1
- **Area:** Marketplace / Academy / Content access
- **Observed:** unauthenticated production calls return 200 but filtered catalog arrays (Marketplace data empty; Academy KPI counts populated while public course/event arrays are filtered).
- **Finding:** the canonical content-catalog response guard intentionally filters Marketplace/Academy items according to active authenticated content context.
- **Fix:** audience policy now applies to Academy course, webinar, live, office-course, textbook and commerce-registration routes. PUBLIC/PATIENT contexts cannot expose PROFESSIONAL-only Academy items or register them.
- **Regression:** Academy E2E verifies all four format catalog endpoints omit a PROFESSIONAL-only fixture from the public result set.
- **Verification:** exact-head CI/E2E still required; public 200 alone remains insufficient.

### RB-010 — Clinic payment refund over-authorization
- **Status:** FIXED — pending exact-head CI verification
- **Priority:** P0
- **Area:** Finance / RBAC / Payment safety
- **Observed:** `POST /api/payments/:id/refund` treated any authorized clinic member as a sufficient owner for clinic-scoped payments.
- **Risk:** clinical staff with payment visibility, including roles without `billing.manage`, could reach a financial reversal mutation.
- **Fix:** clinic refund access now resolves the user's role in the exact clinic and requires canonical `billing.manage` permission; organization access alone is insufficient.
- **Regression:** payment refund test now checks the route uses the scoped `billing.manage` boundary.
- **Verification:** static exact-file inspection passed; fresh CI/E2E is still required for closure.

### RB-011 — Clinic domain ID used as canonical organization ID in Diagnostics
- **Status:** FIXED — pending exact-head CI verification
- **Priority:** P0
- **Area:** Diagnostics / IAM / Tenant scope
- **Observed:** referral authorization passed domain `Clinic.id` directly to `assertOrgAccess`, while canonical IAM uses `Organization.id` and stores the source Clinic.id in `originalId`.
- **Risk:** valid clinic-scoped referral workflows could fail after canonicalization.
- **Fix:** added shared `assertClinicOrgAccess` translation with legacy fallback and switched diagnostics referral authorization paths to it.
- **Regression:** `orgContext.test.ts` covers canonical/legacy mapping; diagnostics contract test locks the referral boundary.
- **Verification:** static inspection passed; fresh exact-head CI/E2E remains required.

### RB-012 — SaaS subscription payment can target an arbitrary clinic
- **Status:** FIXED — pending exact-head CI verification
- **Priority:** P0
- **Area:** Finance / Subscription / IDOR
- **Observed:** generic payment creation accepted `refType=subscription`, arbitrary clinic `refId`, client `saasPlan` and `months` without scoped clinic billing authorization or exact tariff reconciliation.
- **Risk:** a crafted payment could be settled against another clinic and activate its SaaS subscription.
- **Fix:** subscription payment creation now requires `assertClinicBillingAccess` for the target clinic, accepts only paid catalog plans, validates integer months 1–24, and requires exact server-derived tariff total. Settlement repeats the tariff/amount invariant.
- **Regression:** payment settlement tests cover tampered subscription amount; source contract covers creation-time billing and tariff guards.
- **Verification:** fresh exact-head CI/E2E required before closure.

### RB-013 — Clinic-cash payment creation lacks financial permission and ref scope
- **Status:** FIXED — pending exact-head CI verification
- **Priority:** P0
- **Area:** Finance / Payments / RBAC / Tenant integrity
- **Observed:** clinic-cash payment creation used clinic membership as sufficient authorization and accepted client-supplied appointment/invoice refs without proving they belonged to the selected clinic.
- **Risk:** ordinary clinical members could initiate money-state changes; a finance user could bind a payment to a cross-clinic appointment/invoice.
- **Fix:** clinic cash requires scoped `billing.manage`; appointment refs must belong to the active clinic; invoice refs must belong to the active clinic and the payment cannot exceed the outstanding invoice balance.
- **Regression:** payment route contract locks the billing guard and clinic/ref/amount checks.
- **Verification:** fresh exact-head CI/E2E remains required.

### RB-014 — Lecturer context token uses non-canonical organization type
- **Status:** FIXED — pending exact-head CI/E2E verification
- **Priority:** P1
- **Area:** Identity / Workspace Context / Academy
- **Observed:** `POST /api/iam/switch-context` for `scopeType=LECTURER` emitted `organizationType=LECTURER`, while canonical Academy organization context is `ACADEMY`.
- **Risk:** content-policy resolution and frontend workspace logic could classify an explicitly selected lecturer workspace as a different role/context.
- **Fix:** lecturer switch-context now emits the canonical Academy organization type while preserving lecturer scope/identity.
- **Regression:** `ACADEMY-012` switches a real lecturer context and asserts `organizationType=ACADEMY`, canonical `organizationId`, `organizationOriginalId`, and `lecturerId`.
- **Verification:** local backend TypeScript passes; exact-head E2E required before closure.

### RB-034 — AI DoctorAgent cross-tenant patient/appointment IDOR
- **Status:** OPEN — P0 release blocker; current-main unit CI passed, but end-to-end role/context evidence is incomplete
- **Priority:** P0
- **Area:** AI / Clinical Privacy / Tenant Isolation / IDOR
- **Current baseline:** this remediation branch was created from `main` commit `ac913cc3389a294d0b135a852b035ddddb1018ca`. Current source scopes DoctorAgent patient/appointment queries to the active clinic and includes cross-clinic security regression tests. Historical candidate SHAs and CI run IDs below are records of those candidates only, not evidence for the present branch.
- **Risk:** an AI intent carrying a guessed/foreign ID could expose patient data or mutate another clinic's appointment if a handler lacks an ownership check. Frontend hiding is not a server-side boundary.
- **Required verification:** run full unit/type/lint checks and the dedicated IAM-context, cross-tenant negative and same-tenant control E2E suites on the exact proposed merge commit. Review artifacts for every critical role/context. Do not close based on a passing historical candidate.
- **Closure criteria:** fresh exact-head CI, full role/context gate and negative cross-tenant tests pass. Until then RB-034 remains OPEN and release remains NOT READY.
### RB-029 — Patient clinical history JSON encryption and legacy-row backfill
- **Status:** OPEN — current code supports structured encrypted history, but deployment/backfill evidence is outstanding
- **Priority:** P0
- **Area:** PHI / clinical data protection
- **Current source evidence:** `dentvision-backend/src/lib/phi.ts` supports a versioned `__dentvisionEncryptedV1` envelope for structured medical-history JSON and compatible decoding of legacy scalar ciphertext. Patient CRUD and odontogram paths use the helpers; focused tests cover structured objects and legacy compatibility. The older statement that the current helper encrypts only strings and writes objects plaintext is stale and must not be used as current-main evidence.
- **Remaining risk:** source changes do not prove historical rows in staging or production have been encrypted. Structured JSON may remain plaintext until the backfill is run against a verified target. Phone, email, address and general notes remain outside this particular field-level scope and need a separate threat-model decision.
- **Required next action:** run the documented dry-run against an explicitly verified staging target, review backup/rollback and integrity counts, then obtain owner approval for the target-specific write run. Inspect reports for zero remaining unencrypted legacy rows and validate authorized read/merge round trips.
- **Closure criteria:** exact-HEAD CI passes; the staging migration and reconciliation evidence is attached; production backfill is separately approved and verified before claiming production-at-rest completion. No production database operation is claimed here.

#### EventStore derivative encryption — 2026-11-06

- Code commit `3aa6d0f7af24fbbbb5ed49bc7fac0c75fa2f8bfe` encrypts new `AIEvent.result` JSON and `AIEvent.error` strings and decodes them in list/detail readers while preserving legacy plaintext compatibility.
- Exact-head CI `41975258101` did not verify this code: the focused `EventStore.encryption.test.ts` suite failed during mock initialization because `update` was omitted from the top-level destructuring. 2,482 tests passed and 278 test files passed; one suite did not run.
- The current correction adds the already-defined `update` mock to the destructuring. Exact-head CI must pass before this derivative-field protection is accepted. RB-029 remains OPEN/P0; historical data and production/staging databases were not touched.

### RB-019 — Platform Kaspi API contract and network bounds
- **Status:** OPEN — official provider contract not independently verified
- **Priority:** P1
- **Area:** Payments / External API
- **Evidence:** `docs/KASPI_CLINIC_SETUP.md` currently shows a generic webhook shape for a configured clinic gateway. That sample is an internal adapter contract, not proof that the official Kaspi acquiring API uses the same endpoint, header, signature payload or status semantics.
- **Risk:** a provider mismatch can cause false payment confirmation, replay/race defects, duplicate settlement or production integration failure.
- **Required next action:** verify the provider-issued contract for the actual merchant/gateway; constrain production API base URLs to approved hosts; verify signature canonicalization, amount/currency, timestamp/replay protection, idempotency, status transitions, timeouts and bounded response parsing. Do not label generic HMAC behavior as official Kaspi compatibility without primary contract evidence.
- **Closure criteria:** contract evidence is retained, adapter semantics match it, and positive/negative callback tests pass on the exact target SHA.

### RB-033 — Main branch protection and required release checks
- **Status:** OPEN — current protection state could not be independently verified with the connected GitHub integration
- **Priority:** P0
- **Area:** Release governance / CI enforcement
- **Evidence:** the current session's branch-protection request was denied with HTTP 403 due to integration permissions. The older statement that this same request returned `protected: false` is historical evidence and has not been revalidated in this audit. Do not assume that main is protected or unprotected from the current read failure.
- **Risk:** without required checks and PR policy, unverified code may reach main; read permission failure leaves the actual control state unknown.
- **Required next action / owner:** repository administrator must inspect Settings → Rules/Branches and verify protection for `main`. Require PR-based changes and exact stable checks emitted by the current workflow; don't guess check names.
- **Closure criteria:** an authorized inspection confirms required protections and a test PR demonstrates a failed required check blocks merge.
### RB-006 — Vercel build rate limit
- **Status:** CLOSED — production deployment independently verified
- **Priority:** P1
- **Area:** Production deployment
- **Resolution:** current production deployment `dpl_DuniATXLbvea8NA521pCyVyg4p1N` is READY and is built from current `main` commit `5815fa931cc9603b0ec68fb59bf42d48169f24cc`.
- **Verification:** Vercel production deployment state is READY; Render production deployment `dep-daut9p2d2mec73fl53g0` is LIVE from the same commit. The blocker is no longer present on the current release.

### RB-023 — Visual Agent matrix duplicated in core E2E
- **Status:** IN PROGRESS — exact-HEAD workflow verification pending
- **Priority:** P1
- **Area:** CI duration / visual regression reliability
- **Finding:** the core E2E file glob included `visual-agent.spec.ts`, although CI already runs that full ecosystem role/viewport matrix in its dedicated Visual Agent release-gate step. This duplicated expensive browser work and its flaky retry evidence.
- **Fix on branch:** the core E2E glob now excludes `visual-agent`; the dedicated Visual Agent gate is retained with its separate output and evidence directory. No tests or assertions were removed.
- **Verification:** confirm the new CI logs show no `visual-agent.spec.ts` in the core suite and that the dedicated Visual Agent gate executes once to completion.
 
### RB-024 — Role/context gate repeats the exhaustive route matrix at every viewport
- **Status:** IN PROGRESS — exact-HEAD CI verification pending
- **Priority:** P1
- **Area:** CI reliability / RBAC / responsive release evidence
- **Finding:** `role-design-gate.spec.ts` ran the same full declared/discovered-route authorization and DOM audit for all 16 roles in each of eight viewport projects. Its route discovery also waited 100+250+500+1000 ms before reads even when the first DOM read succeeded. This multiplied thousands of unnecessary navigations; run `39339294547` showed the role/context step still in progress after core E2E, browser UX and mobile gate had completed.
- **Fix on branch:** keep the exhaustive role, route, anonymous-access and cross-tenant checks once at `role-1280`; run role-specific critical-screen layout/DOM/accessibility audits and retain per-role/per-viewport screenshots on all remaining viewport projects; skip duplicate viewport-independent IAM/tenant/anonymous assertions; retry route discovery only after an SPA context-destroyed error.
- **Coverage preserved:** mobile design gate and Visual Agent remain separate; the visual release manifest still receives its required role screenshot for every viewport. The 36px interactive-control threshold and authorization assertions are unchanged. The CI already specifies a 60-minute E2E job timeout and that bound remains in place.
- **Remaining:** verify the new exact HEAD completes core E2E, browser UX, mobile, role/context, Visual Agent, business-owner and organization-owner gates; inspect the compact failure summary before resolving this blocker.

- **Latest failure evidence (2026-10-31, CI 41186233177):** frontend/backend lint passed; the exhaustive role-1280 run recorded 15 failures because current-document lazy source modules (`/src/**/*.tsx`) and several finite `/api/*` requests were still pending at the 20-second drain boundary. The workflow was still using Vite's on-demand dev server for browser gates. This is a test-environment delivery/settling failure, not permission to weaken the gate; the next exact-head attempt builds the frontend once and serves the production bundle through `vite preview`, retaining all role/route assertions and the 700 ms quiet-window check. **Verification pending.**
#### Follow-up — WebKit cancellation/navigation race (2026-11-01)

- Exact-head run `41312419249` completed Role/Context with 139 passed and one failed; the only failure was PATIENT on `role-mobile-safari`, where `GET /api/patient-portal/conversation` reported `Load request cancelled`. Trace showed nearby HTTP 200 responses and a new main-document navigation to `/profile` three milliseconds after the cancelled request.
- The request-failed event could arrive before Playwright emitted the replacing main-document request, so the old request retained the current document epoch and was misclassified as a live-route failure.
- The fix defers only `ERR_ABORTED` / `Load request cancelled` for 75 ms and recognizes a navigation cancellation only if the main-document epoch actually advances. Without a new navigation it remains a hard failed-request assertion; no failed-request, HTTP, CORS, authorization or tenant checks are suppressed.
- Exact-head verification remains pending; RB-024/RB-025 remain OPEN until the complete role gate and visual evidence pass on the same final SHA.

### RB-025 — Role gate exposed auth/route and responsive UI regressions
- **Status:** IN PROGRESS — exact-HEAD CI verification pending
- **Priority:** P0
- **Area:** IAM / RBAC / responsive release gate
- **Observed:** role/context gate on `7946381` failed because `/community` is an intentionally unguarded public feed but was classified as forbidden by the test policy; E2E STUDENT fixture `regular@test.com` was redirected to `/ai` instead of its `/school` workspace; and responsive controls had the undersized/clipped issues recorded under RB-003.
- **Fix on branch:** explicitly classify Community as public and add an anonymous-feed smoke check; student/regular/learner accounts with a student effective role land on School, while partner contexts whose base DB role is STUDENT continue to honor their scoped `effectiveRole`; allow role tests to report independently and preserve failure screenshots; keep the 36px release assertion unchanged.
- **Latest exact-HEAD evidence:** run `39355354936` at `470498beb379d32775497cda00bfe8a39eefe157` completed the role/context job but failed 87 test attempts. The failures cluster into four areas: brittle requirement for the literal `DentVision` string on valid authenticated workspace/consent screens; generic/missing visible role labels for `superadmin` and the clinic lab fixture; support routed to `/ai`; and WebKit runtime errors associated with requests to `localhost:3001`. Other gates in that run passed, but the overall CI job failed.
- **Follow-up fixes on branch:** entry-screen checks validate authenticated rendered content and reject a login redirect instead of requiring brand text on every workspace; generic role labels fall back to the resolved active/effective/global role; `superadmin`, `support`, and `developer` land in the platform admin workspace; the CI browser API target uses IPv4 loopback to remove localhost IPv4/IPv6 ambiguity.
- **Latest exact-head evidence:** run `39970030360` on `f681f4b8f0784a1f8553da5612c58634593b2ab9` completed and failed 58 role-gate attempts. Many repeated WebKit failures share the RB-031 access-control cluster. The owner identity surface displayed `Руководитель` while canonical `docs/DENTVISION_IAM_ROLE_MATRIX.md` specifies OWNER — `Владелец`. Visual Agent separately failed three attempts because of undersized controls tracked under RB-003.
- **Follow-up in current candidate:** align CI loopback hostnames, use the canonical `Владелец` label for the owner role without changing permissions, and fix shared Button `asChild` class forwarding plus the diagnostics action target size. Exact-head verification is pending.
- **Remaining:** rerun role/context, Visual Agent and visual evidence validation on the same final SHA; verify visible role labels, public/protected route matrix, cross-tenant/branch isolation and per-role/per-viewport evidence. Do not close until exact-head gates pass.

#### Follow-up — exact-head role evidence (2026-11-01)

- On HEAD `c9b8136cce44275629021d715074b83a0f05b941`, Role/Context executed 168 tests: 139 passed, 28 skipped according to the viewport coverage policy, and one PATIENT Safari request-cancellation race failed. The 36px, role, route, page/console, HTTP and server assertions remained enabled.
- Visual Agent, Business Owner, Organization Owner, Playwright CLI and visual release evidence all completed successfully on the same run. Core E2E, Browser UX and Mobile Design passed. Overall CI remained red because of the two stale RB-035 source matchers and the single Role/Context cancellation race. The current candidate fixes both causes; fresh exact-head verification is required.

### RB-026 — Playwright CLI smoke never reaches browser checks
- **Status:** IN PROGRESS — exact-HEAD workflow verification pending
- **Priority:** P1
- **Area:** CI / browser verification
- **Observed:** workflow `39341057868` installed `@playwright/cli` locally but then invoked it through `npx playwright-cli`, which returned `npm error could not determine executable to run`; the skills command also used the unsupported `--skills=agents` argument.
- **Fix on branch:** install the official CLI globally in the ephemeral GitHub runner, call its `playwright-cli` binary directly, and use `playwright-cli install --skills`. The browser smoke routes and application-error assertions are unchanged.
- **Source:** [official Playwright CLI documentation](https://playwright.dev/docs/getting-started-cli) and [official repository](https://github.com/microsoft/playwright-cli).
- **Remaining:** ensure the exact-head workflow completes CLI install, skills, real browser login/navigation smoke and visual evidence validation.

### RB-027 — Role/context gate test file does not parse
- **Status:** IN PROGRESS — exact-HEAD verification pending
- **Priority:** P0 for release verification
- **Area:** CI / IAM / release evidence
- **Observed:** CI run `39345487645` failed before the role/context matrix could execute. `e2e/tests/role-design-gate.spec.ts` had an unclosed `auditRoute` function before the partner-context test, producing a parser error at EOF. The visual evidence gate then failed because the expected role screenshots were absent.
- **Fix on branch:** commit `f479ebce86694e134a631a4fe076b1ca367debea` closes the function before the next test declaration.
- **Verification:** exact-HEAD CI must show the role/context tests actually execute and produce the required role/viewport screenshots; the downstream visual release gate must then pass. Do not close based on the syntax fix alone.

### RB-028 — Visual Agent expects the wrong student entry route
- **Status:** IN PROGRESS — exact-HEAD verification pending
- **Priority:** P1
- **Area:** Role-aware onboarding / Visual Agent
- **Observed:** Visual Agent failed for `regular@test.com` because the test expected `/ai` while the authenticated response reported effective role `STUDENT` and the application correctly routed to `/school`.
- **Fix on branch:** commit `d0d4d10798b0b4873f14e6028988d84425ed8923` updates the fixture's expected entry route to `/school` without changing application behavior.
- **Verification:** exact-HEAD Visual Agent must complete all role/viewport journeys; preserve the student workspace assertion.

## Operating rule
When a new blocker is discovered:
1. Add it here with a stable ID.
2. Keep it open until the root cause is fixed.
3. Record verification scenario/evidence.
4. Move it to Closed only with the fixing commit/run.

This file is the source of truth for deferred release blockers; they must not exist only in chat notes.


## Integration reconciliation — 2026-10-30

Parallel-branch evidence retained during integration; reconcile against the current source before closing any blocker.

### Preserved 328 branch change

### RB-035 — Patient API authorization, PHI serialization, IIN lookup and deposit boundary
- **Status:** IN PROGRESS — source guards are present on the current candidate; exact-head negative regression verification is pending

#### AI Event notification recipient scope — 2026-11-06

- **Finding:** `AGENT_ROLES.doctor` includes `DOCTOR` and `ASSISTANT`, while doctor-agent results can contain clinical recommendations, diagnosis-related values and image URLs. `resolveRecipients()` uses organization role membership but does not verify active `PatientAssignment` or an exact assigned appointment.
- **Additional fail-open edge:** an explicit empty `notifyUserIds` array is treated like no override and falls through to organization-wide role resolution.
- **Boundary:** the SSE manager does filter events to the resolved target user IDs; the defect is that the recipient set is not sufficiently authorized. This is not described as an unfiltered SSE broadcast.
- **Required fix:** exclude ASSISTANT from clinical-result notifications; resolve DOCTOR recipients only through active patient assignment or a verified appointment assignment within the same clinic/branch; treat an explicitly supplied empty list as no recipients; add negative tests for assistants, unassigned doctors, cross-clinic/branch IDs and empty recipients. Keep RB-035 OPEN until exact-head tests pass.

- **Priority:** P0
- **Area:** PHI / RBAC / tenant isolation / financial authorization
- **Current source evidence:** `GET /api/patients` and IIN lookup require `patient.read`; the IIN lookup is restricted to the active clinic via `scopedPatientWhere` and does not return cross-clinic identity/contact data. Full chart, history, images and treatment-plan reads use the clinical-chart permission guard; audit and assignment reads add their respective permissions. Patient prepaid balance is a restricted field: `billing.read` alone is only the read-only price-list capability; balance serialization requires `billing.write`, `billing.delete`, `billing.manage`, SUPERADMIN wildcard, or the care-specific combination `medical.manage` + `billing.read`. `POST /:id/deposit` explicitly requires `billing.write`, before clinic/branch-scoped patient loading.
- **Regression coverage:** existing negative E2E cases cover manager/assistant full-chart denial, clinic LAB denial for patient list/IIN lookup/full chart, and non-enumerating cross-clinic IIN behavior. This follow-up adds manager/assistant deposit denial with a before/after balance assertion and a LAB deposit-denial assertion. Exact-head CI must verify these cases before this blocker can be closed.
- **Atomic balance follow-up:** patient deposits now use `prepaidBalance: { increment: amount }` and reject non-integer/unsafe values. This removes the read-then-write race in which simultaneous deposits could overwrite one another. A route-contract regression assertion was added; exact-head CI and an isolated concurrency scenario remain required.
- **Patient-balance field authorization correction (commits `76c76548d625460e294ed96599dd56cbcb1492e3`, `a09a1afdb1600c27a5f7fe7e69753e0d935c92ef`, `f1d512ce676cd253c7bb23a4c173d008e045e5c0`; exact-head CI pending):** the prior serializers treated `billing.read` as sufficient to return `prepaidBalance`, conflicting with the IAM Matrix definition of `billing.read` as price-list only. The shared `canReadPatientBalance()` policy now permits explicit billing write/delete/manage or SUPERADMIN wildcard, or the care-specific combination `medical.manage` + `billing.read`. `serializePatient()` defaults to hiding the field, and the summary route now uses caller-aware serialization rather than bypassing it. New negative E2E asserts MANAGER can still list patients without the balance while DOCTOR receives it only through the care-specific permission combination; a route contract locks both the permission predicate and fail-closed default. The latest exact-head CI must pass before acceptance.
- **Remaining:** verify all direct read and mutation routes against the canonical IAM matrix, retain clinic/branch/assignment scope and field-level PHI redaction, and pass the exact-head negative tests. Do not close this blocker based on frontend page visibility or source inspection alone.
- **Exact-head evidence:** CI `41312419249` on HEAD `c9b8136cce44275629021d715074b83a0f05b941` passed 2,432/2,434 unit tests; the two failures were stale source-contract matchers expecting the old `includeBilling=true` default and reversed permission-pair order. Corrected in commit `e34ff872e042e8545c8e175b4820bd46bc7fe64e` without runtime permission changes. Core E2E, Browser UX, Mobile Design, Visual Agent, Business Owner, Organization Owner, Playwright CLI, visual evidence, Quality Gate and RB-034 passed on that parent SHA; Role/Context had one Safari cancellation race. Fresh exact-head CI is required.


- **Patient PATCH concurrency follow-up (candidate commits `b77552f8078382beabc376ad2af37ba2cb60abff` and `8e7989b5d01eb973220df70b331e5912342f281e`):** source adds `updatedAt` compare-and-set and wraps the patient update, odontogram mirror and validated branch change in one transaction; branch validation precedes mutation. Patient deposits now use atomic integer increment. The first exact-head CI `41181068689` reached 2,382 passing tests but had 3 failures in `patients.routes.branchScope.test.ts` because old source assertions expected minified route declarations and incorrectly rejected `prepaidBalance: next` in the JSON response. The matcher corrections are committed; a fresh exact-head run is required. This is not a closed blocker.
- **AI transcript PHI remains open:** AI messages are persisted in `AIMessage.content` and `AISession.messages`. They are scoped to user/workspace for retrieval, but the Patient JSON envelope does not encrypt these transcript copies; retention/deletion and encrypted-at-rest handling require a separate approved design.



- **Concurrent behavior E2E added (2026-10-31):** `e2e/tests/money-medical-negative.spec.ts` now launches parallel PATCH updates with distinct history markers and verifies every HTTP-200 write remains in the final decoded chart (HTTP 409 conflicts are accepted); it also sends parallel deposits and checks the final balance equals the sum, while rejecting a fractional KZT amount. Commit `dda18b4239bb9a23d18cec872bcb0074079b65ab`. These scenarios are pending exact-head CI; they have not been run locally.
- **Matcher correction:** commit `8e7989b5d01eb973220df70b331e5912342f281e` updates only brittle source-contract assertions after run `41181068689` reported 2,382 passing tests and 3 mismatches in `patients.routes.branchScope.test.ts`. The new exact-head run is the required verification.



### Preserved 329 branch change

- **Derivative-PHI event minimization (candidate branch `security/rb029-patient-portal-history-envelope-20261026`):** PatientCreated's durable AI event and AI Employee task payload now contain only a patient ID and a complaint-presence boolean; actions re-read and decrypt the clinic-scoped Patient record in memory, and notification messages omit complaint text and patient names. This closes only that duplication path. Other clinical event payloads, AI transcripts, concurrency and full consumer audits remain open; RB-029 stays OPEN pending exact-head gates and an approved staging/rollback procedure.



## 2026-10-30 — Parallel candidate integration checkpoint

- PR #328 workspace-picker/role-access changes and PR #329 patient-history envelope changes have been integrated into the existing PR #330 candidate branch through history-preserving merge commits `091604d78d6457a0ae5e97a83ae96059c0dde945` and `a3138609fb147cbee0a8cfeab3ffd397ceb6212d`.
- Original PRs #328 and #329 remain open at their original heads; temporary integration PRs #331/#332 are closed as merged into the #330 working branch. `main` remains unchanged.
- RB-029 remains OPEN. The candidate now rejects caller-supplied legacy/envelope ciphertext at Patient create/update and Portal profile write boundaries, uses the shared structured JSON history encoder, guards concurrent writes with row-version predicates, and minimizes the PatientCreated event payload. These source-level changes do not close the remaining full consumer/concurrency audit, backup/rollback review, approved read-only staging dry run, count/round-trip/integrity reconciliation, or any required release gate.
- RB-035 remains OPEN for patient read-route authorization, PHI serialization, cross-clinic IIN lookup disclosure and patient-deposit billing authorization; the #328 UI/page-policy changes do not close these backend risks.
- Latest candidate HEAD after integration follow-up fixes: `415e4a9dc938de0d3c71cd6b795fd4f9c7f0e8cb`. Exact-head CI [41034452583](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452583) was pending at this checkpoint; Quality Gate [41034452312](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452312) and RB-034 diagnostic [41034452343](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41034452343) were in progress.
- No database migration/backfill, production write, or deployment was performed. D1/D2 staging verification, RB-029 staging work, D5 provider/production checks, D9 full CI/E2E, and D10 workflow parity remain open.



## E2E role/context follow-up — 2026-10-30

- Baseline [CI 41041393534](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41041393534) failed Role/context (103 passed, 37 failed, 28 skipped) and Visual Agent (45 passed, 3 failed). Core E2E, Browser UX, mobile design, business-owner and organization-owner lifecycle gates passed.
- Targeted fixes are implemented on the existing PR #330 branch: permission-aware query enablement, lab-specific read/status authorization, role-appropriate Lab UI actions, an accessible label for the diagnostic file input, and a deterministic Academy course fixture for the route matrix.
- **Not closed:** these fixes require a new exact-head CI/E2E run. The prior artifact also contained isolated `401 GET /api/auth/me` responses that still need diagnosis. Do not mark RB-035 or release readiness complete based on these changes alone.


#### Follow-up — role gate / Academy / Safari network evidence (2026-10-30)
- Run 41041393534 (https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41041393534), PR merge-ref artifact manifest identifies tested merge SHA ffd3bf805a2beebfd5a6ba2cc81818149ae5a681; associated PR head at that time was dec269318de4b7fd090d898315f7b58aaac63988. Historical evidence only, not current branch-head status.
- Role/Visual Agent network failures: role gate ended 103 passed / 37 failed / 28 skipped; Visual Agent 45 passed / 3 failed. Laboratory journeys repeatedly recorded HTTP 403 for GET /api/patients, /api/lab-orders, /api/medical/visits, /api/files, and CRM promotions/bookings/waiting-list. Visual Agent independently recorded repeated 403 console failures for Laboratory at desktop/tablet/mobile. Preserve as authorization/network defects; do not hide 403s or weaken collectors.
- Academy route evidence: the same role-gate artifact contains repeated 404 GET /api/school/courses/e2e for the Academy/School course fixture. A deterministic e2e course fixture was added later in the current branch; check fresh exact-head run before considering this resolved.
- Safari/WebKit: role-mobile-safari failed page-error assertions across multiple roles. The failure artifact contains WebKit requests rejected due to access control checks, including /api/guest/session, /api/iam/me/contexts, /api/ai/proactive, and diagnostics referrals. Treat as real browser/network failures until request, OPTIONS/preflight and response CORS headers prove otherwise. Do not suppress or broaden production CORS as workaround.
- School CTA size: user additionally reported the same Academy/School Course control measuring approximately 92×16 px. Historical textual diagnostics do not independently confirm this exact measurement or uniquely identify the control; treat as user-reported visual finding pending current screenshot/DOM geometry. RB-003 remains open and the 36px minimum interactive-target assertion remains unchanged.
- Current exact-head run: PR #330 HEAD fd0b34730c0f65877b18908353a3afdede94c22f; CI 41099779548 was still preparing E2E (container initialization; test steps not started) when inspected. Quality Gate 41099779415 passed; RB-034 diagnostic 41099779647 remained in progress. No current-head role/Safari result can yet be claimed.
- Required next verification: inspect fresh exact-head role and Visual Agent artifacts; confirm whether Academy e2e 404 is gone; record each request method, URL, status, failed-request reason, preflight status and Access-Control-Allow-* response headers for Safari; identify exact Academy control from screenshot/DOM geometry and correct its real interactive hit area. Keep RB-003, RB-025 and RB-031 open until exact-head tests pass.

## 2026-10-31 — D1 expiry lifecycle consistency follow-up

- Post-implementation audit found two remaining administrative subscription-update paths that contradicted the D1 read-only expiry contract: `upsertClinicSubscription()` and `POST /api/subscriptions` both set `Clinic.active = false` for `status='expired'`. The scheduled expiry cron itself correctly updates only `Subscription.status`; `resolveClinicAccess()` also treats expired subscription as an entitlement/write gate and restores legacy expired clinics to active tenancy state for reads.
- Added shared `clinicTenancyUpdateForSubscription()` so `status='expired'` updates the plan without touching `Clinic.active`; explicit `status='suspended'` still sets `active=false`, and renewal/trial states restore active tenancy. Both service and superadmin API use the same helper.
- Added runtime service tests for expired-versus-suspended state transitions and route contract coverage. No schema, migration, production data, PHI, Render environment or deployment was changed.
- D1 remains OPEN pending new exact-head CI/E2E and approved staging post-expiry positive-read/negative-write verification. Do not infer staging closure from source tests.


## 2026-10-31 — Role/Context request-tracker correction (PR #330)

- Exact-head CI [41143882152](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41143882152) completed with 2,378/2,378 unit tests, backend/frontend lint, TypeScript, Core E2E, Browser UX, Mobile Design, Visual Agent, business-owner and organization-owner gates passing. Quality Gate [41143881924](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41143881924) and RB-034 [41143882023](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41143882023) passed. The only failed CI job was E2E Role/Context.
- The failure artifact and nested Playwright network trace show the API calls reported as pending did receive HTTP 200 responses with response bodies, typically in approximately 80–170 ms. This points to request-lifecycle reconciliation in the gate, not a confirmed backend latency or authorization failure.
- Replaced `Map<Request,string>` tracking with stable `method + full URL` counters. Concurrent duplicate requests increment the same entry; `requestfinished` and `requestfailed` decrement one instance. EventSource/SSE is excluded from the finite-request drain check, while failed requests remain independently asserted. Diagnostic output retains URL and duplicate count.
- This change does not weaken route authorization, console, failed-request, HTTP 5xx, tenant-isolation or visual assertions. The run also reported forbidden-route redirect cases (`/support`, `/bi`, `/security`) that must be re-evaluated after the tracker correction; do not assume they are false positives.
- Role/Context and overall release remain OPEN / NOT READY until a fresh exact-head run passes or remaining genuine route-policy defects are fixed. No production database, PHI, migration, Render environment, merge to `main` or production deployment was changed.


## 2026-10-31 — Role/Context current-document request lifecycle and UI hit-area follow-up

- Previous exact-head CI [41169303762](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41169303762) on `d0a5bc6c030fc3adcac4e13ee9cedffb2cc3e9f9`: Core, Browser UX, Mobile, Visual Agent, Business Owner, Organization Owner, CLI and visual evidence passed; Role/Context failed. Quality Gate [41169303785](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41169303785) and RB-034 [41169303780](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41169303780) passed.
- Role/Context checkpoint showed stale pending requests from the replaced document, plus a confirmed 26×26 PlanAccessBanner dismiss target. The ordinary patient-card selection path also omitted the scoped read options already used by deep links.
- Candidate correction in the existing PR #330 branch advances the request ledger on main-document navigation, waits for finite same-origin JS chunks and current-document APIs, classifies only old-document navigation aborts separately, and removes the forbidden-redirect wait on the replaced shell. Current-document request failures, API status errors and page/5xx errors remain hard failures.
- The banner now has 36×36 dismiss targets in its three dismissible states, covered by component tests. The patient list now supplies the same clinical/billing access options for normal selection as it does for deep links.
- RB-031 remains OPEN. Static development CORS allowlist and allowed headers were checked, but the WebKit `GET /api/diagnostics/laboratories` access-control error still needs exact request/OPTIONS evidence. Do not widen production CORS or suppress the error collector.
- D1/D2 remain OPEN pending approved staging proof; RB-029, D5, D9 and D10 remain release blockers. No database migration/backfill, production write, Render secret change, main merge or production deployment was performed.

 
## 2026-10-31 — D1 null trial-deadline repair (PR #330)
 
- Re-audited the 30-day expiry contract after confirming canonical CLINIC authentication hydrates the linked legacy clinic ID before `planGate`; the earlier organizationId concern was not a confirmed bypass.
- Confirmed a separate edge case: a non-DEMO clinic subscription with `status='trialing'` and `periodEnd=NULL` had no finite deadline. The privileged subscription upsert route accepts an omitted periodEnd, and the access resolver previously fell back to Clinic.createdAt only for legacy DEMO clinics.
- The resolver now uses `Subscription.createdAt + 30 days` for a trialing subscription with no periodEnd, persists the derived deadline, and still uses Clinic.createdAt for legacy DEMO rows. Existing explicit periodEnd values are never reset.
- The legacy-trial migration now backfills non-DEMO trialing rows with null periodEnd from Subscription.createdAt. Regression tests cover expired and still-active windows plus migration SQL. The existing migration remains unapplied in staging/production.
- Parent candidate `0093f7e974b7cb6f0b79c7734125a99394b78fcb`: Quality Gate and RB-034 passed; lint/unit/build, Core E2E, Browser UX and Mobile Design passed. Role/Context was still running when this follow-up superseded the parent run; its result is not claimed. The diagnostic collector also preserves React console arguments so any future missing-key warning retains its component-owner stack.
- Fresh exact-head CI, Quality Gate and RB-034 are required for the resulting commit. D1 remains OPEN until approved staging verification proves post-expiry positive reads and rejected writes.
- No staging/production migration, database write, PHI backfill, Render environment change, merge to main or production deployment was performed.


## 2026-10-31 — Master Spec 5.0 compliance audit (PR #330)

- Added docs/MASTER_SPEC_COMPLIANCE_AUDIT.md, a section-by-section review of all 24 Master Spec 5.0 sections against source, schema, generated inventories, E2E tests and exact-head CI.
- Audit outcome at HEAD 1284de604b638937ee2939f3f198f8674a5fa6d4: 18 PARTIAL, 4 OPEN, 2 GUIDANCE; no section is certified end-to-end. Release remains NOT READY; PR #330 stays Draft.
- Historical audit note at that older HEAD: Shop order cancellation was recorded as returning 404. This was subsequently implemented on PR #330 and is covered by the current `PATCH /api/shop/orders/:id/cancel` route, buyer-cancellation service tests and `e2e/tests/marketplace.spec.ts` SHOP-013 scenario. Current PR #353 still requires exact-head CI/E2E confirmation. The audit also records missing independent dental-lab owner E2E proof, public participant profile redirects, accepted-paid-settled / medical-analysis settlement gap, 32-tooth WebGL/3D odontogram, PHI transcript/backfill and Android runtime evidence.
- Current exact-head CI 41183045451 is still running at Role/Context; core E2E, Browser UX and Mobile Design passed. Quality Gate 41183045517 and RB-034 diagnostic 41183045421 passed. This is not full release verification.
- This is a source/test audit only. No staging/production migration, PHI backfill, payment-provider callback, branch-rule change, Android device test or merge was performed.


## Marketplace buyer cancellation follow-up — 2026-10-31

- **SHOP-013 source implementation added on PR #330:** `PATCH /api/shop/orders/:id/cancel` is scoped to the authenticated order owner and only permits unpaid `cash` orders while status is `pending`. It rejects payment-intent, processing, unknown, paid and non-pending states; non-owners receive 404.
- Stock restoration is transactional and guarded by a compare-and-set status claim. The buyer UI exposes cancellation for eligible cash orders and a retry action if DentCash reversal remains pending. The E2E scenario asserts buyer isolation and exact stock restoration; unit tests cover unsupported states, payment intents and concurrent transition loss.
- Payment settlement and supplier lifecycle writes now compare-and-set the prior order status to avoid a race that could overwrite a cancellation.
- **Status: implemented in source; OPEN pending exact-head CI/E2E success.** Online/Kaspi cancellation and actual provider refunds are intentionally not exposed; they require a verified merchant refund/void contract and reconciliation path. Do not claim full Shop cancellation acceptance until that path exists.


## RB-029 follow-up — AI transcript/history access boundary (2026-10-31)

- Corrected the inventory: current source encrypts new `AIMessage.content` and `prevUserText`, and mirrors encrypted content into `AISession.messages`. `/threads/active` decrypts for the authenticated owner. Learning/few-shot reads decrypt and feedback writes encrypt.
- Scoped `GET /api/ai/threads` to the active workspace. Protected legacy `GET /api/ai/history` with explicit authentication, active-workspace filtering, transcript decryption and bounded pagination.
- Added tests for encrypted/legacy message reads, malformed ciphertext fail-closed behavior, history limits and route authentication/workspace scope.
- **Status remains OPEN / P0:** legacy plaintext backfill, free-form learned-memory policy, all derivative PHI surfaces, backup/key rotation/retention, staging dry-run and production reconciliation remain unverified. No database backfill was executed.


## RB-029 follow-up — AI memory at-rest encryption (2026-10-31)

- New AIMemory.value writes through MemoryEngine for short/session/long scopes now use a versioned JSON encryption envelope backed by the shared phi.ts cipher. All corresponding read paths, including getAllByScope, decrypt before returning values. Legacy plaintext JSON remains read-compatible pending approved backfill.
- Malformed/unsupported encrypted envelopes fail closed; production writes without ENCRYPTION_KEY fail before Prisma persistence. Unit tests cover the three write scopes, encrypted round-trip, legacy read compatibility, listing, invalid envelope and missing production key.
- Removed cross-workspace mirroring of explicit free-form learned facts: only generic style preferences are user-global; explicit preferences remain clinic-scoped.
- Status remains OPEN / P0: existing AIMemory rows still need a protected dry-run/backfill, and retention/deletion, key-rotation, direct-consumer and staging/production evidence are not complete.


## 2026-11-01 — Exact-head Role/Context wait-gate follow-up (PR #330)

- On head `75b0efd27c90971e3b91e71eb085c02a643d75b8`, CI [41191847670](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41191847670) ended cancelled. Role/Context recorded 127 passed, 7 flaky and 6 failed after approximately 48 minutes; the six final failures were request-drain wait signatures for pending current-document API/lazy-script requests.
- The run's compact checkpoint labels these failures UI/WAIT. It does not, by itself, establish an endpoint 403/401, CORS rejection or backend outage. Preserve and inspect the separate HTTP, requestfailed, page-error and console collectors. Do not suppress or relax those assertions.
- Core E2E, Browser UX, Mobile Design and Visual Agent completed successfully. Quality Gate [41191847732](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41191847732) and RB-034 [41191847668](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41191847668) passed; overall CI did not.
- The test-only correction keeps exhaustive all-role/all-route authorization on role-1280, all eight role viewport projects and screenshot-manifest requirements, while limiting redundant responsive route re-visits on the other viewport projects. It adds pending request resource/age/response metadata without changing the Playwright request-completion lifecycle or weakening requestfailed/HTTP assertions.
- **Status: verification pending; RB-024 and RB-025 remain OPEN/IN PROGRESS.** Require a fresh full CI on the resulting exact HEAD, including Visual Agent, Business Owner, Organization Owner and final visual evidence. Release remains NOT READY. No production/staging data, PHI, migrations, secrets, deployment or main merge touched.


## D1 follow-up — direct clinic-payment endpoint bypass (2026-11-01)

- **Finding:** the specialized `/api/payments` router was not covered by clinic operational router-level `blockClinicWrites`. Its clinic-cashier branch verified scoped role and invoice/appointment ownership, but new clinic payment-intent creation could proceed after trial expiry. Clinic-scoped refund and staff-entered static confirmation also lacked a subscription write check.
- **Fix in PR #330:** added clinic payment-scope resolution and the plan-entitlement write guard to clinic cashier create, clinic-owned refund and staff static confirmation paths. Ownership is checked first; expired/suspended clinic contexts receive `402 SUBSCRIPTION_EXPIRED`.
- **Preserved exception:** subscription checkout stays available so the owner can renew. Authenticated provider callbacks and provider-backed API settlement remain available to complete transactions already paid externally; they cannot create new clinic cashier work.
- **Regression coverage:** route tests cover expired clinic cashier denial, allowed SaaS renewal, expired static-confirm denial and expired clinic refund denial.
- **Status:** exact-head verification pending; D1 remains OPEN until full CI and approved staging positive-read/negative-write verification pass. No staging/production DB, migration or live payment was run.


## D1 follow-up — exact-head source-contract matcher (2026-11-01)

- CI [41255902538](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41255902538) on `ac67ddb67b3f3f64a94a9ece701c9d8adbd127d6` passed frontend/backend lint, build, TypeScript, index/System Map validation, Quality Gate and RB-034. Vitest reported 2,415 passed / 1 failed.
- The single failing test was a stale source-shape assertion in `refund.service.test.ts` that expected the clinic scope condition inline after production code had correctly moved that decision into `clinicPaymentScope()`. The new payment route runtime tests passed 24/24.
- Updated the matcher to assert the helper's clinic-provider/reference detection and that billing authorization precedes the generic payer fallback. No runtime permission behavior was weakened.
- **Verification pending:** fresh exact-head full CI, including the complete E2E/role/visual/owner/CLI sequence. D1 remains OPEN pending approved staging positive-read/negative-write proof.


## D1/payment hardening follow-up — legacy clinic payment without scope metadata (2026-11-01)

- **Finding:** a legacy payment marked clinic-scoped by `provider=clinic_kaspi`, `merchantScope=clinic`, `refType=appointment` or `refType=crm_invoice`, but missing `meta.clinicId`, could fall through to generic `meta.userId` ownership.
- **Fix in PR #330:** clinic-scoped payment ownership is now evaluated before generic user ownership; missing clinic scope fails closed with 403. Added route-level regression coverage.
- **Status:** pending exact-head CI. No payment or financial database rows were changed.

## D1 follow-up — full clinic write-surface audit (2026-11-01)

- Additional routes found outside the common guard: POST /api/data/dashboards creates organization-scoped dashboards; POST /api/compliance/ai/:id/confirm commits a doctor-confirmed clinical AI action.
- Fix in PR #330: both routes now apply loadClinicAccess and blockClinicWrites; the medical permission check on AI confirmation runs before subscription state is disclosed. Personal session revocation, consent management and medical-file audit logging intentionally remain available.
- Payment boundary: clinic cashier creation/refunds/static confirmation are gated; historical clinic-marked payments without clinicId fail closed; SaaS renewal checkout and externally paid provider settlement remain available.
- Parent 4a808de7 passed Quality Gate, RB-034 and frontend/backend lint but had one obsolete source-contract assertion (2,416 passed / 1 failed), corrected in b96b4d6e. Parent E2E was cancelled after a newer commit superseded it.
- D1 remains OPEN pending full exact-head CI/E2E and approved staging positive-read/negative-write verification. No staging/production database, PHI, migration, live payment or provider callback was touched.
 
## D1 follow-up — clinic-to-dental-laboratory assignment bypass (2026-11-01)

- **Finding:** `POST /api/lab-orders/platform/assign` is mounted in the partner router before clinic-level `blockClinicWrites`. The clinic-originated mutation previously checked only a JWT clinicId and order ownership; it did not require the clinic permission, revalidate clinic membership, enforce branch visibility or check trial expiry.
- **Fix in PR #330:** assignment now requires `appointment.write`, validates membership with `assertClinicOrgAccess`, applies the live subscription write gate (402 `SUBSCRIPTION_EXPIRED`), scopes the source order to assigned branches and rejects inactive laboratories.
- **Preserved partner behavior:** laboratory-owned dashboard reads, status transitions and technician assignment remain available for existing accepted work. These operations must not be frozen merely because the originating clinic's trial expires.
- **Regression coverage:** source-contract tests assert the clinic-side guard and ensure the laboratory work paths stay separate.
- **Status:** exact-head CI and staging proof pending; D1 remains OPEN.

 
## D1 follow-up — medical-laboratory clinic writes (2026-11-01)

- **Finding:** `medicalLabLifecycleRouter` is mounted before the clinic plan middleware. Clinic-originated creation at `POST /orders` and clinic-side status/results/verify/interpretation mutations could persist after subscription expiry.
- **Fix in PR #330:** the create route now derives clinicId only from the active authenticated clinic context, rejects a body-supplied different clinicId and applies the 30-day subscription write check. All clinic-side mutation routes apply the same check after tenant/branch authorization.
- **Partner exception:** an active `organizationType=LABORATORY` context may continue processing existing assigned specimens/results after the originating clinic expires; GET/read routes remain available. This preserves cross-organization workflow completion without permitting new clinic business writes.
- **Verification:** source-contract assertions added; exact-head CI pending. D1 remains OPEN pending approved staging positive-read/negative-write proof.

 
## D10 follow-up — PARTNER-003 and event history reliability (2026-11-01)

- **Event schema finding:** historical dental_lab_order_events migrations/runtime creation declared fromStatus NOT NULL and omitted note, while initial clinic-to-lab assignment writes fromStatus=null plus a note. Partner event insertion previously did not ensure the table before its first write.
- **Fix in PR #330:** introduced one shared runtime reconciler, used by both clinic and partner writers, and an additive forward migration that guarantees note and nullable fromStatus. No live DB migration was run.
- **Acceptance added:** PARTNER-003 tests independent dental-lab organization onboarding, real clinic LabOrder assignment, lab owner dashboard, technician assignment, status transitions through delivered, event history, clinic visibility and denial from a different lab.
- **Remaining D10 gaps:** QC sign-off/remake control, shipping/dispatch, services/pricing, independent invoice/settlement/payout, durable notifications, AI exceptions and full owner/technician policy remain OPEN. PARTNER-003 is a partial slice, not overall D10 closure.


### RB-036 — Dental-lab economics recognized on delivery without commercial settlement
- **Status:** RESOLVED on PR #330 code/test HEAD `de0dffcadf0dca77beaf61cb647729ad849d35b8` — exact-head CI and PARTNER-003 negative E2E passed.
- **Priority:** P1
- **Area:** Partner Finance / wallet and ledger integrity / D10
- **Evidence:** the prior `labOrder.status_changed → delivered` subscriber called `recordDentalLabOrderEconomics`, which wrote a completed `partner_economics` transaction and partner/platform wallet/ledger entries. The clinic-side status route also contained a redundant delivery writer. Both contradicted the canonical rule in `docs/business/DENTVISION_PARTNER_ECONOMICS.md`: commission is earned only on successful commercial settlement.
- **Fix in PR #330:** both delivery-triggered financial writers and the obsolete delivery-only economics helper/test are removed. PARTNER-003 now queries the delivered order's `partner_economics` transaction with attached ledger entries and asserts that no records exist.
- **Verification:** exact-head CI [41387485129](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41387485129) passed; E2E job and PARTNER-003 passed. Quality Gate [41387485180](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41387485180) and RB-034 [41387485168](https://github.com/drtamirlan911-cell/DentVision1/actions/runs/41387485168) passed.
- **Residual D10 work:** keep dental-lab economics disabled until a commercially approved invoice/payment/settlement contract and verified callback/reconciliation path exist. Any future workflow must enforce partner ownership, exact amount, idempotency and clinic/branch scope. RB-036 closes only the premature delivery-recognition defect; D10 remains OPEN/PARTIAL.
- **Historical data:** do not automatically delete, reverse, backfill or mutate existing DENTAL_LAB wallet/ledger rows. Reconcile them read-only against external payment evidence before any separately approved correction.
- **Closure criteria:** satisfied for RB-036 on the exact code/test HEAD above. Approved settlement recognition remains a separate D10 deliverable.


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



## RB-029 — AI Admin external contact identifiers (source merged; operations open)

- PR #347 (`security/rb029-ai-admin-external-id-20261114`) merged this source to main. It encrypts new AiAdminSession external identifiers, adds a clinic/channel-scoped HMAC blind index, and keeps the old plaintext column nullable for staged migration compatibility.
- First-contact legacy migration uses compare-and-set. The bounded backfill command defaults to dry-run, logs counts only, validates encryption round-trips, and requires matching target/environment confirmation for writes; production additionally requires backup/approval confirmation.
- The source is merged but not operationally deployed/cut over. No staging/production database query, migration, backfill, key rotation or backup/restore was run. RB-029 remains OPEN / P0; legacy-worker drain, strict-write cutover, key rotation/reindex, old-key handling, retention/deletion and backup/restore remain open.
- Codex P2 datasource binding is addressed in the candidate: write mode requires Prisma's actual DATABASE_URL to exactly match AI_ADMIN_EXTERNAL_ID_BACKFILL_STAGING_DATABASE_URL or AI_ADMIN_EXTERNAL_ID_BACKFILL_PRODUCTION_DATABASE_URL for the selected target. Missing or mismatched values fail closed; URLs are never logged. Regression coverage includes staging/production mismatch and missing expected URL; focused tests 11/11, backend TypeScript, changed-file ESLint and diff check passed locally. Exact-head GitHub CI, Quality Gate and Codex re-review remain pending.

- 2026-11-14 audit addendum: book_appointment.tool.ts also wrote patientName/patientPhone into AiAdminSession in plaintext. The candidate now stops this duplicate write and extends the guarded backfill to encrypt legacy copies into dedicated ciphertext fields; RB-029 remains open until staging reconciliation.

## Partner settlement permission / finance UI follow-up — 2026-11-22

- Settlement read now requires the active partner's canonical `billing.read`; issuing/reusing a Kaspi invoice requires canonical `billing.manage`. The server returns an explicit `canRequestPayment` capability so a read-only user is not offered a button that will fail with 403.
- Diagnostic center/laboratory Finance tabs use actual settlement records rather than the legacy dashboard fields that the backend does not provide.
- This is source-level correction only. Do not certify it until the current final HEAD has one successful CI run (lint-test including all unit tests, backend lint, frontend lint, E2E), plus Quality Gate and RB-034. Earlier heads with unit-test failures are superseded, not passed.
- Diagnostic center, medical laboratory and dental laboratory remain **PARTIAL**; platform remittance execution, tax invoices/EDS/VAT evidence, refunds/chargebacks, branch-level finance reconciliation, external integrations and operator/staging evidence remain release blockers.

  
## Partner billing checkpoint — 2026-11-22 (candidate PR #352)

- The approved diagnostic-center, medical-laboratory and dental-laboratory monthly branch tariffs now have one code-level price book aligned to `docs/business/DENTVISION_PARTNER_ECONOMICS.md` v1.2.
- The quote primitive enforces activation and minimum billable quantity, validates branch counts and safe KZT totals, and is the source for Finance's persisted per-vertical subscription price snapshots.
- Added unit tests for all published rates, inactive organizations, the one-branch minimum, additional billable branches, invalid counts and numeric overflow. Finance tests assert that persisted minor-unit rule snapshots match the published KZT values.
- **Not closed:** recurring invoice generation, payment-provider collection/callback reconciliation, paid/overdue/failed entitlement transitions, activation/deactivation effective dates, proration/credits, refunds, tax invoices/EDS/VAT, dunning/retries, and independent payout/bank settlement evidence. This quote helper does not bill or collect money.
- **Release classification unchanged:** Diagnostic Center, Medical Laboratory and Dental Laboratory remain PARTIAL; D10 and production readiness remain OPEN/NOT READY until full billing lifecycle, vertical workflows, approved staging evidence, provider/legal acceptance, RB-035 and required release gates pass. No production/staging database, PHI, secrets or payment provider was accessed or changed.


## Partner branch subscription invoice issuance — 2026-11-23 (candidate PR #352)

- Added the immutable partner branch invoice schema/migration and an idempotent issuance service with period overlap protection and canonical price/branch snapshots.
- Added scoped Finance invoice listing for authorized members of their active partner Organization and a platform-finance-only issuance endpoint. Diagnostic centers use the approved diagnostic price; laboratory vertical must be explicitly typed. Unverified/inactive/unpublished partners are rejected; dental laboratories must satisfy existing lifecycle, verification and legal-ready gates.
- The E2E database bootstrap applies the new additive migration. The generated System Map was reconciled for two Finance routes without detected client consumers; billing UI integration remains open.
- **Still OPEN:** recurring invoice scheduling, branch activation/deactivation effective-date history, next-period quantity reconciliation, proration/credits, payment intent/QR creation for the exact invoice, atomic callback settlement and paid/overdue/failed state transitions, subscription entitlement gating, retry/dunning, tax invoices/EDS/VAT, credit notes/refunds, bank settlement evidence and production accounting reconciliation.
- **Release classification unchanged:** diagnostic center, medical laboratory and dental laboratory remain **PARTIAL**; D10 remains **OPEN**. An issued invoice does not establish payment, active paid entitlement or production billing readiness. No staging/production migration, provider operation, wallet movement or main merge was performed. Exact-head CI, Quality Gate, RB-034 and complete E2E are mandatory.


## Partner branch subscription payment settlement — 2026-11-23 (candidate PR #352)

- Added platform checkout for an immutable partner branch invoice using the existing Payment provider abstraction. The request is bound to the exact active Organization and requires scoped billing/finance management; amount, currency, vertical and partner identity are re-derived from the invoice.
- Invoice-specific idempotency and a row lock prevent duplicate pending payments. Successful platform settlement validates the linked Payment ID and immutable amount/currency, marks the invoice paid, updates the PARTNER Subscription period state and records revenue as `PARTNER_BRANCH_SUBSCRIPTION` in the same database transaction.
- Failed/expired callbacks and 24-hour lazy expiry release only the hold belonging to that Payment ID. Refund is explicitly blocked pending a subscription credit-note/period-adjustment workflow.
- **Still OPEN:** scheduled recurring billing, effective branch history, next-period quantity calculation/proration, partner entitlement middleware on every scoped API, billing UI/notifications, dunning and failed-payment recovery, subscription refund/credit-note, VAT/tax invoices/EDS, ledger/accounting exports and bank reconciliation.
- **Provider/release boundary:** this reuses the repository's current platform provider abstraction; the official merchant-issued Kaspi integration contract, live callback verification and production credentials have not been certified. The Vercel preview status is currently an external build-rate limit and is not a source-code pass.
- Diagnostic Center, Medical Laboratory and Dental Laboratory remain **PARTIAL**; D10 and production readiness remain **OPEN / NOT READY**. Exact-head CI/E2E, Quality Gate, RB-034, entitlement/role matrix, staging migration and provider/legal acceptance are still mandatory. No staging/production migration, payment, wallet movement or main merge was performed.


## Academy course deletion and learner-history protection — 2026-11-23 (candidate PR #352)

- Source audit confirmed that lecturer course deletion cascaded through `SchoolEnrollment`, `SchoolAssessmentAttempt` and `SchoolCertificate`, risking loss of student progress, assessment evidence and issued certificates.
- Lecturer deletion now checks all three history relations in a serializable transaction and returns HTTP 409 when any history exists; serialization conflicts also fail closed with 409. The lecturer course list exposes the matching counts; the UI explains why deletion is unavailable and disables the destructive control. Products without learner history require explicit confirmation before deletion.
- `ACADEMY-009` covers a real lecturer context, a persisted enrollment, the 409 response and post-request existence checks for both course and enrollment. The first CI run was cancelled by a subsequent source update before this test completed; only the new exact-head CI can verify it.
- **Still OPEN:** a first-class course archive/close/reopen lifecycle, owner-managed cohorts, attendance, grading/assignment operations, learner purchase/refund history, instructor settlement and complete mobile acceptance. This change is a data-safety correction, not Academy completion. Academy / Student OS remain **PARTIAL / CANDIDATE** pending exact-head CI/E2E and all role, mobile and visual gates. No production/staging database was changed and no main merge was performed.


## 2026-11-23 correction — partner branch billing lifecycle evidence in PR #352

Earlier entries above describe pre-scheduler/pre-payment-UI milestones and are superseded by the source audit of the current PR #352 candidate. The candidate now contains:

- Hourly, idempotent current-month invoice issuance for legally activated Diagnostic Center and explicitly classified Medical/Dental Laboratory organizations.
- In-app invoice-issued notices to members with scoped Billing/Finance permissions.
- Platform Finance invoice issuance and partner-facing invoice list / Kaspi QR initiation.
- Provider-status polling, invoice-bound payment identity and amount/currency checks, atomic payment settlement and distinct PARTNER_BRANCH_SUBSCRIPTION revenue recognition.
- Prospective branch-status events and month-start billable-quantity snapshots. This does not reconstruct history before the baseline.

This is invoice scheduling and payment initiation/settlement support, **not automatic recurring debit**. Remaining release blockers are entitlement enforcement on every partner-scoped API, dunning and automated failed-payment recovery, proration/credits, refunds/credit notes, VAT/tax invoices and EDS, bank reconciliation/accounting exports, live Kaspi merchant and callback acceptance, and approved staging/operator evidence. The three verticals remain PARTIAL; D10 and release remain OPEN / NOT READY.

ACADEMY-010/011 are not resolved: core E2E on ce6347e4 had 259 passed, 5 skipped and 2 failed, with a “Course not found” 404 for protected PUT/DELETE. The old route marker established middleware entry only. The follow-up records async-handler entry and scoped lookup outcome, disables automatic redirects, and preserves the expected 409 and data-integrity assertions. Do not merge PR #352 before fresh exact-head full CI, Quality Gate, RB-034 and every role/mobile/visual gate succeeds.


## 2026-11-23 — Latest PR #352 security and Academy test update

- The partner subscription read route is being hardened to require exact active Organization context (`organizationId` + `organizationOriginalId`) and scoped Billing/Finance permission through the canonical PersonRole permission resolver. E2E tests cover valid partner finance/owner reads and denial of staff without billing permissions, clinic context and cross-organization context. This is candidate code until exact-head CI passes.
- Academy protected update/delete still fail E2E on 404 despite route/handler/course-found/history-conflict markers matching; new response writer instrumentation records the actual status/JSON writer. Keep ACADEMY-010/011 OPEN until 409 is returned and learner course/lesson/enrollment records are proven unchanged.
- On previous SHA b580006, core E2E 259 passed, 5 skipped, 2 failed; backend/frontend lint, full lint/test, Quality Gate, RB-034, Browser UX and Mobile Design succeeded. Role/context and later owner/visual gates were still running when checked. This does not satisfy merge/release gate.
- Partner branch monthly invoicing/QR/payment initiation/settlement is present, not automatic recurring debit. Partner verticals remain PARTIAL; paid-entitlement enforcement across all APIs, dunning, proration, refunds/credit notes, tax/EDS, bank reconciliation and live Kaspi acceptance remain OPEN.



## 2026-11-27 — Reaffirmed partner branch monetization policy (PR #353)

The 2026-11-26 CRM-only / commission-only amendment was an incorrect interpretation and is withdrawn. The active authority is the corrected v1.3 of `docs/business/DENTVISION_PARTNER_ECONOMICS.md`.

- Clinic CRM SaaS remains a distinct recurring subscription.
- Diagnostic / 3D centers pay **₸49,900 per active billable branch / month plus 7%** on eligible settled transactions.
- Medical-analysis laboratories pay **₸19,900 per active billable branch / month plus 6%** on eligible settled transactions.
- Dental laboratories pay **₸29,900 per active billable branch / month plus the case commission** defined by the active volume tiers.
- Marketplace sellers, academies / lecturers, employers and other partner types follow their separately defined economics. Do not invent a branch tariff for a vertical without one.
- PR #353 restores partner branch-subscription invoice issuance, the monthly invoicing cron and in-app finance notifications, the partner Finance UI and Platform Finance visibility. Monthly invoicing is not an automatic recurring debit.
- Branch subscriptions and transaction commissions are separate revenue streams. Commission is earned only on successful settlement; refunds and chargebacks use compensating ledger events.
- Existing invoices, payments, subscription rows and revenue entries remain immutable. No automatic legacy re-pricing, deletion, refund or balance closure is authorized.
- Partner verticals remain PARTIAL until paid-entitlement enforcement, dunning / recovery, proration / credits, refunds / credit notes, VAT / EDS, bank reconciliation, official Kaspi acceptance, payout and full operational lifecycle evidence are complete.

**Release remains NOT READY.** This correction fixes commercial-policy alignment; it does not close staging, privacy, legal, provider, mobile, RB-029, RB-031, RB-033, RB-035 or product-completeness blockers.

## 2026-12-06 — PR #355 candidate update (exact-head verification pending)

- Candidate branch remains feature/medical-lab-role-queues-20261204, PR #355 → main; code checkpoint 9bd4cfd4faf9d9cb1c0f18408beae070f466e2c7.
- Corrected diagnostics operational-vs-finance redaction, updated its route contract, implemented canonical organization-scoped partner invitation authorization with role-family and permission checks, added unit coverage, and fixed Visual Agent read-only/scrolled PNG evidence collection. Release-gate thresholds and protected role boundaries were not loosened.
- CI 47672459789, Quality Gate 47672459791, RB-034 47672460437 were in progress at the last status check. These are not passes; final docs changes also require fresh exact-head checks.
- No blocker is closed by these changes. RB-029, RB-031, RB-033, RB-035, staging/restore, legal/EDS, live Kaspi/provider, full partner economics enforcement and complete vertical/workflow acceptance remain OPEN/PARTIAL as previously recorded.
- Release status: NOT READY. Do not merge #355 until all exact-head required checks and release gates succeed. No production/staging operation or main write was performed.

## 2026-12-06 — PR #355 exact-head correction

- Candidate integration remains PR #355 on feature/medical-lab-role-queues-20261204; code checkpoint before this documentation update: e93b994a73211b4b0b2bf22601dacfbb884a4997.
- CI on 7879b568 failed backend TypeScript compilation due to a duplicated incomplete generic type opener in medicalLab.routes.ts. Corrected in e93b994a; this is the active code checkpoint, not 7879b.
- Result rework from result_ready to processing now revokes active validator assignment rows inside the same order-locked transaction, preserves assignment history, records audit and publishes an event. New contract test verifies it.
- Five earlier inline review threads were verified against current code and resolved. The PR remains unmerged.
- CI 47673668144, Quality Gate 47673668082 and RB-034 47673668133 were in progress on e93b994 at the time of this checkpoint. This docs-only commit changes the head; require all gates again on the exact resulting SHA before merge.
- Preview deployment for e93b994 was building; previous preview READY status belonged to 7879b56. No production deploy.
- npm audit reported inherited dependency findings (root: 28, of which 13 moderate and 15 high; backend: 8, of which 2 moderate and 6 high); this PR changes no dependency manifests/lockfiles. Security debt remains open.
- No release blocker is closed here. RB-029, RB-031, RB-033, RB-035, staging/restore, legal/EDS, live Kaspi, partner settlement and remaining vertical acceptance remain OPEN/PARTIAL. Release NOT READY.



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



## 2026-12-13 — Current PR #364 verification and blocker reconciliation

**Integration state**
- Canonical integration target is PR #364 → `main`; its feature branch is `feat/supplier-delivery-zone-mainline-20261212`.
- PR #355 is merged; `backup/pr355-preserve-20261212` remains preserved. PR #363 and #365 are closed without standalone merges. No extra PR/branch is required.
- The #364 candidate is the only open integration target. Do not merge until the latest exact-head CI and all release gates pass.

**Confirmed current CI defect**
- The login page exposes an email input (`type=email`, `autocomplete=email`), while the E2E helper searched for `autocomplete=username`. The resulting 180-second locator timeouts caused core, Browser UX and Mobile Design failures; the Role/Context stage was cancelled before completion.
- The screenshot evidence showed the expected Email field. The mismatch was in stale test selectors, not a reason to change the login method or loosen security checks.
- Updated six Playwright selector occurrences across five test files to `input[type="email"]`. New code checkpoint was `22558f200fa54dbcfdc449b5b9a3f4efacda15cb`; workflows were in progress before this document update. The new documentation HEAD must receive fresh CI, Quality Gate, RB-034 and Preview checks.
- Previous candidate checks: frontend/backend lint, TypeScript/build and unit suite passed; Quality Gate and RB-034 passed; CI E2E failed. Do not treat these ancestor results as certification of the new head.

**Release blockers remain open**
- RB-029: PHI lifecycle, key management/rotation, legacy medical-history remediation, downstream PHI audit and encrypted backup/restore evidence.
- RB-031: WebKit/CORS/WebSocket acceptance.
- RB-033: branch-protection evidence.
- RB-035: full route × role × tenant × organization × clinic × branch × session × mutation authorization matrix, including negative and revoked-membership cases.
- External acceptance: Kazakhstan legal/EDS review, live payment-provider acceptance, end-to-end collection/refund/settlement, DICOM/PACS/LIS integration, physical Android/device acceptance, staging backup/restore and operational sign-off.

**Partner lifecycle gaps are not closed by intake alone**
- Diagnostic center: direct/public and branch-scoped booking are partial; center-owned encounter/study, signed result, direct payment/refund, customer history and analytics still need acceptance.
- Medical laboratory: a WALK_IN enquiry can convert to a partner-owned order with specimen/QC/validation guards; public discovery/online booking, customer result access, payment/receipt/refund and settlement remain open.
- Dental laboratory: external B2B quote acceptance creates a clinic-/patient-free manufacturing order with scoped production/QC. External practice history, secure CAD/CAM files, dispatch proof, invoice/tax, payment/refund and receivable settlement/payout remain open.
- Supplier: Shop delivery economics remain preview-only; mixed-seller allocation, seller proceeds, DentCash redemption, refunds, returns/disputes and settlement are not certified.
- Academy and employer: full independently acquired payment/entitlement/refund/certificate/payout and hiring lifecycle acceptance remain open.
- Organization-scoped employee permission overrides are implemented in #364, but RB-035 and migration/exact-head verification remain required. An employee override never grants branch membership or assigned-resource access.

**Decision:** release remains **NOT READY**. No release blocker is closed by this documentation update; no production/staging data, PHI, live payments, legal signatures or deployment were changed.



## 2026-12-13 — Google sign-in configuration closure

- **Confirmed UI symptom:** the 2026-12-13 E2E failure screenshot shows no Google sign-in control or divider.
- **Confirmed cause in CI:** the shared component intentionally hides itself when `VITE_GOOGLE_CLIENT_ID` is empty, and the Vite E2E build had no such variable. Both login and signup therefore lost the Google button in that build.
- **CI correction:** `.github/workflows/ci.yml` now reads the public OAuth Client ID from GitHub Actions repository variable `VITE_GOOGLE_CLIENT_ID` and fails before build if it is absent. Commit `9d883159155d5e47ffa5ead55989231ffb5e8bf0`.
- **Open production configuration check:** the Render API service has the backend `GOOGLE_CLIENT_ID` plus a `VITE_GOOGLE_CLIENT_ID` key, but this does not prove the Vercel frontend service has the build-time variable. Vercel production/preview environments must be checked and populated with the same Web OAuth Client ID. The GitHub repository variable must also be configured for CI.
- Do not introduce a dummy ID, OAuth client secret, fake callback or bypass. Backend `/api/auth/google` must keep validating Google's ID token with its configured audience and verified email.
- **Acceptance outstanding:** fresh exact-head CI, visible official Google control on login and signup, authorized real-account sign-in and signup, correct partner workspace creation/context, and Vercel production/Preview origin validation.



## RB-043 — Platform Owner / Super Admin bootstrap identity collision

- **Status: OPEN / P0.** The prior production-startup owner bootstrap could promote an existing configured SUPERADMIN user to PLATFORM_OWNER and delete that user's platform-scoped SUPERADMIN PersonRole assignment. This could silently collapse the two distinct platform identities at the next API startup.
- **Required identity model:** PLATFORM_OWNER is a dedicated governance identity. SUPERADMIN remains a separate day-to-day platform operator identity and the SUPERADMIN role must remain in the application.
- **Candidate remediation in PR #372:** startup can create a dedicated owner only when the configured email is unused and no other owner exists; or reuse an already active PLATFORM_OWNER without a platform-scoped SUPERADMIN binding. Any SUPERADMIN, tenant-role, inactive-user, existing Super Admin binding or competing-owner collision is fail-closed: log a skip and perform no user or role mutation. No Super Admin PersonRole is deleted.
- **Regression coverage:** pure policy tests plus production-script source contract assertions. Dedicated operational procedure is recorded in docs/audits/OWNER_SUPERADMIN_SEPARATION_2026-12-19.md.
- **Acceptance:** inspect Production environment variable names and verify PLATFORM_OWNER_EMAIL and SUPERADMIN_EMAIL identify different accounts without exposing their values; verify owner role and Super Admin role/assignment remain distinct; test positive and negative owner/operator route access; complete controlled login/rollout evidence.
- **Evidence caveat:** source correction in a draft PR is not Production remediation. No Production Render settings, accounts, database rows, secrets or deployment were changed. Keep RB-043 OPEN until controlled rollout validation.
