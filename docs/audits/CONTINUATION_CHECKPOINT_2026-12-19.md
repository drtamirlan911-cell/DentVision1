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
