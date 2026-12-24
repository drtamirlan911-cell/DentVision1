# DentVision backend database reset runbook

## Scope and consequence

The legacy `prisma/seed.ts` entrypoint is a **destructive full reset**, not an additive seed. It calls `wipeApplicationData()`, which truncates application tables with `CASCADE` before creating the disposable demo users, clinic and patients. The operation removes business data, including users, clinics, patient records, orders, supplier/catalogue data, financial records, documents and audit history.

The same guarded entrypoint is used by all of these commands:

- `npm run db:reset`
- `npm run db:seed` (legacy alias; equally destructive)
- `npx prisma db seed`

## Mandatory safety gates

The entrypoint denies the operation unless all conditions are true:

1. `NODE_ENV` is exactly `development` or `test` (case-insensitive).
2. `DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET` exactly equals `I_UNDERSTAND_THIS_WIPES_ALL_DENTVISION_DATA`.
3. `DATABASE_URL` must be a valid PostgreSQL URL whose host is exactly `localhost`, `127.0.0.1` or `::1`. This is enforced before PrismaClient is constructed; remote hosts (including Neon/Render/cloud PostgreSQL) are rejected.

`NODE_ENV=production` is an unconditional deny, even when the confirmation value is present. Unset, `staging`, `preview`, `ci` and all other environment values are also denied. There is no production bypass.

## Approved local development example

From the `dentvision-backend` directory, after verifying the target database:

```bash
NODE_ENV=development \
DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET=I_UNDERSTAND_THIS_WIPES_ALL_DENTVISION_DATA \
npm run db:reset
```

PowerShell:

```powershell
$env:NODE_ENV = "development"
$env:DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET = "I_UNDERSTAND_THIS_WIPES_ALL_DENTVISION_DATA"
npm run db:reset
Remove-Item Env:DENTVISION_ALLOW_DESTRUCTIVE_DB_RESET
```

For an automated test database, use `NODE_ENV=test` and set the same explicit confirmation in that test process only.

## Operational rules

- Never copy a production `DATABASE_URL` into a local shell or test job.
- Never run this command against shared staging or production data.
- Do not weaken the production deny or use a confirmation token as a substitute for checking the database target.
- Prefer focused, non-destructive fixture setup and teardown for E2E tests. Do not use this full reset as routine test cleanup.
- A failed or interrupted reset must be treated as an incomplete disposable database. Recreate that local/test database before re-running tests.

The loopback restriction is a defense-in-depth boundary, not proof that a local port-forward is safe. Never tunnel a production database to localhost for this command. This guard does not replace database-level least privilege, isolated environments, backups or protected deployment controls.
