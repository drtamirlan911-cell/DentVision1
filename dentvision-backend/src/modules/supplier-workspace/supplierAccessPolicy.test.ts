import { describe, expect, it } from 'vitest';
import {
  canSupplierWorkspacePermission,
  resolveSupplierWorkspacePermissions,
} from './supplierAccessPolicy.js';

const noOverrides = { allowed: [], denied: [] };

describe('supplier workspace permission policy', () => {
  it('keeps owner, manager and seller baselines distinct', () => {
    expect(canSupplierWorkspacePermission('owner', 'shop.write', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('owner', 'shop.read', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('owner', 'billing.manage', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('owner', 'staff.manage', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('owner', 'orders.read', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('owner', 'orders.manage', noOverrides)).toBe(true);

    expect(canSupplierWorkspacePermission('manager', 'shop.write', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('manager', 'shop.read', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('manager', 'orders.read', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('manager', 'orders.manage', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('manager', 'billing.read', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('manager', 'staff.manage', noOverrides)).toBe(false);

    expect(canSupplierWorkspacePermission('seller', 'shop.read', noOverrides)).toBe(true);
    expect(canSupplierWorkspacePermission('seller', 'shop.write', noOverrides)).toBe(false);
    expect(canSupplierWorkspacePermission('seller', 'billing.read', noOverrides)).toBe(false);
    expect(canSupplierWorkspacePermission('seller', 'staff.manage', noOverrides)).toBe(false);
    expect(canSupplierWorkspacePermission('seller', 'orders.read', noOverrides)).toBe(false);
    expect(canSupplierWorkspacePermission('seller', 'orders.manage', noOverrides)).toBe(false);
  });

  it('allows a scoped ALLOW to add only the granted capability', () => {
    const overrides = {
      allowed: ['shop.write', 'billing.read', 'staff.manage'],
      denied: [],
    };

    expect(canSupplierWorkspacePermission('seller', 'shop.write', overrides)).toBe(true);
    expect(canSupplierWorkspacePermission('seller', 'billing.read', overrides)).toBe(true);
    expect(canSupplierWorkspacePermission('seller', 'billing.manage', overrides)).toBe(false);
    expect(canSupplierWorkspacePermission('seller', 'staff.manage', overrides)).toBe(true);
  });

  it('applies DENY after role grants and ALLOW exceptions', () => {
    const overrides = {
      allowed: ['shop.manage', 'billing.manage'],
      denied: ['shop.write', 'billing.read'],
    };

    expect(canSupplierWorkspacePermission('manager', 'shop.write', overrides)).toBe(false);
    expect(canSupplierWorkspacePermission('manager', 'billing.manage', overrides)).toBe(false);
  });

  it('does not let a manage override bypass an explicit manage denial', () => {
    const permissions = resolveSupplierWorkspacePermissions('owner', {
      allowed: ['shop.manage'],
      denied: ['shop.manage'],
    });

    expect(permissions).not.toContain('shop.manage');
    expect(canSupplierWorkspacePermission('owner', 'shop.write', {
      allowed: ['shop.manage'],
      denied: ['shop.manage'],
    })).toBe(false);
  });

  it('separates order PII visibility from catalog read and order mutation', () => {
    const readOnly = { allowed: ['orders.read'], denied: [] };
    expect(canSupplierWorkspacePermission('seller', 'orders.read', readOnly)).toBe(true);
    expect(canSupplierWorkspacePermission('seller', 'orders.manage', readOnly)).toBe(false);
    expect(canSupplierWorkspacePermission('seller', 'orders.read', {
      allowed: ['orders.manage'],
      denied: ['orders.read'],
    })).toBe(false);
  });

  it('keeps finance read and payout mutation as separate capabilities', () => {
    const readOnly = { allowed: ['billing.read'], denied: [] };
    expect(canSupplierWorkspacePermission('seller', 'billing.read', readOnly)).toBe(true);
    expect(canSupplierWorkspacePermission('seller', 'billing.manage', readOnly)).toBe(false);
  });

  it('fails closed for unknown supplier roles', () => {
    expect(canSupplierWorkspacePermission('unknown', 'shop.write', noOverrides)).toBe(false);
    expect(canSupplierWorkspacePermission(undefined, 'staff.manage', noOverrides)).toBe(false);
  });
});
