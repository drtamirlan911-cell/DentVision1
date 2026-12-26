import prisma from './prisma.js';
import { PERSON_ROLE_MAP } from './orgContext.js';
import { CLINIC_ROLE_BY_KEY } from './clinicRoleAccessRegistry.js';
import type { RoleScope } from './roleAccessRegistry.js';

export type ClinicBranchScope = Extract<RoleScope, 'ORGANIZATION' | 'BRANCH' | 'ASSIGNED'>;

export interface ClinicBranchAccess {
  roleScope: ClinicBranchScope;
  /** Verified selected branch; null means organization-wide selection. */
  branchId: string | null;
  /** Active branches the current role is permitted to select. */
  allowedBranchIds: string[];
  /** True only for a verified canonical owner/director/admin, not an accountant. */
  canManageBranches: boolean;
}

export interface ClinicBranchAccessInput {
  userId: string;
  clinicId: string;
  organizationId?: string | null;
  role: string;
  /** Untrusted active-branch selector, verified against current membership. */
  requestedBranchId?: string | null;
  /** Allow listing all currently permitted BRANCH assignments without selecting one. */
  allowUnselectedBranchList?: boolean;
  /** Permit canonical org managers to address a previously archived branch. */
  allowInactiveBranchForManager?: boolean;
}

interface LegacyMembership {
  role: string;
  branchId: string | null;
}

function uniqueIds(rows: Array<{ id: string }>): string[] {
  return [...new Set(rows.map((row) => String(row.id)).filter(Boolean))];
}

/**
 * Choose a write target only when the current allow-list makes the choice
 * unambiguous: one permitted active branch, or exactly one explicitly
 * configured default among several permitted branches. Never use array order
 * as an implicit business decision.
 */
