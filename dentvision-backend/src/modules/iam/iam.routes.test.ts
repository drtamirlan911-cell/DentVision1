import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { userFindUnique, organizationFindFirst, personFindFirst, clinicMemberFindUnique, diagnosticCenterMemberFindFirst, laboratoryMemberFindFirst, clinicSubscriptionAccess } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  organizationFindFirst: vi.fn(),
  personFindFirst: vi.fn(),
  clinicMemberFindUnique: vi.fn(),
  diagnosticCenterMemberFindFirst: vi.fn(),
  laboratoryMemberFindFirst: vi.fn(),
  clinicSubscriptionAccess: vi.fn(),
}));

vi.mock('../billing/planEntitlements.js', () => ({ resolveClinicAccess: clinicSubscriptionAccess }));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    user: { findUnique: userFindUnique },
    organization: { findFirst: organizationFindFirst },
    person: { findFirst: personFindFirst },
    clinicMember: { findUnique: clinicMemberFindUnique },
    diagnosticCenterMember: { findFirst: diagnosticCenterMemberFindFirst },
    laboratoryMember: { findFirst: laboratoryMemberFindFirst },
  },
}));

import { canManageRolesFor, canAssignPlatformScope, ensureClinicSubscriptionWritableForOrganization } from './iam.routes.js';

const USER_ID = 'user-1';

beforeEach(() => {
  userFindUnique.mockReset();
  organizationFindFirst.mockReset();
  personFindFirst.mockReset();
  clinicMemberFindUnique.mockReset();
  diagnosticCenterMemberFindFirst.mockReset();
  laboratoryMemberFindFirst.mockReset();
  clinicSubscriptionAccess.mockReset();
});

describe('canManageRolesFor', () => {
  it('admits SUPERADMIN unconditionally, without any DB lookup', async () => {
    const result = await canManageRolesFor({ id: USER_ID, role: 'SUPERADMIN' }, null);
    expect(result).toBe(true);
    expect(organizationFindFirst).not.toHaveBeenCalled();
  });

  it('rejects when the person has no organization at all', async () => {
    const result = await canManageRolesFor({ id: USER_ID, role: 'DOCTOR' }, null);
    expect(result).toBe(false);
  });

  it('rejects a non-manager clinic member (e.g. DOCTOR)', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'DOCTOR' });
    organizationFindFirst.mockResolvedValueOnce(null);
    personFindFirst.mockResolvedValueOnce(null);
    clinicMemberFindUnique.mockResolvedValueOnce({ role: 'DOCTOR' });
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'DOCTOR' },
      { id: 'org-1', type: 'CLINIC', originalId: 'clinic-1' },
    );
    expect(result).toBe(false);
  });

  it('admits a clinic OWNER', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'OWNER' });
    organizationFindFirst.mockResolvedValueOnce(null);
    personFindFirst.mockResolvedValueOnce(null);
    clinicMemberFindUnique.mockResolvedValueOnce({ role: 'OWNER' });
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'OWNER' },
      { id: 'org-1', type: 'CLINIC', originalId: 'clinic-1' },
    );
    expect(result).toBe(true);
  });

  it('admits a clinic ADMIN', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'ADMIN' });
    organizationFindFirst.mockResolvedValueOnce(null);
    personFindFirst.mockResolvedValueOnce(null);
    clinicMemberFindUnique.mockResolvedValueOnce({ role: 'ADMIN' });
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'ADMIN' },
      { id: 'org-1', type: 'CLINIC', originalId: 'clinic-1' },
    );
    expect(result).toBe(true);
  });

  it('rejects when the caller has no membership in the clinic at all', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'DOCTOR' });
    organizationFindFirst.mockResolvedValueOnce(null);
    personFindFirst.mockResolvedValueOnce(null);
    clinicMemberFindUnique.mockResolvedValueOnce(null);
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'DOCTOR' },
      { id: 'org-1', type: 'CLINIC', originalId: 'clinic-1' },
    );
    expect(result).toBe(false);
  });

  it('admits a diagnostic-center manager', async () => {
    diagnosticCenterMemberFindFirst.mockResolvedValueOnce({ role: 'admin' });
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'DOCTOR' },
      { id: 'org-1', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1' },
    );
    expect(result).toBe(true);
  });

  it('rejects a diagnostic-center member without a manager role', async () => {
    diagnosticCenterMemberFindFirst.mockResolvedValueOnce({ role: 'radiologist' });
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'DOCTOR' },
      { id: 'org-1', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1' },
    );
    expect(result).toBe(false);
  });

  it('admits a laboratory manager', async () => {
    laboratoryMemberFindFirst.mockResolvedValueOnce({ role: 'owner' });
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'DOCTOR' },
      { id: 'org-1', type: 'LABORATORY', originalId: 'lab-1' },
    );
    expect(result).toBe(true);
  });
});


