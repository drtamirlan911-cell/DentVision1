/** Supplier scope values accepted by the router and workspace switcher. */
export function isSupplierWorkspaceScope(scopeType: unknown): boolean {
  const normalized = String(scopeType || '').trim().toUpperCase()
  return normalized === 'SUPPLIER' || normalized === 'SUPPLIER_COMPANY'
}

export type SupplierWorkspaceTab =
  | 'overview'
  | 'sales'
  | 'stock'
  | 'returns'
  | 'ads'
  | 'analytics'
  | 'finance'
  | 'delivery'
  | 'catalog'
  | 'team'
  | 'profile';

const BASE_TABS = new Set<SupplierWorkspaceTab>([
  'overview',
  'sales',
  'stock',
  'returns',
  'ads',
  'analytics',
  'catalog',
  'profile',
]);

/** A tab is a view of the active supplier workspace, never an independent permission grant. */
export function canAccessSupplierWorkspaceTab(
  value: string | null | undefined,
  role: string | null | undefined,
): value is SupplierWorkspaceTab {
  if (!value) return false;
  const normalizedRole = String(role || '').trim().toLowerCase();

  if (BASE_TABS.has(value as SupplierWorkspaceTab)) return true;
  if (value === 'finance' || value === 'delivery') return normalizedRole === 'owner' || normalizedRole === 'manager';
  if (value === 'team') return normalizedRole === 'owner';
  return false;
}

/** Resolve the URL tab only after the active supplier role is known. */
export function resolveSupplierWorkspaceTab(
  requestedTab: string | null | undefined,
  role: string | null | undefined,
): SupplierWorkspaceTab {
  return canAccessSupplierWorkspaceTab(requestedTab, role) ? requestedTab : 'overview';
}
