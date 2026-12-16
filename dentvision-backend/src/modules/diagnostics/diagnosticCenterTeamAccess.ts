const TEAM_MANAGER_ROLE_KEYS = new Set([
  // Canonical diagnostic-center roles.
  'DIAGNOSTIC_OWNER',
  'DIAGNOSTIC_ADMIN',
  'DIAGNOSTIC_MANAGER',
  // Diagnostic-centre legacy aliases only; never accept another partner family
  // merely because its key ends in OWNER, ADMIN, MANAGER or DIRECTOR.
  'OWNER',
  'ADMIN',
  'MANAGER',
  'DIRECTOR',
  'ORG_OWNER',
  'ORG_ADMIN',
  'ORG_MANAGER',
  'ORG_DIRECTOR',
  'DIAGNOSTIC_DIRECTOR',
]);

/**
 * Checks team-management authority inside the already-validated active
 * diagnostic-center organization. Dotted role names are supported for older
 * persisted keys, but cross-family partner roles are deliberately excluded.
 */
export function canManageDiagnosticCenterTeamRoleKeys(roleKeys: readonly unknown[]): boolean {
  return roleKeys.some((roleKey) => {
    const normalized = String(roleKey ?? '').trim().replace(/\./g, '_').toUpperCase();
    return TEAM_MANAGER_ROLE_KEYS.has(normalized);
  });
}

export interface DiagnosticCenterTeamBranchContext {
  branchId?: string | null;
  assignedBranchId?: string | null;
  branchIds?: readonly string[];
}

/**
 * Resolve personnel scope independently from finance/analytics access.
 * A finance role must not widen a branch manager's team visibility.
 *
 * Returns undefined for organization-wide leadership, null when no safe
 * branch/management scope can be proven, or the selected branch ID.
 */
export function resolveDiagnosticCenterTeamBranchId(
  roleKeys: readonly unknown[],
  context: DiagnosticCenterTeamBranchContext,
): string | null | undefined {
  const normalized = roleKeys
    .map((roleKey) => String(roleKey ?? '').trim().replace(/\./g, '_').toUpperCase())
    .filter(Boolean);

  const organizationManagers = new Set([
    'OWNER', 'ADMIN', 'DIRECTOR', 'ORG_OWNER', 'ORG_ADMIN', 'ORG_DIRECTOR',
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_DIRECTOR',
  ]);
  if (normalized.some((key) => organizationManagers.has(key))) return undefined;

  const branchManagers = new Set(['MANAGER', 'ORG_MANAGER', 'DIAGNOSTIC_MANAGER']);
  if (!normalized.some((key) => branchManagers.has(key))) return null;

  const selectedBranchId = String(context.branchId || context.assignedBranchId || '').trim();
  const assignedBranchIds = new Set((context.branchIds || []).map((id) => String(id).trim()).filter(Boolean));
  if (!selectedBranchId || !assignedBranchIds.has(selectedBranchId)) return null;
  return selectedBranchId;
}


const DIAGNOSTIC_CATALOG_MANAGER_ROLE_KEYS = new Set([
  'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_DIRECTOR',
  'OWNER', 'ADMIN', 'DIRECTOR',
  'ORG_OWNER', 'ORG_ADMIN', 'ORG_DIRECTOR',
]);

/** Only organization-wide diagnostic leadership may mutate the center-wide catalogue/pricing. */
export function canManageDiagnosticCenterCatalogRoleKeys(roleKeys: readonly unknown[]): boolean {
  return roleKeys.some((roleKey) => {
    const normalized = String(roleKey ?? '').trim().replace(/\\./g, '_').toUpperCase();
    return DIAGNOSTIC_CATALOG_MANAGER_ROLE_KEYS.has(normalized);
  });
}
