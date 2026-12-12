export interface DiagnosticsNavigationItem { id: string; orgType?: string; platformRole?: string }
export interface DiagnosticsNavigationContext { scopeType?: string | null; platformRole?: string | null; permissions: readonly string[] }
const PARTNER_HIDDEN_DISCOVERY_ITEMS = new Set(['centers', 'laboratories']);
const WORK_QUEUE_ITEMS = new Set(['dashboard', 'referrals', 'patients', 'results', 'calendar']);
function hasAny(permissions: ReadonlySet<string>, ...required: string[]): boolean {
  return required.some(permission => permissions.has(permission));
}
/** Permission-aware visibility for the secondary diagnostics navigation. */
export function canShowDiagnosticsNavigationItem(item: DiagnosticsNavigationItem, context: DiagnosticsNavigationContext): boolean {
  const scopeType = String(context.scopeType || '').trim().toUpperCase();
  const platformRole = String(context.platformRole || '').trim().toLowerCase();
  const permissions = new Set(context.permissions);
  const isLaboratory = ['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'].includes(scopeType);
  const isReceivingOrganization = scopeType === 'DIAGNOSTIC_CENTER' || isLaboratory;
  const canReadDiagnostics = hasAny(permissions, 'diagnostics.read', 'diagnostics.manage');
  const canReadLaboratory = hasAny(permissions, 'lab.read', 'lab.manage');
  const canReadWorkQueue = canReadDiagnostics || canReadLaboratory;
  if (item.platformRole) return item.platformRole.toLowerCase() === platformRole;
  if (item.id === 'cashier') return isReceivingOrganization && canReadDiagnostics && permissions.has('billing.manage');
  if (item.orgType === 'PARTNER_FINANCE') return isReceivingOrganization && permissions.has('billing.read');
  if (item.orgType === 'LABORATORY') return isLaboratory && canReadLaboratory;
  if (item.orgType === 'DIAGNOSTIC_CENTER') return scopeType === 'DIAGNOSTIC_CENTER' && canReadDiagnostics;
  if (item.orgType) return item.orgType === scopeType;
  if (isReceivingOrganization && PARTNER_HIDDEN_DISCOVERY_ITEMS.has(item.id)) return false;
  if (PARTNER_HIDDEN_DISCOVERY_ITEMS.has(item.id)) {
    return (!scopeType || scopeType === 'CLINIC') && canReadDiagnostics;
  }
  if (item.id === 'register') return scopeType === 'CLINIC' && permissions.has('diagnostics.write');
  if (WORK_QUEUE_ITEMS.has(item.id)) return canReadWorkQueue;
  if (item.id === 'statistics') {
    if (scopeType === 'CLINIC') return permissions.has('analytics.read') && canReadDiagnostics;
    return permissions.has('analytics.read');
  }
  if (item.id === 'settings') return scopeType === 'CLINIC' && permissions.has('settings.manage');
  return true;
}


/** Match the current diagnostics route without making parent routes active on every child route. */
export function isDiagnosticsNavigationActive(pathname: string, targetPath: string): boolean {
  const target = targetPath.replace(/\/+$/, '') || '/';
  // The diagnostics overview is an index destination, not a parent tab.
  // Child pages must activate only their own route entry.
  if (target === '/' || target === '/diagnostics') return pathname === target;
  return pathname === target || pathname.startsWith(`${target}/`);
}

/** The centre/laboratory entry adopts the active workspace's real primary task label. */
export function resolveDiagnosticsWorkspaceNavigationLabel(
  itemId: string,
  primaryWorkspaceLabel: string,
  fallbackLabel: string,
): string {
  return itemId === 'center-dashboard' || itemId === 'lab-dashboard'
    ? primaryWorkspaceLabel || fallbackLabel
    : fallbackLabel;
}


/**
 * A confirmed partner membership may hold a scoped workbench permission even
 * when the legacy global page list omits the generic diagnostics shell page.
 * Allow the shell only for the matching organization type and its own
 * read/manage capability; a stale clinic/global permission is not enough.
 */
export function canAccessDiagnosticsWorkspaceShell(context: {
  scopeType?: string | null;
  hasPageAccess: boolean;
  permissions: readonly string[];
}): boolean {
  const scopeType = String(context.scopeType || '').trim().toUpperCase();
  const permissions = new Set(context.permissions);
  if (scopeType === 'DIAGNOSTIC_CENTER') {
    // Partner page grants are not sufficient on their own: the active
    // organization must still carry its own diagnostics or billing capability.
    return hasAny(permissions, 'diagnostics.read', 'diagnostics.manage', 'billing.read', 'billing.manage');
  }
  if (['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'].includes(scopeType)) {
    // Finance-only lab roles receive billing permissions, not production lab.read.
    return hasAny(permissions, 'lab.read', 'lab.manage', 'billing.read', 'billing.manage');
  }
  // Clinic/public diagnostics retains its explicit server-page gate. A stale
  // clinic permission cannot grant the shell to an unrelated partner scope.
  return context.hasPageAccess && (!scopeType || scopeType === 'CLINIC');
}
