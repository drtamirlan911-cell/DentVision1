# DentVision1 continuation checkpoint — 2026-12-19

## Repository and preservation

- Canonical repository: `drtamirlan911-cell/DentVision1`.
- `main` baseline remains `c1fd82ac697537e358726b82b05950559dedc6b7`; no write was made to it. Its protection is currently disabled (`protected=false`, required-check enforcement off): release governance blocker RB-033 remains open.
- PR #355 is closed and merged (`f8820e5802d31c67df52327965a853a1cf96d087`, merged 2026-12-12). The preservation ref was independently verified: `backup/pr355-preserve-20261212` -> `d2a00476834f6e45bd1cdcd8a4f5b8ac8ef3297b`. Do not rewrite/delete this ref or replay #355.
- PR #369 remains open on `fix/diagnostic-workspace-team-scope-20261216`, HEAD `629df68e3f3cc964cbde709d09363641b8e0cfbf`.
- PR #370 remains open on `audit/commercial-readiness-20261217`, HEAD `f32bb1a1b89c005b138b3c9649476aab3f4ca459`.
- #369 and #370 diverge from `4403ae7b5213f6b859a16c18dcc1fea383ad25f2`: #369 has 8 commits absent from #370; #370 has 152 commits absent from #369. Do not merge one PR wholesale into the other or force-update either branch.
- A local workstation's uncommitted files cannot be inspected through GitHub APIs. Dirty/clean local status therefore remains UNVERIFIED.

## New corrective slice

- Working branch: `audit/commercial-readiness-20261219`, created from exact #370 HEAD `f32bb1a1b89c005b138b3c9649476aab3f4ca459`.
- Code commit: `9eb21c7bce8118210f33a2cfb219978003acacd4`.
- Draft stacked PR: #372 -> `audit/commercial-readiness-20261217`; it does not target `main`.
- `src/pages/diagnostics/DiagnosticsLayout.tsx`: title and nav stay stacked until desktop width; nav items wrap rather than overflow horizontally. This addresses the exact 820px viewport defect.
- `src/layouts/IntelligenceLayout.tsx`: compact mobile header no longer duplicates the DentCash chip; the wallet remains available from Profile.
- `e2e/tests/visual-agent.spec.ts`: captures and asserts visible header controls remain inside viewport bounds. This is a direct negative regression gate; document scroll width alone is insufficient.
- `src/test/setup.ts`: disables the Web Animations API only under Vitest/happy-dom, so Framer Motion uses its JS driver and cancellation during component teardown does not create unhandled rejected animation promises. Production/browser animation behavior is not altered.
- Roles and permission registries were not changed. `PLATFORM_OWNER`, `SUPERADMIN`, organization owner, and branch-scoped roles retain their existing distinction.

## Exact CI evidence from #369 HEAD

Run `50369492876` on #369 HEAD `629df68e3f3cc964cbde709d09363641b8e0cfbf`:
- frontend lint, backend lint, lint-test, Quality Gate and focused-context: SUCCESS.
- E2E: FAILURE. Visual Agent failed five journeys at tablet width 820px: header controls were beyond the viewport for Owner, Admin, Doctor, Assistant and Clinic Lab Tech. The latest failed screenshot/evidence artifact was `17264292840`.
- Dependency-lock-refresh: FAILURE after 4,950 tests passed across 466 files. Vitest reported 9 unhandled `AbortError: The animation was canceled` rejections from happy-dom Web Animations / motion-dom cancellation. The setup correction above targets this test-environment fault.
- In the same ephemeral dependency job, npm audit reported zero findings in both workspaces after candidate updates; however, because the unit step failed, the job did not commit the dependency/lockfile changes. This is NOT proof that committed lockfiles are clean.
- The dependency job on #369 contains a temporary branch-specific workflow that can commit/push lockfile updates only after successful checks. It was not copied into the new integration branch.

## Release blockers that remain OPEN

- P0 / RB-035: complete role × route × organization × clinic × branch × assignment × session × mutation matrix, with direct API and negative cross-tenant tests.
- P0 / RB-041: database-level tenant isolation. Prior catalog audit recorded 206 public tables, 0 RLS-enabled tables and 0 public RLS policies. This establishes a missing DB enforcement layer, not an exploit by itself. Do not bulk-enable RLS. Requires table ownership matrix, sanitized staging, least-privilege API role, table-specific USING/WITH CHECK policies, cross-tenant SQL/API regression tests and rollback.
- P0 / RB-029: PHI key lifecycle, retention/deletion, encrypted backup and restore proof.
- P1 / RB-042: committed-lockfile dependency advisories. Candidate lockfile refresh is not committed or verified on this branch.
- P1 / RB-033: protect `main`, require checks/review, block force-push and branch deletion.
- Other open acceptance: WebKit/CORS/WebSocket (RB-031), staging restore, Kazakhstan legal/EDS, payment/Kaspi/webhook and fiscal/tax reconciliation, DICOM/PACS/LIS, physical Android validation, full clinic/partner financial and operational lifecycles, manual UX/UI acceptance.

