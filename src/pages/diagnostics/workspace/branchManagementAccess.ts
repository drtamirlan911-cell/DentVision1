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
