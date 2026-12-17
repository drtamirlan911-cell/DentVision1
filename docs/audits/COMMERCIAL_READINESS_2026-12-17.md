# DentVision1 — commercial readiness audit

Audit checkpoint: 2026-12-17  
Repository: `drtamirlan911-cell/DentVision1`  
Audit branch: `audit/commercial-readiness-20261217`  
Base observed during audit: `main` at `c1fd82ac697537e358726b82b05950559dedc6b7`

## Scope and evidence

This checkpoint records verified repository, CI, visual and connected-infrastructure findings. It is not a declaration of release readiness. Production data was not modified.

### Confirmed repository and preservation

- The active project is `drtamirlan911-cell/DentVision1`.
- PR #355, **feat(medical-lab): enforce role-scoped queues and assignments**, is merged into `main` (merged 2026-12-12). It remains part of the mainline history; do not recreate or discard it.
- PR #369 remains a separate open change for diagnostic partner team scope and branch-limited staff access. It must be reviewed and merged independently; the audit branch is not a substitute for it.
- No force-push or production database write was performed.

## Confirmed CI and visual checks

For audit commit `37c254c1ef939db211bccda5567a77ff821eab05`:

- Frontend lint: passed.
- Backend lint: passed.
- Lint/test workflow: passed.
- E2E workflow: passed, including E2E suite, browser entry/auth contract, browser UX coverage, mobile design release gate and role/context design release gate.
- Android unit tests and preview build: passed. Android APK review is explicitly deferred and is not part of this checkpoint's acceptance.
- Mobile/desktop screenshot evidence was generated at 390px, 412px, 1280px and 1920px widths. Screenshots are evidence for follow-up manual review, not proof that every route has been visually accepted.

## Security findings — open release blockers

### P1: database tenant isolation

Read-only inspection of the connected Neon production branch found 206 public tables, zero tables with RLS enabled, zero RLS policies, and zero tables with FORCE RLS. The database role used by the inspected connection has `BYPASSRLS`.

Impact: tenant isolation currently depends on application authorization and query scoping. Database-level RLS is not providing defense in depth. Do not enable RLS globally as a quick fix. Design a staged migration: least-privilege runtime role, transaction-scoped tenant context, explicit per-table policies, and cross-tenant negative tests. Validate against a non-production clone before any production rollout.

### P1: dependency audit

The CI npm audit artifacts for the audit commit reported:

- Frontend/root dependency tree: 29 findings — 1 critical, 14 high, 14 moderate.
- Backend dependency tree: 10 findings — 6 high, 4 moderate.

Notable direct/high-risk packages include Vite (critical advisory in the root tree), DOMPurify, Happy DOM, React Router, Multer and Nodemailer. Several transitive packages are also affected. This requires a package-by-package upgrade plan and regression testing; do not run a blind major-version audit fix.

### P1: production hosting and deployment

Observed connected infrastructure:

- Vercel team plan is Hobby. This is not an acceptable plan for a commercial production workload under Vercel's plan restrictions; move to a suitable commercial plan or hosting provider before launch.
- The Vercel project has SSO protection on its Vercel-managed domain. Public partner/clinic access has not been demonstrated.
- The Vercel production deployment observed during the audit did not match the latest `main` commit.
- Render backend runs on a free service plan; the active service's health-check configuration did not match the `/api/health` path declared in repository configuration.
- Render service configuration and `render.yaml` are not fully aligned.

No paid plan, SSO, deployment, DNS, or Render/Neon settings were changed.

### P1: Neon recovery posture

Read-only inspection found no configured snapshot schedule and no listed snapshots; configured restore history was six hours. The production branch is not protected and IP allowlisting is not configured. Establish and test a documented backup/restore and access-control policy before commercial release. Do not use production medical data for ad hoc staging.

## Runtime and Android code changes on the audit branch

- Token invalidation now awaits durable session clearing before the OkHttp authenticator returns.
- Guest session persistence exposes awaitable save/clear operations; guest conversion and workspace refresh call sites await persistence.
- Added persistence tests that verify removal is durable before the operation returns.
- Android build configuration targets API 36 and uses an Android Gradle Plugin version compatible with that target.
- CI passed for Android unit tests and preview build. Device-level acceptance and Play release signing remain out of scope.

## Remaining work / release gate

1. Create a compliant, isolated non-production environment and verify backup/restore.
2. Design and test tenant RLS with a least-privilege runtime DB role.
3. Remediate dependency advisories, prioritizing critical/high findings; rerun all suites.
4. Reconcile Render configuration, health checks, plan and deploy lifecycle.
5. Resolve Vercel commercial plan, public domain and SSO strategy; deploy the reviewed mainline commit.
6. Complete role × resource × action matrix and verify UI/API/database consistency for owner, superadmin, clinic, diagnostic centre, dental/medical labs, supplier, academy, lecturer, employer and personal roles.
7. Continue partner workspace end-to-end review and verify PR #369 separately.
8. Manually inspect screenshot evidence and test critical workflows with non-production accounts.
9. Verify all routes, notifications, document access, audit logging, data retention and recovery paths.
10. Perform final release acceptance only after all P0/P1 items are closed.

## Release status

**NOT READY FOR COMMERCIAL RELEASE.** The confirmed database isolation, dependency, hosting and recovery findings are release blockers. CI success is necessary but does not override these findings.
