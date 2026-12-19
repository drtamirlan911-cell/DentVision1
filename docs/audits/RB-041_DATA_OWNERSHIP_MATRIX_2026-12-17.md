# RB-041 — database tenant-ownership inventory and safe RLS rollout

**Checkpoint:** 2026-12-17  
**Repository candidate:** PR #370, branch `audit/commercial-readiness-20261217`  
**Database:** Neon project `DentVision-DB`, branch `production`, database `neondb`  
**Decision:** RB-041 remains **OPEN / P0**. No RLS policy or production schema change was applied.

## 1. Verified catalog facts

Read-only inspection of PostgreSQL system catalogs on the Neon production branch returned:

| Measure | Observed |
|---|---:|
| Public ordinary / partitioned tables | 206 |
| Tables with RLS enabled | 0 |
| Tables with FORCE RLS | 0 |
| Public RLS policies | 0 |
| Distinct table-owner roles | 1 |
| Public tables owned by `neondb_owner` | 206 |
| Tables containing broad scope-key-name candidates | 151 |
| Tables with at least one foreign key | 156 |
| Tables with no foreign key (excluding `_prisma_migrations`) | 49 |
| Tables with no broad scope-key-name candidate | 55 |

The 151 candidate count is deliberately broad: it includes `userId`, `patientId`, `scope`, `owner`, and other columns that are **not automatically tenant keys**. Key-family counts overlap and must not be added together: clinic-like columns occur on 48 tables, branch-like columns on 19, organization-like on 9, supplier-like on 10, diagnostic-center-like on 11, laboratory-like on 19, polymorphic scope-like on 13, patient-child-like on 18, and user-like on 49.

Every table is currently owned by `neondb_owner`. A read-only Neon inspection connection reported `current_user = session_user = neondb_owner`, `rolbypassrls = true`, `rolsuper = false`, `rolcreaterole = true`, and `rolcreatedb = true`. This establishes the privileges of the **catalog inspection connection only**; it does not establish the principal used by the running Render API.

No patient, clinic, partner, payment, or other business-table row was selected. These observations came from `pg_class`, `pg_roles`, `pg_constraint`, `pg_attribute`, `information_schema`, and `pg_policies`.

## 2. Runtime connection — unresolved

Render service metadata confirms:

- Service: `dentvision-api`
- Configured Git branch: `main`
- Auto-deploy: enabled on commits
- Runtime environment contains a `DATABASE_URL` key; its value is intentionally not exposed by the environment-variable metadata API.
- The configured startup command runs `prisma migrate deploy` before launching the API, and the Prisma datasource currently uses `DATABASE_URL`.

Therefore the production runtime database principal cannot be inferred from the Neon catalog session. The new read-only inventory command can report the principal directly when run in the Render service environment:

```bash
cd dentvision-backend
npm run db:audit:rls
```

The report includes `current_user`, `session_user`, `rolsuper`, `rolbypassrls`, `rolcreaterole`, and `rolcreatedb`, and does not print the connection URL. Run it through the Render Shell after the code containing this command has been deployed. Until that evidence exists, RB-041 must not claim that the Render API itself connects as `neondb_owner`.

## 3. Inventory tool delivered in PR #370

Added:

- `dentvision-backend/src/scripts/rlsInventory.ts` — catalog-only query for every public table, columns, table owner, RLS flags, policy count, and foreign-key edges.
- `dentvision-backend/src/scripts/rlsInventory.test.ts` — unit coverage for direct tenant-key candidates, polymorphic owner scope, user-owned records, patient child records, inherited scope, and tables with no scope metadata.
- `dentvision-backend/package.json` — `db:audit:rls` script.

All generated table rows are marked `reviewRequired: true`. The classifier intentionally distinguishes organization/clinic/partner/branch candidates from user-owned, patient-child, polymorphic, inherited, and unknown tables. It does not generate SQL predicates or enable RLS. The script reads PostgreSQL catalogs only.

## 4. Why a blanket RLS migration is unsafe

DentVision has several independent security dimensions:

1. **Platform and user identity:** platform support, SUPERADMIN, PLATFORM_OWNER, patient portal users, service identities, and ordinary staff are not interchangeable.
2. **Organization / vertical:** clinic, supplier, diagnostic center, medical laboratory, dental laboratory, Academy, employer, and other workspaces use different owner models. Some IDs have legacy aliases distinct from canonical Organization IDs.
3. **Branch membership:** organization-wide access, explicit branch assignment, active membership, archived branch state, and legacy nullable branch links have distinct semantics.
4. **Assigned resources:** patient, referral, specimen, diagnostic study, dental case, order, and other assigned-resource rules can be narrower than organization membership.
5. **Personal data:** `userId` may indicate a person's own account data, not tenant ownership. `patientId` often denotes a child resource whose effective scope must be inherited through its parent.
6. **Polymorphic ownership:** columns such as `ownerType/ownerId` or `scopeType/scopeId` require discriminator-aware policies. An ID alone is insufficient.
7. **Shared/public catalog data:** public catalogues, reference codes, platform configuration, and shared content cannot be assigned a blanket tenant filter without changing product behavior.