## Safety and next steps

No production or staging data, PHI, live payments, credentials, secrets, schema, migrations, user roles, deployment configuration or main branch were accessed/changed. All Git writes were limited to the new feature branch and its stacked PR.

Next:
1. Run and inspect complete CI/E2E/Quality Gate on the exact #372 head; do not carry forward ancestor results.
2. Confirm the visual agent reports no off-screen controls at tablet and mobile breakpoints.
3. Confirm unit tests no longer emit unhandled animation rejections under the supported dependency set.
4. Remediate dependency lockfiles in a controlled, separately verifiable commit; preserve Prisma compatibility and avoid unsafe major-version downgrades.
5. Reconcile the 8 #369-only commits with the #370 audit line by reviewing each changed file and preserving both lines, then create a fresh consolidated candidate. Do not merge either branch into `main`.
6. Continue P0 authorization and database isolation work only against sanitized staging with a confirmed least-privilege runtime identity.

**Release decision: NOT READY.** PR #372 is a corrective draft, not a release approval.

## Integration trigger note

PR #372 now targets `main` as a draft replacement candidate for #370. This follow-up documentation commit triggers the repository CI workflow configured for pull requests into `main`; it does not merge or change `main`.


## Additional authorization hardening — 2026-12-19

- Review found a latent fail-open case in `requireMinRole('PLATFORM_OWNER')`: `PLATFORM_OWNER` is intentionally absent from the clinic role hierarchy, but the helper previously converted a missing required rank to `0`. For any authenticated non-platform role this made the comparison pass. Whether any active route invokes this exact minimum-role value still requires call-site inventory; the helper-level bypass itself was deterministic.
- Fixed in commit `75644798c12932c6414eac660d67d3cd4ca72d95`: the PLATFORM_OWNER minimum is now exact-match only; all other identities, including SUPERADMIN, OWNER, ADMIN, MANAGER, DOCTOR and ASSISTANT, receive 403. Added parameterized regression coverage for those six roles while preserving the explicit PLATFORM_OWNER success test.
- This does not grant or remove ordinary organization-owner rights and does not alter the existing separation between PLATFORM_OWNER and SUPERADMIN. Treat the authorization helper review as hardened in this branch; finish searching all call sites and test the real route boundaries before closing RB-035.


## Exact-head CI update — 2026-12-19, HEAD `d68aaccee951969c760659b18f4db883595d56b3`

- Frontend lint: SUCCESS.
- Backend TypeScript/lint: SUCCESS.
- Lint-test pipeline through project-index validation, Prisma generation, production build, root typecheck, command-center audit, backend dependency installation, committed-lockfile audit report generation and system-map validation: SUCCESS.
- Full unit test suite: SUCCESS (job completed successfully).
- Quality Gate: SUCCESS (run `50437844247`).
- RB-034 focused context diagnostic: SUCCESS (run `50437844234`).
- Android preview build and Android unit tests: SUCCESS (run `50437844214`).
- E2E: core suite SUCCESS; browser entry/auth SUCCESS; browser UX SUCCESS; mobile design gate SUCCESS; mobile evidence artifact uploaded. The serial release gate is still running through Role & Context, Visual Agent, Business Owner, Organization Owner, CLI smoke and final evidence steps. Do not report the entire E2E workflow as passed yet.
- Vercel Preview deployment `dpl_GDW2spWyJgENEVX9hDQbjFn4WqvB` is READY for exact HEAD. Root, `/login` and `/diagnostics` return HTTP 200 and the expected SPA shell. This is an HTTP/route smoke check, not authenticated visual acceptance.
- Neon project `DentVision-DB` currently exposes only the default `production` branch; no isolated staging branch was found. Do not use the production branch for RLS experiments. RB-041 needs an approved sanitized staging/branch strategy before any DDL or runtime-role changes.
- Final CI state at checkpoint: overall CI still IN PROGRESS only because the remaining E2E serial gates are running. Quality, RB-034, Android and lint/unit jobs have passed.



## 2026-12-19 — Platform Owner / Super Admin startup separation

