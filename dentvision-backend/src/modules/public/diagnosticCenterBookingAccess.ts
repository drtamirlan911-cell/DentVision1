import prisma from '../../lib/prisma.js';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';
import { resolveUserPermissionPolicy } from '../../lib/resolvePermissions.js';
import { permissionsSatisfy } from '../../lib/permissions.js';

export type CenterBookingAccess =
  | { scope: 'organization'; organizationId: string; roleKeys: string[]; permissions: string[]; superAdmin?: boolean }
  | { scope: 'branch'; organizationId: string; branchId: string; roleKeys: string[]; permissions: string[]; superAdmin?: false }
  | { scope: 'assigned'; organizationId: string; userId: string; roleKeys: string[]; permissions: string[]; superAdmin?: false }

export type BranchResolution =
  | { ok: true; branchId: string | null }
  | { ok: false; reason: 'BRANCH_REQUIRED' | 'BRANCH_INVALID' };

const BOOKING_ROLE_ALIASES: Readonly<Record<string, string>> = {
  DIAGNOSTIC_RADIOLOGIST: 'RADIOLOGIST',
  CENTER_RECEPTION: 'DIAGNOSTIC_RECEPTION',
  RECEPTION: 'DIAGNOSTIC_RECEPTION',
  RECEPTIONIST: 'DIAGNOSTIC_RECEPTION',
  MODALITY_TECHNICIAN: 'RADIOLOGY_TECHNICIAN',
};
const ORGANIZATION_BOOKING_ROLES = new Set(['DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN']);
const BRANCH_BOOKING_ROLES = new Set(['DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_OPERATOR', 'DIAGNOSTIC_RECEPTION', 'RADIOLOGY_TECHNICIAN']);
const ASSIGNED_BOOKING_ROLES = new Set(['RADIOLOGIST']);
const READ_ONLY_ORGANIZATION_ROLES = new Set(['DIAGNOSTIC_QUALITY']);

export function resolveCenterBookingRoleScope(roleKeys: readonly string[]): 'organization' | 'branch' | 'assigned' | null {
  const normalized = roleKeys
    .map((key) => String(key || '').trim().toUpperCase())
    .map((key) => BOOKING_ROLE_ALIASES[key] || key);
  if (normalized.some((key) => ORGANIZATION_BOOKING_ROLES.has(key) && Boolean(PARTNER_ROLE_BY_KEY[key]?.permissions.includes('diagnostics.write')))) return 'organization';
  // Resource-assigned radiologists remain case-scoped even if a finance role
  // is also present. A combined role must not widen a clinical queue to center-wide.
  if (normalized.some((key) => ASSIGNED_BOOKING_ROLES.has(key) && Boolean(PARTNER_ROLE_BY_KEY[key]?.permissions.includes('diagnostics.read')))) return 'assigned';
  // Finance is allowed to read the direct-booking payment queue at organization
  // scope, but the route sanitizes patient identity and suppresses operations.
  if (normalized.some((key) => {
    const definition = PARTNER_ROLE_BY_KEY[key];
    return definition?.family === 'DIAGNOSTIC_CENTER' && definition.permissions.includes('billing.manage');
  })) return 'organization';
  if (normalized.some((key) => READ_ONLY_ORGANIZATION_ROLES.has(key) && Boolean(PARTNER_ROLE_BY_KEY[key]?.permissions.includes('diagnostics.read')))) return 'organization';
  if (normalized.some((key) => BRANCH_BOOKING_ROLES.has(key) && Boolean(PARTNER_ROLE_BY_KEY[key]?.permissions.includes('diagnostics.write')))) return 'branch';
  return null;
}

export function centerBookingScopeWhere(centerId: string, access: CenterBookingAccess): Record<string, unknown> {
  if (access.scope === 'branch') return { centerId, branchId: access.branchId };
  if (access.scope === 'assigned') return { centerId, encounter: { is: { radiologistUserId: access.userId } } };
  return { centerId };
}

/** Uses the effective organization policy, including personal ALLOW/DENY overrides. */
export function hasCenterBookingClinicalReadAccess(access: Pick<CenterBookingAccess, 'permissions' | 'superAdmin'>): boolean {
  return Boolean(access.superAdmin)
    || permissionsSatisfy(new Set(access.permissions), 'diagnostics.read');
}

export function hasCenterBookingWriteAccess(access: Pick<CenterBookingAccess, 'permissions' | 'superAdmin'>): boolean {
  return Boolean(access.superAdmin)
    || permissionsSatisfy(new Set(access.permissions), 'diagnostics.write');
}