describe('ensureClinicSubscriptionWritableForOrganization', () => {
  const clinic = { id: 'org-1', type: 'CLINIC', originalId: 'clinic-1' };

  it('allows non-clinic organization mutations without a clinic subscription lookup', async () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const result = await ensureClinicSubscriptionWritableForOrganization({ user: { role: 'OWNER' } } as any, res, {
      id: 'org-2', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1',
    });
    expect(result).toBe(true);
    expect(clinicSubscriptionAccess).not.toHaveBeenCalled();
  });

  it('blocks expired clinic staff-role mutations with SUBSCRIPTION_EXPIRED', async () => {
    clinicSubscriptionAccess.mockResolvedValueOnce({ writeBlocked: true });
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const result = await ensureClinicSubscriptionWritableForOrganization({ user: { role: 'OWNER' } } as any, res, clinic);
    expect(result).toBe(false);
    expect(clinicSubscriptionAccess).toHaveBeenCalledWith('clinic-1');
    expect(res.status).toHaveBeenCalledWith(402);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUBSCRIPTION_EXPIRED' }));
  });

  it('fails closed when the clinic subscription cannot be verified', async () => {
    clinicSubscriptionAccess.mockRejectedValueOnce(new Error('database unavailable'));
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const result = await ensureClinicSubscriptionWritableForOrganization({ user: { role: 'OWNER' } } as any, res, clinic);
    expect(result).toBe(false);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'CLINIC_ACCESS_UNVERIFIED' }));
  });

  it('keeps SUPERADMIN recovery independent of clinic subscription state', async () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const result = await ensureClinicSubscriptionWritableForOrganization({ user: { role: 'SUPERADMIN' } } as any, res, clinic);
    expect(result).toBe(true);
    expect(clinicSubscriptionAccess).not.toHaveBeenCalled();
  });
});


describe('organization role scope policy', () => {
  it('allows platform-scoped role assignment only for SUPERADMIN', () => {
    expect(canAssignPlatformScope('SUPERADMIN')).toBe(true);
    expect(canAssignPlatformScope('OWNER')).toBe(false);
    expect(canAssignPlatformScope('ADMIN')).toBe(false);
  });

  it('rejects role management for an archived organization before checking membership', async () => {
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'OWNER' },
      { id: 'org-archived', type: 'DIAGNOSTIC_CENTER', originalId: 'center-archived', archivedAt: new Date('2026-10-01T00:00:00.000Z') },
    );
    expect(result).toBe(false);
    expect(diagnosticCenterMemberFindFirst).not.toHaveBeenCalled();
  });

  it('does not allow SUPERADMIN role management to mutate an archived organization context', async () => {
    const result = await canManageRolesFor(
      { id: USER_ID, role: 'SUPERADMIN' },
      { id: 'org-archived', type: 'CLINIC', originalId: 'clinic-archived', archivedAt: new Date('2026-10-01T00:00:00.000Z') },
    );
    expect(result).toBe(false);
  });
});


describe('PLATFORM_OWNER global IAM boundary', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/iam/iam.routes.ts'), 'utf8');

  it('keeps platform owners out of organization and partner IAM mutations', () => {
    expect(source).toContain("req.user?.role === 'PLATFORM_OWNER'");
    expect(source).toContain("code: 'PLATFORM_OWNER_GLOBAL_SCOPE_ONLY'");
    expect(source).toContain("req.method === 'GET' && ['/permissions', '/types', '/me/contexts'].includes(req.path)");
  });

  it('does not expose tenant contexts to a global platform owner', () => {
    expect(source).toContain("return res.json({ ok: true, data: { contexts: [] } } satisfies ApiResponse)");
  });
});

