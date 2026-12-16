/** Mirrors the branch routes' owner/admin authorization boundary. */
export function canManageOrganizationBranches(role: unknown, hasStaffManagementPermission: boolean): boolean {
  if (!hasStaffManagementPermission) return false;
  const normalized = String(role ?? '').trim().toLowerCase();
  return ['superadmin', 'owner', 'org_owner', 'admin', 'org_admin'].includes(normalized)
    || /_(owner|admin)$/.test(normalized);
}
