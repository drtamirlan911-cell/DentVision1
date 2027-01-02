import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const routes = read('dentvision-backend/src/modules/lab/labPlatform.routes.ts');
const schema = read('dentvision-backend/prisma/schema.prisma');
const migration = read('dentvision-backend/prisma/migrations/20261121180000_dental_lab_service_catalog/migration.sql');

describe('dental laboratory service catalogue contract', () => {
  it('stores an independent catalogue and immutable case price snapshots', () => {
    expect(schema).toContain('model DentalLabService');
    expect(schema).toContain('serviceNameSnapshot  String?');
    expect(schema).toContain('servicePriceSnapshot Int?');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "dental_lab_services"');
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "servicePriceSnapshot" INTEGER');
  });

  it('scopes catalogue management to active laboratory manager roles', () => {
    const create = routes.slice(routes.indexOf("labPlatformRouter.post('/services'"), routes.indexOf("labPlatformRouter.patch('/services/:id'"));
    expect(create).toContain('resolveLab(req)');
    expect(create).toContain('isLabOrganizationWideRole(membership.role)');
    expect(create).toContain('membership.labId');
    expect(routes).toContain("labPlatformRouter.get('/available-laboratories/:id/services'");
  });

  it('snapshots the selected partner price but does not recognize any fee at assignment', () => {
    const assign = routes.slice(routes.indexOf("labPlatformRouter.post('/assign'"));
    expect(assign).toContain('tx.partnerWorkLocationService.findFirst');
    expect(assign).toContain("vertical: 'DENTAL_LAB_SERVICE'");
    expect(assign).toContain('dentalLabServiceId: serviceId');
    expect(assign).toContain('isActive: true');
    expect(assign).toContain('service.labId !== lab.id');
    expect(assign).toContain('scope.clinicBranchId === clinicBranchId');
    expect(assign).toContain('priceMinor = BigInt(agreementPrice)');
    expect(assign).toContain('priceMinor = BigInt(mapping.priceMinorOverride)');
    expect(assign).toContain('parseTengeToMinor(String(service.defaultPrice))');
    expect(assign).toContain('serviceNameSnapshot: service.name');
    expect(assign).toContain('servicePriceSnapshot: Number(priceMinor / 100n)');
    expect(assign).toContain('partnerPriceMinorSnapshot: priceMinor');
    expect(assign).not.toContain('recordPartnerEconomics(');
    expect(assign).not.toContain('wallet.update(');
  });
});


describe('dental-lab remake response boundary', () => {
  it('limits accept/reject decisions to lab managers and the matching pending request', () => {
    const start = routes.indexOf("labPlatformRouter.patch('/orders/:id/remake-request'");
    const end = routes.indexOf("labPlatformRouter.get('/team'", start);
    const route = routes.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('resolveLab(req)');
    expect(route).toContain('isLabManagerRole(membership.role)');
    expect(route).toContain('validateLabRemakeDecision');
    expect(route).toContain("request.status !== 'requested'");
    expect(route).toContain("request.laboratoryId !== membership.labId");
    expect(route).toContain("decision.decision === 'accept' ? 'remake' : 'delivered'");
    expect(route).toContain('appendEventInTransaction');
    expect(route).toContain('LAB_ORDER_REMAKE_ACCEPTED');
    expect(route).toContain('LAB_ORDER_REMAKE_REJECTED');
    expect(route).toContain('createNotificationForClinic');
    expect(route).toContain("type: 'lab.remake.decision'");
  });

describe('dental-lab canonical owner roster contract', () => {
  it('marks canonical dental-lab owners without changing the legacy role field', () => {
    const start = routes.indexOf("labPlatformRouter.get('/team'");
    const end = routes.indexOf("labPlatformRouter.post('/assign'", start);
    const teamRoute = routes.slice(start, end);
    expect(teamRoute).toContain("isPartnerOrganizationOwnerRole(assignment.role.key, 'DENTAL_LAB')");
    expect(teamRoute).toContain('canonicalAssignedUserIds.add(userId)');
    expect(teamRoute).toContain('scopeType: true');
    expect(teamRoute).toContain('scopeId: true');
    expect(teamRoute).toContain('person: { organizationId, userId: { in: visibleUserIds } }');
    expect(teamRoute).toContain('scopeType: true');
    expect(teamRoute).toContain('scopeId: true');
    const queryStart = teamRoute.indexOf('const canonicalAssignments = await prisma.personRole.findMany');
    const queryEnd = teamRoute.indexOf('for (const assignment of canonicalAssignments)', queryStart);
    const assignmentQuery = teamRoute.slice(queryStart, queryEnd);
    expect(assignmentQuery).not.toContain("scopeType: 'organization'");
    expect(assignmentQuery).not.toContain('scopeId: organizationId');
    expect(teamRoute).toContain("assignment.scopeType === 'organization'");
    expect(teamRoute).toContain('assignment.scopeId === organizationId');
    expect(teamRoute).toContain('canonicalAssignedUserIds.has(m.userId)');
    expect(teamRoute).toContain('canonicalAssignedUserIds.has(m.userId)');
    expect(teamRoute).toContain('canonicalOwnerUserIds.has(m.userId)');
    expect(teamRoute).toContain(": String(m.role).toLowerCase() === 'owner'");
    expect(teamRoute).toContain('role: m.role');
  });
});

});