describe('IAM active clinic role fallback scope', () => {
  it('recognizes canonical clinic roles when rebuilding a missing active context', () => {
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/iam/iam.routes.ts'), 'utf8');
    const start = source.indexOf('const activeRoleKeys =');
    const end = source.indexOf('// Return only active default/selected branch display hints', start);
    const fallback = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(fallback).toContain('CLINIC_ROLE_BY_KEY[String(personRole.role.key ||');
    expect(fallback).toContain('activeBranchIds.length === 1');
    expect(fallback).toContain('activeBranchIds.length !== 1');
  });
});

describe('IAM active workspace branch-selection fallback', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/iam/iam.routes.ts'), 'utf8');

  it('keeps all active canonical roles and never picks the first branch for a multi-assigned fallback context', () => {
    const start = source.indexOf('const activeRoleKeys =');
    const end = source.indexOf('// Return only active default/selected branch display hints', start);
    const fallback = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(fallback).toContain('.filter((personRole) =>');
    expect(fallback).toContain('Array.from(new Set(activeRoleKeys)).join');
    expect(fallback).toContain('activeBranchIds.length === 1');
    expect(fallback).toContain('activeBranchIds.length !== 1');
    expect(fallback).not.toContain('branchMemberships?.find');
  });
});

describe('IAM partner context archive and legacy branch protection', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/iam/iam.routes.ts'), 'utf8');

  it('accepts canonical and legacy clinic branch mappings without allowing archived branches', () => {
    expect(source).toContain('branchMatchesOrganization(');
    expect(source).toContain('clinic_id: string | null');
    expect(source).toContain("code: 'BRANCH_ARCHIVED'");
    expect(source).toContain('if (!rows[0].active)');
  });

  it('validates an active canonical BranchMember or an exact legacy ClinicMember assignment', () => {
    expect(source).toContain('branch: { is: { active: true } }');
    expect(source).toContain('await prisma.clinicMember.findFirst({');
    expect(source).toContain('clinicId: org.originalId, branchId');
    expect(source).toContain('if (!orgManager && !assigned && !legacyAssigned)');
  });

  it('keeps partner role branch selection rules instead of granting every organization role a default branch', () => {
    expect(source).toContain('hasAssignedPartnerRole');
    expect(source).toContain('hasBranchPartnerRole');
    expect(source).toContain('BRANCH_ASSIGNMENT_REQUIRED');
    expect(source).toContain('BRANCH_SELECTION_REQUIRED');
  });

  it('changes or removes partner staff only inside the active organization and writes audit in the same transaction', () => {
    expect(source).toContain("iamRouter.patch('/members/:userId/role'");
    expect(source).toContain("iamRouter.delete('/members/:userId'");
    expect(source).toContain('getActiveManageablePartnerOrganization');
    expect(source).toContain('isOrganizationMemberRoleAllowed(organization, requestedRole)');
    expect(source).toContain("const ownerRole = organization.type === 'EMPLOYER' ? 'employer_owner' : 'owner'");
    expect(source).toContain('const actorIsOwner = actorManagerState.hasCanonicalAssignments');
    expect(source).toContain("actorRole === (employerOwner ? 'employer_owner' : 'owner')");
    expect(source).toContain('const targetIsOwner = targetManagerState.hasCanonicalAssignments');
    expect(source).toContain("String(target.role).toLowerCase() === ownerRole");
    expect(source).toContain("organization.member_removed");
    expect(source).toContain("organization.member_role_changed");
    expect(source).toContain('await auditFromReq(req, {');
  });

  it('expires organization-scoped personal permission overrides when diagnostic or lab staff are removed', () => {
    const start = source.indexOf("iamRouter.delete('/members/:userId'");
    const end = source.indexOf(String.fromCharCode(10) + "});", start) + 4;
    const removal = source.slice(start, end);
    const revoke = removal.indexOf('tx.personPermissionOverride.updateMany');
    const personRoleRemoval = removal.indexOf('tx.personRole.deleteMany');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(personRoleRemoval).toBeGreaterThanOrEqual(0);
    expect(revoke).toBeGreaterThan(personRoleRemoval);
    expect(removal.slice(revoke)).toContain("scopeType: 'organization', scopeId: organization.id");
    expect(removal.slice(revoke)).toContain('data: { expiresAt: new Date() }');
  });

  it('keeps the Super Admin team-management bypass ahead of canonical partner membership checks', () => {
    const start = source.indexOf('async function getActiveManageablePartnerOrganization');
    const end = source.indexOf('async function findPartnerMemberRole', start);
    const gate = source.slice(start, end);
    const superAdminGate = gate.indexOf("if (req.user!.role === 'SUPERADMIN') {");
    const canonicalGate = gate.indexOf('else if (canonicalManagerState.hasCanonicalAssignments)');
    expect(superAdminGate).toBeGreaterThanOrEqual(0);
    expect(canonicalGate).toBeGreaterThan(superAdminGate);
  });

});


