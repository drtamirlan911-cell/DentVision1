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
