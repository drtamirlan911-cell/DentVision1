import { permissionsSatisfy, permissionKeysBlockedBy } from '../../lib/permissions.js';
import type { ScopedPermissionOverrides } from '../../lib/resolvePermissions.js';

export type SupplierWorkspacePermission =
  | 'shop.read'
  | 'shop.write'
  | 'billing.read'
  | 'billing.manage'
  | 'staff.manage'
  | 'orders.read'
  | 'orders.manage';

const BASE_ROLE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  owner: ['shop.manage', 'billing.manage', 'staff.manage', 'orders.manage'],
  manager: ['shop.write', 'billing.manage', 'orders.manage'],
  seller: ['shop.read'],
};

/**
 * Resolve the supplier-member baseline plus organization-scoped personal
 * exceptions. DENY is applied after ALLOW so it always wins, and the same
 * action hierarchy used by the shared permission engine is retained.
 */
export function resolveSupplierWorkspacePermissions(
  role: string | null | undefined,
  overrides: ScopedPermissionOverrides = { allowed: [], denied: [] },
): string[] {
  const roleKey = String(role || '').trim().toLowerCase();
  const effective = new Set<string>(BASE_ROLE_PERMISSIONS[roleKey] || []);

  for (const key of overrides.allowed || []) {
    if (key) effective.add(key);
  }
  for (const deniedKey of overrides.denied || []) {
    for (const blockedKey of permissionKeysBlockedBy(deniedKey)) {
      effective.delete(blockedKey);
    }
  }

  return Array.from(effective);
}

export function canSupplierWorkspacePermission(
  role: string | null | undefined,
  required: SupplierWorkspacePermission,
  overrides: ScopedPermissionOverrides = { allowed: [], denied: [] },
): boolean {
  return permissionsSatisfy(new Set(resolveSupplierWorkspacePermissions(role, overrides)), required);
}
