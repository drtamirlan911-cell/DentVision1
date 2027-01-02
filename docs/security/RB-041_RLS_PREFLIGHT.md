# RB-041 — RLS structural preflight

## Purpose

`npm run db:audit:rls` is a read-only PostgreSQL catalog diagnostic. It does not create roles, change grants, enable RLS, create policies, or read application/business rows.

The inventory now includes:

- Public table and partition metadata, owners and owner-role elevation flags.
- RLS enabled / FORCE RLS state and per-table policy metadata (`USING`, `WITH CHECK`, commands, permissive mode and target roles).
- Effective privileges of the current runtime principal, including `TRUNCATE` (which bypasses row-level filtering).
- Both `current_user` and `session_user`, including elevated attributes and whether the session login can restore an elevated context.
- Effective membership in a table-owner role and membership in any elevated database role.

## Structural preflight blockers

A table fails structural preflight when any of the following is true:

- RLS is disabled, FORCE RLS is disabled, or there is no policy.
- The runtime principal cannot be inspected, is superuser / BYPASSRLS, can create roles/databases or create objects in `public`.
- A changed role context can restore an elevated session login.
- The runtime principal owns the table or is a member of the owner role.
- The runtime role can assume a superuser / BYPASSRLS / role-creation / database-creation role.
- The runtime principal has TRUNCATE privilege on the table.

A privileged migration/table-owner role is not, by itself, a runtime blocker when the application role cannot become that role. The report separates these identities and blocks the application principal if it is the owner, is a member of the owner role, or can assume any elevated role. The preflight is intentionally conservative and does not claim that a policy is semantically correct.

## Critical boundary: no automatic approval

Every table remains marked for manual ownership review. The report always sets:

- `policySemanticsReviewed: false`
- `releaseApproved: false`

A nonzero policy count does not prove tenant isolation. Each policy still requires review against the real ownership graph for clinics, suppliers, diagnostic centers, medical laboratories, dental laboratories, Academy, employers, branches, assigned clinical resources, patient self-access, global support and platform-owner operations.

## Operator usage

Run only in an approved environment with a read-only-capable database principal:

```bash
cd dentvision-backend
npm run db:audit:rls
```

The command reads PostgreSQL system catalogs and effective privilege functions only. Do not paste connection strings into tickets or commit reports containing credentials. Review the resulting JSON as a security artifact; do not attach patient or business-row exports.

## Still not implemented / not authorized by this preflight

- No RLS migration or policy SQL.
- No database role creation or grant changes.
- No change to Render `DATABASE_URL` or migration credentials.
- No production runtime credential rotation.
- No claim that all 206 tables have approved ownership predicates.
- No production RLS enablement.

The next deployment prerequisite remains a sanitized schema-only staging database and a separate restricted runtime role verified against the real route, transaction, worker and webhook paths. Keep RB-041 OPEN / P0 until table-by-table predicate review, positive/negative SQL tests, rollback and staging restore are complete.


## Transaction-local tenant context primitive

`src/lib/tenantRlsContext.ts` adds an explicit transaction boundary for tenant-aware callers:

- `tenantRlsContextFromAuthUser()` accepts the server-hydrated `AuthUser`, not JWT payloads or client headers. It requires a current organization context and rejects guests and `PLATFORM_OWNER`.
- Organization source identifiers are carried separately from the canonical organization id. For supplier organizations, the supplier source id is derived from the verified `organizationOriginalId`; the legacy `supplierId` claim is not used as a source of authority. Supplier-only and lecturer-only legacy contexts must first be upgraded to a currently verified organization membership.
- The selected branch must be present in the server-resolved positive `branchIds` list. Duplicate branch ids are normalized. A role name is never written to a database setting and never acts as an RLS bypass.
- `runTenantScopedTransaction()` opens a short Prisma interactive transaction, installs the context, and passes the transaction client to the callback. Callers with an existing interactive transaction can call `setLocalTenantRlsContext()` once on that transaction before their tenant queries.

The transaction-local PostgreSQL settings are `app.actor_user_id`, `app.organization_id`, `app.organization_original_id`, `app.organization_type`, `app.clinic_id`, `app.supplier_id`, `app.branch_id` and `app.branch_ids`. They are installed with `set_config(..., true)`, equivalent to transaction-local `SET LOCAL`, and reset automatically when the transaction commits or rolls back. The implementation never uses session-level `SET`.

### Integration boundary

This is a context primitive and isolated PostgreSQL smoke test, **not** an automatic request-wide RLS integration. Existing routes and services that call the global Prisma singleton directly remain unwrapped. Background jobs, webhooks, SSE paths, nested transactions and all other database entry points still require explicit migration and tests. Do not enable policies on the basis of this primitive alone.

CI verifies visibility inside the isolated PostgreSQL transaction and verifies that settings do not leak after either commit or rollback on the same pooled connection. The smoke test reads PostgreSQL connection metadata/settings only and does not read tenant/business rows. RB-041 remains OPEN / P0 until every relevant transaction caller is covered, the policy predicates are reviewed table-by-table, and the same negative/positive isolation contract passes on a sanitized staging database with a restricted runtime role.