A policy that simply checks `clinicId = current_setting(...)` will be incorrect for other verticals, global roles, shared catalogues, legacy alias rows, patient self-access, and child resources. Enabling RLS without moving the application away from a table-owner / BYPASSRLS connection can also create a false sense of protection because those privileges bypass ordinary RLS enforcement.

## 5. Required implementation sequence

### Phase A — establish safe runtime and migration principals

1. Run `npm run db:audit:rls` in the deployed Render API environment and record the exact runtime principal/attributes without exposing credentials.
2. Keep the current owner/migration connection separate from the API runtime connection. Add a dedicated `MIGRATION_DATABASE_URL` (or an equivalent direct migration URL) for Prisma migration execution. Keep `DATABASE_URL` for the application runtime.
3. Create a dedicated non-owner, non-superuser, `NOBYPASSRLS`, `NOCREATEROLE`, `NOCREATEDB` runtime role. Grant only the schema, table, sequence, and function privileges needed by the application. Table ownership must remain with the migration/owner role.
4. Verify runtime role attributes, grants, default privileges, prepared statements, transaction pooling, connection recycling, startup migrations, health checks, background jobs, and rollback on a sanitized staging branch.
5. Do not rotate or replace the live Render `DATABASE_URL` until the new runtime principal passes the full compatibility suite and a controlled deploy has a verified rollback.

### Phase B — make trusted request context transaction-local

1. Resolve canonical user, organization, vertical, active branch set, assigned resource, and platform privilege from the existing server-side IAM path. Do not trust client-supplied tenant IDs as an authority source.
2. Propagate the resolved context through a request-scoped transaction boundary. Set all RLS context with transaction-local settings (for example, `set_config(..., true)`) in the same transaction as the protected query. Never use persistent session-level `SET` on pooled connections.
3. Ensure the design composes with existing interactive transactions, Prisma middleware/extensions, background jobs, webhooks, guest sessions, OAuth callback handling, patient portal links, and raw SQL paths. A nested transaction must not silently drop context.
4. Keep the API authorization layer in place. RLS is a second enforcement boundary, not a replacement for role/permission checks, branch membership validation, consent, or resource assignment.

### Phase C — approve per-table ownership policies

1. Review and sign off the complete 206-table manifest. Every table must be categorized as direct tenant-owned, polymorphic tenant-owned, inherited child, user-owned, patient-owned, shared/public, platform-only, operational queue, or excluded with a written reason.
2. For every tenant-owned table, document the authoritative parent relation, canonical ownership key, legacy alias behavior, branch behavior, SELECT/INSERT/UPDATE/DELETE semantics, platform support path, and expected background-worker access.
3. For child tables, write explicit parent joins or a safe non-recursive helper; do not infer a patient's or laboratory's tenant from a user ID alone.
4. Add separate positive and negative SQL tests for every vertical and data class, including missing context, mismatched organization, mismatched branch, inactive membership, deleted/archived tenant, revoked assignment, and cross-tenant direct SQL attempts.
5. Use table-specific `USING` and `WITH CHECK` policies. Keep platform/global operations explicit and audited; do not grant the normal app role blanket bypass privileges.

### Phase D — phased rollout

1. Apply and test the first small table group on sanitized staging only.
2. Verify SELECT and all write paths, including nested writes, bulk operations, transactions, migrations, and background jobs.
3. Compare results against existing API RBAC behavior. Test both allowed and denied cases.
4. Roll out by vertical in small batches with monitoring and rollback.
5. Repeat for all table groups. Keep the release blocked while any tenant-bearing or sensitive table remains unclassified or untested.

## 6. Acceptance criteria for closing RB-041

- Runtime identity evidence from the running Render service proves a non-owner role with `rolbypassrls=false`, `rolsuper=false`, and no role/database creation privileges.
- Prisma migrations run through the separate owner/migration connection; application requests use the restricted runtime connection.
- All 206 public tables have signed ownership classification; no unknown table is treated as global by default.
- Every tenant-owned and inherited child table has a reviewed table-specific policy with both read and write checks.
- Automated direct-SQL and API tenant-crossing tests pass for all verticals, branches, assignments, self-service, platform roles, and background jobs.
- Staging restore, rollback, monitoring and production verification evidence exist.
- Production RLS is enabled only after the above checks pass. No blanket enablement.

**Current disposition:** inventory tooling and first-pass catalog evidence are in PR #370. Runtime role verification, ownership sign-off, context propagation, role split, per-table policies, negative SQL tests, staging rehearsal and controlled rollout remain open. **RB-041 remains OPEN / P0.**
