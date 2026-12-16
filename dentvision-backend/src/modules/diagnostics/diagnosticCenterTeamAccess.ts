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
    'OWNER', 'ADMIN', 'DIRECTOR', 'ORG_OWNER', 'ORG_ADMIN',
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