describe('dental-lab team roster access contract', () => {
  it('honors personal staff.read DENY before returning the team roster', () => {
    const start = routes.indexOf("labPlatformRouter.get('/team'");
    const end = routes.indexOf("labPlatformRouter.post('/assign'", start);
    const teamRoute = routes.slice(start, end);
    expect(teamRoute).toContain('resolveUserPermissionPolicy(req.user.id, organizationId)');
    expect(teamRoute).toContain("permissionPolicy.permissions.includes('staff.read')");
    expect(teamRoute).toContain("permissionPolicy.denied.includes('staff.read')");
    expect(teamRoute).toContain('isLabManagerRole(membership.role)');
  });

  it('allows Super Admin to read the selected active dental laboratory roster without changing context', () => {
    const start = routes.indexOf("labPlatformRouter.get('/team'");
    const end = routes.indexOf("labPlatformRouter.post('/assign'", start);
    const teamRoute = routes.slice(start, end);
    expect(teamRoute).toContain("req.user?.role === 'SUPERADMIN'");
    expect(teamRoute).toContain('id: requestedOrganizationId');
    expect(teamRoute).toContain("type: 'LABORATORY'");
    expect(teamRoute).toContain("originalType: 'Laboratory'");
    expect(teamRoute).toContain('isDentalLabWorkspaceOrganizationSettings(organization.settings)');
    expect(teamRoute).toContain('membershipRole');
    expect(teamRoute).toContain('isPlatformTarget');
    expect(teamRoute).toContain('where: { id: organization.originalId, active: true }');
  });

  it('filters branch managers to active branches in the authenticated organization', () => {
    const start = routes.indexOf("labPlatformRouter.get('/team'");
    const end = routes.indexOf("labPlatformRouter.post('/assign'", start);
    const teamRoute = routes.slice(start, end);
    expect(teamRoute).toContain('activeLabBranchIdsForRequest(req)');
    expect(teamRoute).toContain('branchMemberships:');
    expect(teamRoute).toContain('branchId: { in: branchIds }');
    expect(teamRoute).toContain('branch: { is: { active: true, organizationId } }');
  });

  it('allows Super Admin to inspect only an exact active dental-lab organization roster', () => {
    const start = routes.indexOf("labPlatformRouter.get('/team'");
    const end = routes.indexOf("labPlatformRouter.post('/assign'", start);
    const teamRoute = routes.slice(start, end);
    expect(teamRoute).toContain("req.user?.role === 'SUPERADMIN' && Boolean(requestedOrganizationId)");
    expect(teamRoute).toContain("id: requestedOrganizationId");
    expect(teamRoute).toContain("originalType: 'Laboratory'");
    expect(teamRoute).toContain('isDentalLabWorkspaceOrganizationSettings(organization.settings)');
    expect(teamRoute).toContain("requestedOrganizationId !== String(req.user?.organizationId || '').trim()");
    expect(teamRoute).toContain("!isPlatformTarget && !isLabOrganizationWideRole(membershipRole)");
  });

});