/** Financial read and management follow effective IAM permissions, including personal DENY. */
export function hasCenterBookingStaffWriteAccess(access: Pick<CenterBookingAccess, 'permissions' | 'superAdmin'>): boolean {
  return Boolean(access.superAdmin)
    || permissionsSatisfy(new Set(access.permissions), 'staff.write');
}

export function hasCenterBookingFinanceReadAccess(access: Pick<CenterBookingAccess, 'permissions' | 'superAdmin'>): boolean {
  return Boolean(access.superAdmin)
    || permissionsSatisfy(new Set(access.permissions), 'billing.read');
}

export function hasCenterBookingFinanceManageAccess(access: Pick<CenterBookingAccess, 'permissions' | 'superAdmin'>): boolean {
  return Boolean(access.superAdmin)
    || permissionsSatisfy(new Set(access.permissions), 'billing.manage');
}

export function chooseDefaultActiveCenterBranch(branches: readonly { id: string; isDefault: boolean }[]): BranchResolution {
  if (branches.length === 0) return { ok: true, branchId: null };
  const defaults = branches.filter((branch) => branch.isDefault);
  if (defaults.length === 1) return { ok: true, branchId: defaults[0].id };
  if (defaults.length > 1) return { ok: false, reason: 'BRANCH_REQUIRED' };
  if (branches.length === 1) return { ok: true, branchId: branches[0].id };
  return { ok: false, reason: 'BRANCH_REQUIRED' };
}

