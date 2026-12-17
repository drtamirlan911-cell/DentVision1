/** Mirrors the branch routes' owner/admin authorization boundary. */
export function canManageOrganizationBranches(roleKeys: unknown, hasStaffManagementPermission: boolean): boolean {
  if (!hasStaffManagementPermission) return false;
  const normalizedRoles = String(roleKeys ?? '')
    .split(',')
    .map((role) => role.trim().toLowerCase().replace(/\./g, '_'))
    .filter(Boolean);
  return normalizedRoles.some((role) => {
    if (role.startsWith('platform_')) return false;
    return ['owner', 'org_owner', 'admin', 'org_admin'].includes(role)
      || /_(owner|admin)$/.test(role);
  });
}

/**
 * Resolve the role used by branch-management controls.
 * A legacy/global IAM role is not proof of the role in the active partner
 * workspace. Only the canonical workspace role may grant partner controls.
 */
export function resolveBranchManagementRoleKey(activeWorkspaceRoleKey: unknown): string {
  // Platform governance is not organization membership. Branch actions need
  // a canonical owner/admin role in the selected partner workspace.
  return String(activeWorkspaceRoleKey ?? '').trim();
}

/**
 * Role changes in partner team management are owner-only on the server.
 * Keep the UI aligned with that policy; staff.manage alone is insufficient.
 */
export function canChangeOrganizationMemberRoles(roleKey: unknown): boolean {
  const normalized = String(roleKey ?? '').trim().toLowerCase().replace(/\./g, '_');
  return ['owner', 'org_owner', 'diagnostic_owner', 'medical_lab_owner', 'dental_lab_owner'].includes(normalized);
}


/** Canonical partner admin role aliases are equivalent to legacy `admin` in row actions. */
export function isOrganizationAdministratorRole(roleKey: unknown): boolean {
  const normalized = String(roleKey ?? '').trim().toLowerCase().replace(/\./g, '_');
  return normalized === 'admin' || normalized === 'org_admin' || /_admin$/.test(normalized);
}

/**
 * Only an organization owner/admin can remove partner team members.
 * Platform SUPERADMIN can issue invitations but is not implicitly a member.
 */
export function canRemoveOrganizationMembers(roleKeys: unknown): boolean {
  const normalizedRoles = String(roleKeys ?? '')
    .split(',')
    .map((role) => role.trim().toLowerCase().replace(/\./g, '_'))
    .filter(Boolean);
  const removableBy = new Set([
    'owner', 'org_owner', 'admin', 'org_admin',
    'diagnostic_owner', 'diagnostic_admin',
    'medical_lab_owner', 'medical_lab_admin',
    'dental_lab_owner', 'dental_lab_admin',
  ]);
  return normalizedRoles.some((role) => removableBy.has(role));
}

const DIAGNOSTIC_EQUIPMENT_MANAGER_ROLE_KEYS = new Set([
  'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_DIRECTOR',
  'OWNER', 'ADMIN', 'DIRECTOR',
  'ORG_OWNER', 'ORG_ADMIN', 'ORG_DIRECTOR',
]);

/** Equipment/pricing catalogue writes need a management role and scoped diagnostics.manage. */
export function canManageDiagnosticEquipmentCatalog(
  roleKey: unknown,
  hasDiagnosticsManagePermission: boolean,
  isSuperadmin = false,
): boolean {
  if (isSuperadmin) return true;
  if (!hasDiagnosticsManagePermission) return false;
  const normalized = String(roleKey ?? '').trim().replace(/\./g, '_').toUpperCase();
  if (normalized.startsWith('PLATFORM_')) return false;
  return DIAGNOSTIC_EQUIPMENT_MANAGER_ROLE_KEYS.has(normalized);
}
