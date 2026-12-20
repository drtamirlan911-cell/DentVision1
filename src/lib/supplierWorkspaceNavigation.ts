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
  'stock',
  'ads',
  'analytics',
  'catalog',
  'profile',
]);

const ROLE_BASELINES: Readonly<Record<string, readonly string[]>> = {
  owner: ['shop.manage', 'billing.manage', 'staff.manage', 'orders.manage'],
  manager: ['shop.write', 'billing.manage', 'orders.manage'],
  seller: ['shop.read'],
};

const ACTIONS_SATISFYING: Readonly<Record<string, readonly string[]>> = {
  read: ['read', 'write', 'delete', 'manage'],
  write: ['write', 'delete', 'manage'],
  delete: ['delete', 'manage'],
  manage: ['manage'],
};

/** Apply the same permission action hierarchy used by the backend policy. */
export function hasSupplierWorkspacePermission(
  required: string,
  role?: string | null,
  effectivePermissions?: readonly string[] | null,
): boolean {
  const grants = Array.isArray(effectivePermissions)
    ? effectivePermissions
    : ROLE_BASELINES[String(role || '').trim().toLowerCase()] || [];
  if (grants.includes('*') || grants.includes(required)) return true;

  const [domain, action, extra] = required.split('.');
  if (!domain || !action || extra) return false;
  return (ACTIONS_SATISFYING[action] || [action]).some((candidate) => grants.includes(`${domain}.${candidate}`));
}

/** Cashback rules are writable supplier configuration and use the same shop.write gate as the API. */
export function canManageSupplierCashbackRules(
  role: string | null | undefined,
  effectivePermissions?: readonly string[] | null,
): boolean {
  return hasSupplierWorkspacePermission('shop.write', role, effectivePermissions);
}

/** A tab is a view of the active supplier workspace, never an independent permission grant. */
export function canAccessSupplierWorkspaceTab(
  value: string | null | undefined,
  role: string | null | undefined,
  effectivePermissions?: readonly string[] | null,
): value is SupplierWorkspaceTab {
  if (!value) return false;
  if (BASE_TABS.has(value as SupplierWorkspaceTab)) return true;
  if (value === 'sales' || value === 'returns') return hasSupplierWorkspacePermission('orders.read', role, effectivePermissions);
  if (value === 'finance') return hasSupplierWorkspacePermission('billing.read', role, effectivePermissions);
  if (value === 'delivery') return hasSupplierWorkspacePermission('shop.write', role, effectivePermissions);
  if (value === 'team') return hasSupplierWorkspacePermission('staff.manage', role, effectivePermissions);
  return false;
}

/** Resolve the URL tab only after the active supplier role and permissions are known. */
export function resolveSupplierWorkspaceTab(
  requestedTab: string | null | undefined,
  role: string | null | undefined,
  effectivePermissions?: readonly string[] | null,
): SupplierWorkspaceTab {
  return canAccessSupplierWorkspaceTab(requestedTab, role, effectivePermissions) ? requestedTab : 'overview';
}