async function centerOrganization(centerId: string) {
  return prisma.organization.findFirst({
    where: { type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter', originalId: centerId, archivedAt: null },
    select: { id: true },
  });
}

async function resolveActiveBranch(
  organizationId: string,
  branchId: string | undefined,
  userId?: string,
): Promise<string | null> {
  if (!branchId) return null;

  if (userId) {
    // Branch IDs in an access token are a context hint, not an ongoing access
    // grant. Re-check the live BranchMember -> Person membership so an already
    // issued token stops working as soon as its branch assignment is disabled.
    const memberships = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT branch."id"
        FROM "branches" AS branch
        INNER JOIN "branch_members" AS member
          ON member."branchId" = branch."id"
         AND member."active" = true
        INNER JOIN "persons" AS person
          ON person."id" = member."personId"
         AND person."userId" = ${userId}
         AND person."organization_id" = ${organizationId}
       WHERE branch."id" = ${branchId}
         AND branch."organization_id" = ${organizationId}
         AND branch."active" = true
       LIMIT 1
    `;
    return memberships[0]?.id || null;
  }

  const branch = await prisma.branch.findFirst({
    where: { id: branchId, organizationId, active: true },
    select: { id: true },
  });
  return branch?.id || null;
}

/**
 * Booking/customer intake is a narrow operational permission:
 * owners/admins manage the whole center; manager/operator/reception are
 * restricted to a branch present in the authenticated active context.
 * A person row or a stale legacy membership alone is never sufficient.
 */
export async function resolveCenterBookingAccess(user: any, centerId: string): Promise<CenterBookingAccess | null> {
  if (!user || !centerId) return null;
  const organization = await centerOrganization(centerId);
  if (!organization) return null;
  if (String(user.role || '').toUpperCase() === 'SUPERADMIN') {
    return { scope: 'organization', organizationId: organization.id, roleKeys: ['SUPERADMIN'], permissions: ['*'], superAdmin: true };
  }

  if (
    String(user.organizationType || '').toUpperCase() !== 'DIAGNOSTIC_CENTER'
    || (
      String(user.organizationId || '') !== organization.id
      && String(user.organizationId || '') !== centerId
      && String(user.organizationOriginalId || '') !== centerId
    )
  ) return null;

  const personRoles = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organization.id,
      person: { userId: user.id, organizationId: organization.id },
    },
    select: { role: { select: { key: true } } },
  });
  let roleKeys = personRoles.map((membership) => String(membership.role?.key || '').trim().toUpperCase()).filter(Boolean);
  let scope = resolveCenterBookingRoleScope(roleKeys);

  if (!scope) {
    const legacyMember = await (prisma as any).diagnosticCenterMember.findFirst({
      where: { centerId, userId: user.id },
      select: { role: true },
    });
    const legacyRole = String(legacyMember?.role || '').trim().toLowerCase();
    if (legacyRole === 'owner') {
      roleKeys = ['DIAGNOSTIC_OWNER'];
      scope = 'organization';
    } else if (legacyRole === 'admin') {
      roleKeys = ['DIAGNOSTIC_ADMIN'];
      scope = 'organization';
    } else if (legacyRole === 'radiologist') {
      roleKeys = ['RADIOLOGIST'];
      scope = 'assigned';
    } else if (['manager', 'operator', 'reception', 'registrar', 'diagnostic_reception', 'radiology_technician'].includes(legacyRole)) {
      roleKeys = [legacyRole === 'radiology_technician' ? 'RADIOLOGY_TECHNICIAN' : 'LEGACY_' + legacyRole.toUpperCase()];
      scope = 'branch';
    }
  }

  if (!scope) return null;

  // A radiologist is resource-scoped, not center-wide. Require an active
  // radiologist profile at this exact center before resolving assigned cases.
  if (scope === 'assigned') {
    const radiologist = await prisma.radiologist.findFirst({
      where: { centerId, userId: user.id, active: true },
      select: { id: true },
    });
    if (!radiologist) return null;
  }

  // Resolve the actual effective permissions for this organization. This is
  // deliberately separate from the role-derived data scope above: explicit
  // DENY must override inherited diagnostics.write, and an owner-approved
  // ALLOW can be honored without inventing a new role.
  const policy = await resolveUserPermissionPolicy(user.id, organization.id);
  const permissions = new Set(policy.permissions);
  // Older center memberships may predate canonical PersonRole seeding. Keep
  // their known operational capabilities during migration, but never bypass
  // an explicit personal DENY.
  if (roleKeys.some((key) => key.startsWith('LEGACY_')) && !policy.denied.includes('diagnostics.write')) {
    permissions.add('diagnostics.write');
  }
  const effectivePermissions = Array.from(permissions);
  if (scope === 'organization') return { scope, organizationId: organization.id, roleKeys, permissions: effectivePermissions };
  if (scope === 'assigned') return { scope, organizationId: organization.id, userId: user.id, roleKeys, permissions: effectivePermissions };

  const selectedBranchId = String(user.branchId || user.assignedBranchId || '').trim();
  const assignedBranchIds = Array.isArray(user.branchIds) ? user.branchIds.filter(Boolean) : [];
  if (!selectedBranchId || !assignedBranchIds.includes(selectedBranchId)) return null;
  const branchId = await resolveActiveBranch(organization.id, selectedBranchId, String(user.id || ''));
  if (!branchId) return null;
  return { scope: 'branch', organizationId: organization.id, branchId, roleKeys, permissions: effectivePermissions };
}

export async function resolveCenterBookingCreateBranch(access: CenterBookingAccess, user: any): Promise<BranchResolution> {
  if (access.scope === 'assigned') return { ok: false, reason: 'BRANCH_INVALID' };
  if (access.scope === 'branch') return { ok: true, branchId: access.branchId };
  if (!access.organizationId) return { ok: true, branchId: null };

  const selectedBranchId = String(user?.branchId || '').trim();
  if (selectedBranchId) {
    const branchId = await resolveActiveBranch(access.organizationId, selectedBranchId);
    return branchId ? { ok: true, branchId } : { ok: false, reason: 'BRANCH_INVALID' };
  }

  const branches = await prisma.branch.findMany({
    where: { organizationId: access.organizationId, active: true },
    select: { id: true, isDefault: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  return chooseDefaultActiveCenterBranch(branches);
}

export function choosePublicCenterBranch(
  branches: readonly { id: string; isDefault: boolean }[],
  requestedBranchId?: string | null,
): BranchResolution {
  const requested = String(requestedBranchId || '').trim();
  if (requested) {
    return branches.some((branch) => branch.id === requested)
      ? { ok: true, branchId: requested }
      : { ok: false, reason: 'BRANCH_INVALID' };
  }
  return chooseDefaultActiveCenterBranch(branches);
}

export async function resolvePublicCenterBookingBranch(
  centerId: string,
  requestedBranchId?: string | null,
): Promise<BranchResolution> {
  const organization = await centerOrganization(centerId);
  if (!organization) return { ok: false, reason: 'BRANCH_INVALID' };
  const branches = await prisma.branch.findMany({
    where: { organizationId: organization.id, active: true },
    select: { id: true, isDefault: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  return choosePublicCenterBranch(branches, requestedBranchId);
}
