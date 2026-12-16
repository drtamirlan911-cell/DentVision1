import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';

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


export interface DiagnosticCenterTeamBranchContext {
  branchId?: string | null;
  assignedBranchId?: string | null;
  branchIds?: readonly string[];
}

/**
 * A DIAGNOSTIC_MANAGER is a branch-scoped partner role. It may see and assign
 * staff only inside the branch selected in the authenticated workspace.
 *
 * Returns:
 * - undefined when the active role set has organization-wide scope;
 * - null when a branch-scoped role has no valid selected branch (fail closed);
 * - the selected branch ID when the request must be restricted to that branch.
 */
export function resolveDiagnosticCenterTeamBranchId(
  roleKeys: readonly unknown[],
  context: DiagnosticCenterTeamBranchContext,
): string | null | undefined {
  const normalized = roleKeys
    .map((roleKey) => String(roleKey ?? '').trim().replace(/\\./g, '_').toUpperCase())
    .filter(Boolean);
  const definitions = normalized
    .map((key) => PARTNER_ROLE_BY_KEY[key])
    .filter((definition): definition is NonNullable<typeof definition> => Boolean(definition));

  const legacyOrganizationManager = normalized.some((key) =>
    ['OWNER', 'ADMIN', 'DIRECTOR', 'ORG_OWNER', 'ORG_ADMIN'].includes(key),
  );
  const hasOrganizationScope = definitions.some((definition) => definition.defaultScope === 'ORGANIZATION')
    || legacyOrganizationManager;
  const hasBranchScope = definitions.some((definition) => definition.defaultScope === 'BRANCH');

  if (hasOrganizationScope || !hasBranchScope) return undefined;

  const selectedBranchId = String(context.branchId || context.assignedBranchId || '').trim();
  const assignedBranchIds = new Set((context.branchIds || []).map((id) => String(id).trim()).filter(Boolean));
  if (!selectedBranchId || !assignedBranchIds.has(selectedBranchId)) return null;
  return selectedBranchId;
}