describe('organization member access policy API', () => {
  const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/iam/iam.routes.ts'), 'utf8');
  const rbacSource = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/middleware/rbac.ts'), 'utf8');

  it('exposes only active-context scoped member access endpoints and audits writes', () => {
    expect(source).toContain("iamRouter.get('/members/:userId/access'");
    expect(source).toContain("iamRouter.put('/members/:userId/access'");
    expect(source).toContain('getMemberAccessOrganization(req, res)');
    expect(source).toContain('scopeKey: `organization:${organization.id}`');
    expect(source).toContain("action: 'member_access.policy_updated'");
    expect(source).toContain('overrides: validation.overrides.map(({ permissionKey, effect, reason, expiresAt })');
    expect(source).toContain('await prisma.$transaction(async (tx)');
  });

  it('uses the canonical SupplierMember role and active organization-scoped ALLOW/DENY policy', () => {
    expect(source).toContain('resolveMemberAccessActorPermissions');
    expect(source).toContain('resolveUserPermissionOverrides(userId, organization.id)');
    expect(source).toContain('resolveSupplierWorkspacePermissions(supplierMembership.role, supplierOverrides)');
    expect(source).toContain("if (organizationType === 'SUPPLIER_COMPANY') return scopedPermissions.includes('staff.manage')");
  });

  it('protects owners, self-escalation and high privilege role mutations', () => {
    expect(source).toContain('Персональные ограничения владельца организации защищены');
    expect(source).toContain('Нельзя изменять собственные разрешения этим способом');
    expect(source).toContain('Для назначения ролей требуется право staff.manage');
    expect(source).toContain('Для изменения ролей требуется право staff.manage');
    expect(source).toContain('existingAllowByKey');
    expect(source).toContain('existingExpiry !== requestedExpiry');
  });

  it('requires effective scoped management permission before allowing member access policy editing', () => {
    const start = source.indexOf('async function canManageMemberAccess');
    const end = source.indexOf('async function findOrganizationPerson', start);
    const gate = source.slice(start, end);
    expect(gate.indexOf("if (user.role === 'SUPERADMIN') return true")).toBeGreaterThanOrEqual(0);
    expect(gate.indexOf('resolveUserPermissions(')).toBeLessThan(gate.indexOf('return scopedPermissions.includes'));
    expect(gate).not.toContain('canManageRolesFor(');
    expect(gate).toContain("organizationType === 'EMPLOYER') return scopedPermissions.includes('jobs.manage')");
    expect(gate).toContain("organizationType === 'SUPPLIER_COMPANY') return scopedPermissions.includes('staff.manage')");
    expect(gate).toContain("scopedPermissions.includes('staff.write') || scopedPermissions.includes('staff.manage')");
  });

  it('enforces explicit DENY before inherited action permissions can satisfy the route', () => {
    expect(rbacSource).toContain('resolveUserPermissionPolicy');
    expect(rbacSource).toContain('denied.has(key)');
    expect(rbacSource).toContain('Доступ ограничен персональными правами');
  });
});
