import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('partner team role mutation authorization contract', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/iam/iam.routes.ts'), 'utf8');

  it('resolves diagnostic and laboratory team management from the canonical organization role registry', () => {
    expect(source).toContain('getPartnerTeamManagerRoleState');
    expect(source).toContain('isPartnerOrganizationStaffManagerRole');
    expect(source).toContain('canonicalManagerState.hasCanonicalAssignments');
    expect(source).toContain("effectivePermissions.includes('staff.write')");
    expect(source).toContain("effectivePermissions.includes('staff.manage')");
    expect(source).toContain('const legacyActor = await findPartnerMemberRole(prisma, organization, req.user!.id)');
    expect(source).toContain('resolveUserPermissions(req.user!.id, organization.id, legacyRole)');
  });

  it('keeps role changes owner-only and requires effective staff.manage for canonical owners', () => {
    const start = source.indexOf("iamRouter.patch('/members/:userId/role'");
    const end = source.indexOf("iamRouter.delete('/members/:userId'", start);
    const route = source.slice(start, end);

    expect(route).toContain('actorOwnerState.isOwner');
    expect(route).toContain("const roleManagementPermission = organization.type === 'EMPLOYER' ? 'jobs.manage' : 'staff.manage'");
    expect(route).toContain('actorPermissions.includes(roleManagementPermission)');
    expect(route).toContain("organization.type === 'EMPLOYER' || actorOwnerState.hasCanonicalAssignments\n        ? undefined");
    expect(route).toContain("if ((!actor && !actorOwnerState.hasCanonicalAssignments) || !actorIsOwner)");
    expect(route).toContain("if ((!actorInTransaction && !actorOwnerStateInTransaction.hasCanonicalAssignments) || !actorIsOwnerInTransaction)");
    expect(route).toContain("String(actor?.role || '').trim().toUpperCase()");
    expect(route).toContain('actorOwnerStateInTransaction.isOwner');
    expect(route).toContain('targetOwnerState.isOwner');
    expect(route).toContain("kind: 'protected_owner'");
  });

  it('requires jobs.manage for employer team mutations instead of borrowing staff permissions', () => {
    const gateStart = source.indexOf('async function getActiveManageablePartnerOrganization');
    const gateEnd = source.indexOf('async function findPartnerMemberRole', gateStart);
    const gate = source.slice(gateStart, gateEnd);
    expect(gate).toContain("organization.type === 'EMPLOYER' && req.user!.role !== 'SUPERADMIN'");
    expect(gate).toContain("effectivePermissions.includes('jobs.manage')");

    const roleStart = source.indexOf("iamRouter.patch('/members/:userId/role'");
    const roleEnd = source.indexOf("iamRouter.delete('/members/:userId'", roleStart);
    const roleRoute = source.slice(roleStart, roleEnd);
    expect(roleRoute).toContain("organization.type === 'EMPLOYER' ? 'jobs.manage' : 'staff.manage'");
    expect(roleRoute).toContain('actorPermissions.includes(roleManagementPermission)');
  });

  it('protects canonical owners and administrators during team removal', () => {
    const start = source.indexOf("iamRouter.delete('/members/:userId'");
    const end = source.indexOf("iamRouter.", start + 20);
    const route = source.slice(start, end < 0 ? source.length : end);

    expect(route).toContain('actorManagerState.canManageTeam');
    expect(route).toContain('targetManagerState.isOwner');
    expect(route).toContain('targetManagerState.canManageTeam');
    expect(route).toContain('actorManagerState.isOwner');
    expect(route).toContain("kind: 'protected_owner'");
  });
});
