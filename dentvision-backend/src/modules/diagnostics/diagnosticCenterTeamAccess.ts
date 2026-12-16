/**
 * Canonical and legacy diagnostic-centre memberships may use either
 * diagnostic_admin or diagnostic.admin. Normalize the namespace delimiter
 * before evaluating the same least-privilege team-management suffixes.
 */
export function canManageDiagnosticCenterTeamRoleKeys(roleKeys: readonly unknown[]): boolean {
  return roleKeys.some((roleKey) => {
    const normalized = String(roleKey ?? '').trim().replace(/\./g, '_').toUpperCase();
    return /(?:^|_)(OWNER|ADMIN|MANAGER|DIRECTOR)$/.test(normalized);
  });
}
