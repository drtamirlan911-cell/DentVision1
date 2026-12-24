import { PrismaClient } from '@prisma/client';
import { runTenantScopedTransaction } from '../lib/tenantRlsContext.js';
import type { AuthUser } from '../types/index.js';

type ContextRow = {
  backendPid: number;
  actorUserId: string | null;
  organizationId: string | null;
  organizationOriginalId: string | null;
  organizationType: string | null;
  clinicId: string | null;
  supplierId: string | null;
  branchId: string | null;
  branchIds: string | null;
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function readConnectionContext(client: PrismaClient): Promise<ContextRow> {
  const [row] = await client.$queryRaw<ContextRow[]> `
    SELECT
      pg_backend_pid() AS "backendPid",
      current_setting('app.actor_user_id', true) AS "actorUserId",
      current_setting('app.organization_id', true) AS "organizationId",
      current_setting('app.organization_original_id', true) AS "organizationOriginalId",
      current_setting('app.organization_type', true) AS "organizationType",
      current_setting('app.clinic_id', true) AS "clinicId",
      current_setting('app.supplier_id', true) AS "supplierId",
      current_setting('app.branch_id', true) AS "branchId",
      current_setting('app.branch_ids', true) AS "branchIds"
  `;
  if (!row) throw new Error('Unable to inspect the isolated E2E PostgreSQL connection.');
  return row;
}

function assertContextReset(row: ContextRow, message: string): void {
  assert(!row.actorUserId, `${message}: actor_user_id leaked after transaction.`);
  assert(!row.organizationId, `${message}: organization_id leaked after transaction.`);
  assert(!row.organizationOriginalId, `${message}: organization_original_id leaked after transaction.`);
  assert(!row.organizationType, `${message}: organization_type leaked after transaction.`);
  assert(!row.clinicId, `${message}: clinic_id leaked after transaction.`);
  assert(!row.supplierId, `${message}: supplier_id leaked after transaction.`);
  assert(!row.branchId, `${message}: branch_id leaked after transaction.`);
  assert(!row.branchIds, `${message}: branch_ids leaked after transaction.`);
}

async function main(): Promise<void> {
  if (process.env.CI !== 'true') throw new Error('Tenant context smoke is restricted to CI.');
  if (process.env.NODE_ENV === 'production') throw new Error('Tenant context smoke is forbidden in production.');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for the isolated CI smoke.');

  const databaseUrl = new URL(process.env.DATABASE_URL);
  const hostname = databaseUrl.hostname.replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error('Tenant context smoke only accepts a loopback PostgreSQL host.');
  }
  databaseUrl.searchParams.set('connection_limit', '1');

  const client = new PrismaClient({
    datasources: { db: { url: databaseUrl.toString() } },
    log: ['error'],
  });

  const user: AuthUser = {
    id: 'tenant-context-smoke-user',
    email: 'tenant-context-smoke@invalid.local',
    firstName: 'Synthetic',
    lastName: 'Smoke',
    role: 'DOCTOR',
    organizationId: 'tenant-context-smoke-organization',
    organizationOriginalId: 'tenant-context-smoke-clinic',
    organizationType: 'CLINIC',
    clinicId: 'tenant-context-smoke-clinic',
    branchId: 'tenant-context-smoke-branch-a',
    assignedBranchId: 'tenant-context-smoke-branch-a',
    branchIds: ['tenant-context-smoke-branch-a', 'tenant-context-smoke-branch-b'],
  };

  try {
    const before = await readConnectionContext(client);
    assertContextReset(before, 'Initial connection state');

    const committed = await runTenantScopedTransaction(client, user, async (transaction) => {
      const [inside] = await transaction.$queryRaw<ContextRow[]> `
        SELECT
          pg_backend_pid() AS "backendPid",
          current_setting('app.actor_user_id', true) AS "actorUserId",
          current_setting('app.organization_id', true) AS "organizationId",
          current_setting('app.organization_original_id', true) AS "organizationOriginalId",
          current_setting('app.organization_type', true) AS "organizationType",
          current_setting('app.clinic_id', true) AS "clinicId",
          current_setting('app.supplier_id', true) AS "supplierId",
          current_setting('app.branch_id', true) AS "branchId",
          current_setting('app.branch_ids', true) AS "branchIds"
      `;
      if (!inside) throw new Error('Unable to read transaction-local tenant context.');
      return inside;
    });

    assert(Number(committed.backendPid) === Number(before.backendPid), 'Connection pool did not reuse the expected single CI connection.');
    assert(committed.actorUserId === user.id, 'actor_user_id was not installed inside the transaction.');
    assert(committed.organizationId === user.organizationId, 'organization_id was not installed inside the transaction.');
    assert(committed.organizationOriginalId === user.organizationOriginalId, 'organization_original_id was not installed inside the transaction.');
    assert(committed.organizationType === 'CLINIC', 'organization_type was not installed inside the transaction.');
    assert(committed.clinicId === user.clinicId, 'clinic_id was not installed inside the transaction.');
    assert(!committed.supplierId, 'supplier_id must be empty for a clinic context.');
    assert(committed.branchId === user.branchId, 'branch_id was not installed inside the transaction.');
    assert(committed.branchIds === JSON.stringify(user.branchIds), 'branch_ids were not installed inside the transaction.');

    const afterCommit = await readConnectionContext(client);
    assert(Number(afterCommit.backendPid) === Number(before.backendPid), 'Post-commit check did not reuse the single CI connection.');
    assertContextReset(afterCommit, 'After commit');

    const rollbackMarker = new Error('expected tenant context rollback');
    try {
      await runTenantScopedTransaction(client, user, async (transaction) => {
        const [inside] = await transaction.$queryRaw<Array<{ actorUserId: string | null }>> `
          SELECT current_setting('app.actor_user_id', true) AS "actorUserId"
        `;
        assert(inside?.actorUserId === user.id, 'Tenant context was not installed in the rollback transaction.');
        throw rollbackMarker;
      });
      throw new Error('Expected the smoke transaction to roll back.');
    } catch (error) {
      if (error !== rollbackMarker) throw error;
    }

    const afterRollback = await readConnectionContext(client);
    assert(Number(afterRollback.backendPid) === Number(before.backendPid), 'Post-rollback check did not reuse the single CI connection.');
    assertContextReset(afterRollback, 'After rollback');

    process.stdout.write(JSON.stringify({
      smoke: 'transaction-local-tenant-context',
      sameConnectionVerified: true,
      committedContextVisibleInsideTransaction: true,
      contextResetAfterCommit: true,
      contextResetAfterRollback: true,
      tenantRowsRead: 0,
    }, null, 2) + '\\n');
  } finally {
    await client.$disconnect();
  }
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.stack || error.message : String(error)) + '\n');
  process.exitCode = 1;
});
