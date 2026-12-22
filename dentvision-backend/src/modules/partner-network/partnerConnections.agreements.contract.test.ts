import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const routes = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/partner-network/partnerConnections.routes.ts`,
  'utf8',
);
const migration = readFileSync(
  `${ROOT}/dentvision-backend/prisma/migrations/20261221140000_partner_connections/migration.sql`,
  'utf8',
);

describe('partner commercial agreement route contracts', () => {
  it('creates sequential agreement versions under an advisory lock and does not overwrite active terms', () => {
    const start = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements'");
    const end = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/submit'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("actorCanAccessConnection(req.user!.id, actorOrganizationId, connection, 'billing.manage')");
    expect(route).toContain('partnerAgreement.findFirst');
    expect(route).toContain('orderBy: { version:');
    expect(route).toContain('pg_advisory_xact_lock');
    expect(route).toContain('status: \'DRAFT\'');
    expect(route).not.toContain('updateMany');
  });

  it('limits individual price overrides to active services in published, scoped partner locations', () => {
    const start = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements'");
    const end = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/submit'", start);
    const route = routes.slice(start, end);
    expect(route).toContain('partnerConnectionScope.findMany');
    expect(route).toContain("publicationStatus: 'VERIFIED'");
    expect(route).toContain("hostApprovalStatus: { in: ['NOT_REQUIRED', 'APPROVED'] }");
    expect(route).toContain('partnerWorkLocationService.findMany');
    expect(route).toContain('servicePriceOverrides');
  });

  it('allows only the author organization to submit a draft and only the counterparty to decide it', () => {
    const submitStart = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/submit'");
    const decisionStart = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/decision'", submitStart);
    const cancelStart = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/cancel'", decisionStart);
    const submitRoute = routes.slice(submitStart, decisionStart);
    const decisionRoute = routes.slice(decisionStart, cancelStart);
    expect(submitRoute).toContain('createdByOrganizationId: actorOrganizationId');
    expect(submitRoute).toContain("status: 'DRAFT'");
    expect(decisionRoute).toContain('expectedCounterparty');
    expect(decisionRoute).toContain('actorOrganizationId !== expectedCounterparty');
    expect(decisionRoute).toContain("status: 'PENDING_COUNTERPART'");
    expect(decisionRoute).toContain("'billing.manage'");
  });

  it('supersedes the previous active version only after counterparty acceptance', () => {
    const start = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/decision'");
    const end = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements/:agreementId/cancel'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("status: 'ACTIVE'");
    expect(route).toContain("status: 'SUPERSEDED'");
    expect(route).toContain("status: 'REJECTED'");
    expect(route).toContain("decision === 'ACCEPT'");
    expect(route).toContain('partnerConnectionEvent.create');
  });

  it('protects commercial terms behind effective billing.read and mutations behind billing.manage', () => {
    const listStart = routes.indexOf("partnerConnectionsRouter.get('/',");
    const listEnd = routes.indexOf('// Initiator can be a clinic', listStart);
    const listRoute = routes.slice(listStart, listEnd);
    expect(listRoute).toContain("permissionsSatisfy(effective, 'billing.read')");
    expect(listRoute).toContain("permissionsSatisfy(effective, 'billing.manage')");
    expect(routes).toContain("terms: permissions.canReadAgreementTerms ? agreement.terms : null");
    expect(routes).toContain("'billing.manage'");
  });

  it('serializes agreement operations against pause and termination transitions', () => {
    const start = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements'");
    const end = routes.indexOf("partnerConnectionsRouter.post('/:id/scopes/propose'", start);
    const agreementRoutes = routes.slice(start, end);
    expect(agreementRoutes).toContain("'partner-connection-lifecycle:' + connection.id");
    expect(agreementRoutes).toContain("const liveConnection = await tx.partnerConnection.findFirst");
    expect(agreementRoutes).toContain("where: { id: connection.id, status: 'ACTIVE' }");
    expect(agreementRoutes).toContain('if (!liveConnection) return null');
    const statusStart = routes.indexOf("partnerConnectionsRouter.post('/:id/status'");
    const statusEnd = routes.indexOf("partnerConnectionsRouter.post('/:id/agreements'", statusStart);
    const statusRoute = routes.slice(statusStart, statusEnd);
    expect(statusRoute).toContain("'partner-connection-lifecycle:' + current.id");
    expect(statusRoute).toContain('canTransitionPartnerConnection(current.status, nextStatus)');
    expect(statusRoute).toContain('where: { id: current.id, status: current.status }');
    expect(statusRoute).toContain('if (update.count !== 1) return false');
    expect(statusRoute).toContain('partnerConnectionEvent.create');
    expect(statusRoute).toContain('toStatus: nextStatus');
  });

  it('stores versioned terms and supports a rejected version without deleting history', () => {
    expect(migration).toContain('"connection_id"');
    expect(migration).toContain('"version" INTEGER NOT NULL');
    expect(migration).toContain('"terms" JSONB NOT NULL');
    expect(migration).toContain("'SUPERSEDED'");
    expect(migration).toContain("'REJECTED'");
    expect(migration).toContain('ON DELETE RESTRICT');
  });

  it('executes advisory locks without asking Prisma to deserialize PostgreSQL void values', () => {
    const advisoryLockCount = (routes.match(/pg_advisory_xact_lock/g) || []).length;
    const executeLockCount = (routes.match(/tx\\.\\$executeRawUnsafe\\(\\s*'SELECT pg_advisory_xact_lock/g) || []).length;
    expect(advisoryLockCount).toBeGreaterThan(0);
    expect(executeLockCount).toBe(advisoryLockCount);
    expect(routes).not.toMatch(/tx\\.\\$queryRawUnsafe\\(\\s*'SELECT pg_advisory_xact_lock/);
  });

});
