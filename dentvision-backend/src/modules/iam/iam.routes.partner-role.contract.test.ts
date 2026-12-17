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
    expect(route).toContain("actorPermissions.includes('staff.manage')");
    expect(route).toContain("actorOwnerState.hasCanonicalAssignments ? undefined : String(actor?.role || '').trim().toUpperCase()");
    expect(route).toContain('actorOwnerStateInTransaction.isOwner');
    expect(route).toContain('targetOwnerState.isOwner');
    expect(route).toContain("kind: 'protected_owner'");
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