- Candidate branch: audit/commercial-readiness-20261219, PR #372; main remains unchanged.
- Found a privileged startup mutation: the former production owner bootstrap accepted an existing SUPERADMIN user, changed User.role to PLATFORM_OWNER, and deleted that user's platform-scoped SUPERADMIN PersonRole assignment.
- Corrected the owner bootstrap to create a new dedicated owner only when no matching user or competing owner exists; it may reuse only an active PLATFORM_OWNER that has no platform-scoped SUPERADMIN PersonRole.
- Existing SUPERADMIN and all other existing account roles are now conflict cases. The bootstrap emits an explicit skip and performs no account or role mutation. It does not reactivate disabled users and does not delete Super Admin assignments.
- Added a pure fail-closed bootstrap decision policy and regression tests for new creation, dedicated-owner reuse, SUPERADMIN collision, tenant-role collision, inactive owner, existing Super Admin binding, and competing owner. Added a source-contract assertion that the production script contains no User role update or PersonRole deletion.
- Added docs/audits/OWNER_SUPERADMIN_SEPARATION_2026-12-19.md with the identity model, environment contract, rollout requirements and acceptance evidence.
- This is candidate code only. Render Production environment variable names/values, owner identity, existing platform role assignments and actual production startup behavior have not been read or changed.
- Do not close RB-043 until Production is confirmed to use distinct owner and Super Admin accounts, both access boundaries are verified, and exact-head CI/E2E passes.
- Release remains NOT READY. Preserve PR #355 recovery ref backup/pr355-preserve-20261212 and do not write to main.



### Reciprocal Super Admin bootstrap and role preservation

- Reviewed the paired bootstrap-production-superadmin script. It already exits before role upsert when the configured account is a PLATFORM_OWNER; it does not convert or attach the Super Admin platform role to the owner.
- Extended the new policy contract test to protect both bootstrap directions, assert conflict handling precedes owner account/role writes, and verify seed-permissions continues to create the SUPERADMIN system role with ALL_PERMISSIONS.
- The SUPERADMIN role remains present and independent. This is source-level regression protection only; the test has not yet been run on the latest combined candidate HEAD.


## 2026-12-19 — Partner access and diagnostic cashier integrity

- Candidate branch: `audit/commercial-readiness-20261219`, PR #372; latest work is kept off `main`. PR #355 recovery ref remains untouched.
- Added explicit live `BranchMember` joins to the medical-lab branch resolver and diagnostic-center booking access resolver. A JWT branch claim remains a selected context, not the sole authority.
- Important qualification after reviewing `middleware/auth.ts`: the shared authentication middleware already reloads active `Person.branchMemberships` and rejects stale branch claims for non-org-manager roles. The service-level joins are defense-in-depth, not evidence that the middleware had an exploitable bypass.
- Added E2E regression paths for medical-lab technician and diagnostic-center branch-manager sessions: disable the active branch membership, verify the already-issued token is denied, restore membership, and verify the same token works again.
- Hardened diagnostic partner cashier writes: updates now run in a transaction with `auditFromReq`; referral updates include the target `centerId` / `labId` and `paid=false` in the database predicate, making the transition single-winner and idempotent. Laboratory cashier responses now use the partner redaction projection.
- Cashier responses now treat `patients.read` independently from billing permissions. Patient identity is removed when that separate permission is absent.
- Diagnostic cashier amounts now pass through `parseTengeToMinor` and are written as exact decimal strings. Values with more than two decimal places fail before mutation or audit creation.
- Settlement generation now parses persisted Referral Decimal amounts directly into minor units; no Number multiplication is used to derive the gross amount. Added unit tests for decimal-to-tiyn conversion and rejection of sub-tiyn values.
- Added contract and E2E coverage for cashier transaction audit, duplicate-payment conflict, PHI projection, and invalid sub-tiyn input. Exact-head CI is required before treating these tests as passed.
- No production settings, database rows, PHI, provider payments, or deployments were changed. Android APK/device acceptance remains deferred by request. Release remains NOT READY.


## 2026-12-19 — Partner billing permission enforcement

- Found and removed a role-title authorization shortcut in diagnostic partner billing: a laboratory manager title could pass a cashier guard even though the canonical `MEDICAL_LAB_MANAGER` role carries `billing.read`, not `billing.manage`.
- `canManagePartnerBilling` now delegates to the same scoped `billing.manage` permission gate used by other partner actions.
- Extended the shared IAM resolver with a scoped helper for active, unexpired organization-level personal overrides. Partner rights remain based on the canonical partner role registry; explicit personal `ALLOW` can add a scoped right, while `DENY` wins over inherited grants and `ALLOW` using the same action hierarchy as the core permission resolver.
- Diagnostic-center access continues through its dedicated active-context resolver, which already applies its effective per-person permissions.
- Added unit coverage for scoped override loading, ALLOW, DENY, and DENY-over-ALLOW precedence; route-contract checks that cashier authorization no longer uses job-title suffixes; role coverage proving Medical Lab Manager cannot collect payments by title alone.
- Added a full E2E finance-gate scenario: medical-lab manager receives 403 without billing.manage; explicit ALLOW lets the request reach the referral lookup (404 for the deliberately absent ID); switching the same override to DENY restores 403; the temporary override is deleted in `finally`; Medical Lab Finance role passes the authorization gate (404 for the absent ID).
- These tests are candidate evidence only until exact-HEAD CI/E2E completes. RB-035 remains OPEN; the full route/role/tenant/branch/session authorization matrix is not yet certified. Release remains NOT READY.