export async function resolveUnambiguousWriteBranch(
  allowedBranchIds: readonly string[],
): Promise<string | null> {
  const ids = [...new Set(allowedBranchIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (ids.length === 1) return ids[0];
  if (ids.length < 2) return null;

  const defaults = await prisma.branch.findMany({
    where: { id: { in: ids }, active: true, isDefault: true },
    select: { id: true },
  });
  const defaultIds = uniqueIds(defaults).filter((id) => ids.includes(id));
  return defaultIds.length === 1 ? defaultIds[0] : null;
}

export function clinicBranchRoleScope(role: string): ClinicBranchScope | null {
  switch (String(role || '').trim().toUpperCase()) {
    case 'OWNER':
    case 'ADMIN':
    case 'DIRECTOR':
    case 'ACCOUNTANT':
      return 'ORGANIZATION';
    case 'MANAGER':
    case 'LAB':
    case 'INVENTORY_MANAGER':
    case 'MARKETING_MANAGER':
    case 'HR_MANAGER':
    case 'READ_ONLY':
    case 'CASHIER':
    case 'RECEPTIONIST':
    case 'RECEPTION':
      return 'BRANCH';
    case 'DOCTOR':
    case 'ASSISTANT':
      return 'ASSIGNED';
    default:
      return null;
  }
}

/** Resolve active branches through canonical BranchMember records. */
export async function resolveOrganizationBranches(
  organizationId: string,
  roleScope: RoleScope,
  person: { id: string; userId: string | null } | null,
  legacyClinicId?: string,
): Promise<string[]> {
  const branchMembership = roleScope === 'ORGANIZATION'
    ? {}
    : { members: { some: { personId: person?.id || '__NO_PERSON__', active: true } } };
  const tenantBranches = [
    { organizationId },
    ...(legacyClinicId ? [{ organizationId: null, clinicId: legacyClinicId }] : []),
  ];
  const rows = await prisma.branch.findMany({
    where: {
      active: true,
      OR: tenantBranches.map((tenant) => ({ ...tenant, ...branchMembership })),
    },
    select: { id: true },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  const canonicalAssignments = uniqueIds(rows);
  if (roleScope === 'ORGANIZATION' || canonicalAssignments.length > 0 || !legacyClinicId || !person?.userId) {
    return canonicalAssignments;
  }

  // During migration, older clinic memberships may still carry the only branch
  // assignment. Use that shadow row only when no canonical BranchMember exists,
  // and re-check the branch against the exact clinic + active status.
  const legacyMembership = await prisma.clinicMember.findUnique({
    where: { userId_clinicId: { userId: person.userId, clinicId: legacyClinicId } },
    select: { branchId: true },
  }) as { branchId: string | null } | null;
  const legacyBranchId = String(legacyMembership?.branchId || '').trim();
  if (!legacyBranchId) return canonicalAssignments;
  const legacyBranch = await prisma.branch.findFirst({
    where: {
      id: legacyBranchId,
      active: true,
      OR: [
        { organizationId },
        { organizationId: null, clinicId: legacyClinicId },
      ],
    },
    select: { id: true },
  });
  return legacyBranch?.id ? [legacyBranch.id] : canonicalAssignments;
}

/** Compatibility path used only when the Clinic has no canonical Organization row. */
export async function resolveLegacyClinicBranches(
  userId: string,
  clinicId: string,
  roleScope: RoleScope,
  knownMembership?: LegacyMembership | null,
): Promise<string[]> {
  if (roleScope === 'ORGANIZATION') {
    const rows = await prisma.branch.findMany({
      where: { clinicId, active: true },
      select: { id: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return uniqueIds(rows);
  }

  const membership = knownMembership ?? await prisma.clinicMember.findUnique({
    where: { userId_clinicId: { userId, clinicId } },
    select: { role: true, branchId: true },
  });
  const branchId = membership?.branchId ? String(membership.branchId) : null;
  if (!branchId) return [];

  const branch = await prisma.branch.findFirst({
    where: { id: branchId, clinicId, active: true },
    select: { id: true },
  });
  return branch?.id ? [String(branch.id)] : [];
}

/** Match a canonical PersonRole key to the scoped role emitted by authentication. */
export function canonicalRoleMatchesEffectiveRole(canonicalRoleKey: string, effectiveRole: string): boolean {
  const key = String(canonicalRoleKey || '').trim().toLowerCase();
  const mapped = key === 'org_owner' ? 'OWNER' : (PERSON_ROLE_MAP[key] || key.toUpperCase());
  return mapped === effectiveRole || (effectiveRole === 'OWNER' && mapped === 'DIRECTOR');
}

function canonicalClinicRoleScope(roleKeys: readonly string[], effectiveRole: string): ClinicBranchScope | null {
  const scopes = roleKeys
    .filter((key) => canonicalRoleMatchesEffectiveRole(key, effectiveRole))
    .map((key) => {
      const mappedRole = key === 'org_owner' ? 'OWNER' : (PERSON_ROLE_MAP[key] || key.toUpperCase());
      return (
        CLINIC_ROLE_BY_KEY[key.toUpperCase()]?.defaultScope
        ?? CLINIC_ROLE_BY_KEY[mappedRole]?.defaultScope
        ?? clinicBranchRoleScope(mappedRole)
      );
    })
    .filter((scope): scope is ClinicBranchScope =>
      scope === 'ORGANIZATION' || scope === 'BRANCH' || scope === 'ASSIGNED'
    );

  // Multiple roles are cumulative. The broadest scope is selected only when
  // an explicitly assigned canonical role grants it; each operation still
  // passes its own permission check.
  if (scopes.includes('ORGANIZATION')) return 'ORGANIZATION';
  if (scopes.includes('BRANCH')) return 'BRANCH';
  if (scopes.includes('ASSIGNED')) return 'ASSIGNED';
  return null;
}

export async function resolveClinicBranchAccess(
  input: ClinicBranchAccessInput,
): Promise<ClinicBranchAccess | null> {
  const userId = String(input.userId || '').trim();
  const clinicId = String(input.clinicId || '').trim();
  const roleKey = String(input.role || '').trim().toUpperCase();
  if (!userId || !clinicId) return null;

  // Include archived rows in the lookup so they cannot regain access through
  // a stale legacy ClinicMember record.
  const organization = await prisma.organization.findFirst({
    where: { originalType: 'Clinic', originalId: clinicId },
    select: { id: true, type: true, originalId: true, archivedAt: true },
  });

  let allowedBranchIds: string[];
  let roleScope: ClinicBranchScope;
  let canManageBranches = false;
  if (organization) {
    if (
      organization.archivedAt
      || String(organization.type).toUpperCase() !== 'CLINIC'
      || organization.originalId !== clinicId
    ) return null;

    if (
      input.organizationId
      && input.organizationId !== organization.id
      && input.organizationId !== clinicId
    ) return null;

    const person = await prisma.person.findFirst({
      where: { userId, organizationId: organization.id },
      select: {
        id: true,
        userId: true,
        personRoles: {
          where: { scopeType: 'organization', scopeId: organization.id },
          select: { role: { select: { key: true } } },
        },
      },
    });
    if (!person) return null;

    const roleKeys = person.personRoles.map((entry) => String(entry.role.key || '').trim().toLowerCase());
    const matchingRoleKeys = roleKeys.filter((key) => canonicalRoleMatchesEffectiveRole(key, roleKey));
    const canonicalScope = canonicalClinicRoleScope(roleKeys, roleKey);
    if (!canonicalScope) return null;
    roleScope = canonicalScope;
    // ADMIN remains an organization-level compatibility role only for canonical
    // clinic administrators. A cashier can never become an organization admin.
    if (roleKey === 'ADMIN' && !roleKeys.some((key) => key === 'admin' || key === 'org_admin')) return null;
    canManageBranches = matchingRoleKeys.some((key) => {
      const mappedRole = key === 'org_owner' ? 'OWNER' : (PERSON_ROLE_MAP[key] || key.toUpperCase());
      return (roleKey === 'OWNER' && ['OWNER', 'DIRECTOR'].includes(mappedRole))
        || (roleKey === 'ADMIN' && mappedRole === 'ADMIN');
    });

    allowedBranchIds = await resolveOrganizationBranches(organization.id, roleScope, person, clinicId);
  } else {
    // A non-canonical clinic must not be reached through an unrelated organization context.
    if (input.organizationId && input.organizationId !== clinicId) return null;

    const legacyScope = clinicBranchRoleScope(roleKey);
    if (!legacyScope) return null;
    roleScope = legacyScope;
    const membership = await prisma.clinicMember.findUnique({
      where: { userId_clinicId: { userId, clinicId } },
      select: { role: true, branchId: true },
    }) as LegacyMembership | null;
    if (!membership) return null;

    const legacyRoleKey = String(membership.role || '').trim().toLowerCase();
    const mappedRole = PERSON_ROLE_MAP[legacyRoleKey] || legacyRoleKey.toUpperCase();
    if (mappedRole !== roleKey) return null;
    if (roleKey === 'ADMIN' && !['admin', 'org_admin'].includes(legacyRoleKey)) return null;
    canManageBranches = ['OWNER', 'ADMIN'].includes(roleKey)
      && ['owner', 'org_owner', 'admin', 'org_admin'].includes(legacyRoleKey);

    allowedBranchIds = await resolveLegacyClinicBranches(userId, clinicId, roleScope, membership);
  }

  allowedBranchIds = [...new Set(allowedBranchIds)];
  // ASSIGNED roles consume patient/task assignments, not the general branch picker.
  if (input.allowUnselectedBranchList && roleScope === 'ASSIGNED') allowedBranchIds = [];

  const requestedBranchId = String(input.requestedBranchId || '').trim() || null;
  let requestedInactiveManagerBranch = false;
  if (requestedBranchId && !allowedBranchIds.includes(requestedBranchId)) {
    if (input.allowInactiveBranchForManager && canManageBranches && organization) {
      const inactiveBranch = await prisma.branch.findFirst({
        where: {
          id: requestedBranchId,
          active: false,
          OR: [
            { organizationId: organization.id },
            { organizationId: null, clinicId },
          ],
        },
        select: { id: true },
      });
      requestedInactiveManagerBranch = Boolean(inactiveBranch?.id);
    }
    if (!requestedInactiveManagerBranch) return null;
  }

  const selectedBranchId = requestedBranchId
    || (roleScope !== 'ORGANIZATION' && allowedBranchIds.length === 1 ? allowedBranchIds[0] : null);

  // Multi-branch BRANCH roles may enumerate their allow-list for a picker, but
  // the resolver never chooses an arbitrary active branch on their behalf.
  if (roleScope !== 'ORGANIZATION' && !selectedBranchId && !input.allowUnselectedBranchList) return null;

  return { roleScope, branchId: selectedBranchId, allowedBranchIds, canManageBranches };
}
