/** Mirrors the branch routes' owner/admin authorization boundary. */
export function canManageOrganizationBranches(roleKeys: unknown, hasStaffManagementPermission: boolean): boolean {
  if (!hasStaffManagementPermission) return false;
  const normalizedRoles = String(roleKeys ?? '')
    .split(',')
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean);
  return normalizedRoles.some((role) => {
    if (role.startsWith('platform_')) return false;
    return ['superadmin', 'owner', 'org_owner', 'admin', 'org_admin'].includes(role)
      || /_(owner|admin)$/.test(role);
  });
}

/**
 * Resolve the role used by branch-management controls.
 * A legacy/global IAM role is not proof of the role in the active partner
 * workspace. Only the canonical workspace role may grant partner controls.
 */
export function resolveBranchManagementRoleKey(activeWorkspaceRoleKey: unknown, systemRole: unknown): string {
  if (String(systemRole ?? '').trim().toUpperCase() === 'SUPERADMIN') return 'SUPERADMIN';
  return String(activeWorkspaceRoleKey ?? '').trim();
}

/**
 * Role changes in partner team management are owner-only on the server.
 * Keep the UI aligned with that policy; staff.manage alone is insufficient.
 */
export function canChangeOrganizationMemberRoles(roleKey: unknown): boolean {
  const normalized = String(roleKey ?? '').trim().toLowerCase().replace(/\\./g, '_');
  return ['owner', 'org_owner', 'diagnostic_owner', 'medical_lab_owner', 'dental_lab_owner'].includes(normalized);
}