## 2026-12-19 — Shared diagnostic cashier scope regression coverage

- The shared `/referrals/:id/mark-paid` handler serves three workspace types. It now distinguishes the exact active context instead of applying one partner policy to every caller:
  - diagnostic center: active center access must include `diagnostics.read` and `billing.manage`;
  - laboratory: exact active laboratory context plus canonical partner `billing.manage`, including scoped personal ALLOW/DENY;
  - clinic: active clinic access plus clinic-scoped `diagnostics.read` and `billing.manage`.
- The compare-and-set inside the payment transaction always includes the originally resolved `clinicId`, plus the matching `centerId` / `labId` where applicable. The payment cannot be committed against a referral whose ownership scope changed after authorization.
- Non-SUPERADMIN responses are now projected through explicit clinic/partner permissions. Billing-only access does not implicitly grant `medical.read`, `patients.read`, or `files.read`.
- Added a dedicated clinic-only E2E regression: a synthetic referral with no center/lab is created in E2E Clinic A, clinic owner collects the exact decimal amount, persisted scope/payment and single audit record are checked, duplicate collection must return 409, then the fixture referral and its audit rows are deleted in `finally`.
- This complements the partner cashier E2E scenarios and guards against breaking clinic cashiers while hardening partner permissions. Exact-head CI remains required. RB-035 and release readiness remain OPEN / NOT READY.


### Clinic-only versus partner-owned referral payment boundary

- Refined the shared `mark-paid` handler further: a Clinic actor can use the clinic-specific `diagnostics.read` + `billing.manage` path only when the referral is clinic-only (both `centerId` and `labId` are null). Once assigned to a diagnostic center or laboratory, only the matching partner's active context may record the partner payment (apart from Super Admin governance).
- Added an E2E negative assertion to the diagnostic-center lifecycle: the originating clinic owner receives 403 when trying to mark a partner-assigned referral paid.
- Added a separate clinic-only E2E payment scenario to prove the regular clinic cashier path still works: exact amount, audit count, duplicate-payment 409, persisted clinic ownership and fixture cleanup.
- This keeps clinic cash operations intact while maintaining partner ownership after referral handoff. All scenarios await exact-HEAD CI; RB-035 remains OPEN and release remains NOT READY.


- Tightened the clinic-only payment branch one step further: `isActiveClinicContext(req.user, clinicId)` must match the exact originating clinic. General membership in a second clinic is not sufficient to collect from a token scoped to another workspace. The E2E cashier scenario now explicitly discovers and switches into E2E Clinic A, then asserts `organizationType=CLINIC` and the exact `clinicId` claim before exercising payment.
- The paired clinic E2E uses that same validated active clinic token to prove a clinic cannot pay a referral already assigned to the diagnostic center; the partner must use its own active workspace.


### Settlement payment privacy, audit idempotency and tenant-isolation E2E

- Added explicit domain error codes to settlement payment service failures and a client-safe mapper. Known business states preserve their 400/404/409 responses; unknown Kaspi/provider/database failures return one generic 500 message. Raw exception messages are never serialized.
- Added settlement invoice request audit idempotency: a deterministic audit key is reserved in the same transaction as `auditFromReq`; a repeated/concurrent request cannot append a second `diagnostics.settlement.payment.requested` event. A non-unique DB/audit failure is not swallowed.
- Added a partner tenant-isolation E2E with synthetic CENTER and LAB settlement rows. A diagnostic-center owner sees only their own settlement, cannot widen query scope via ownerType/ownerId, and receives concealed 404 when attempting to issue a Kaspi payment link for another lab's settlement. Test asserts no Payment or payment-idempotency row is created on the rejected cross-tenant request; both synthetic settlements and any test keys are cleaned in `finally`.
- The E2E never invokes Kaspi for either valid or invalid settlement payment: the foreign-owner check occurs before `paySettlement`. Provider operations remain outside this test.
- Exact-HEAD CI/E2E is still the acceptance gate; RB-035 remains open and release remains NOT READY.
