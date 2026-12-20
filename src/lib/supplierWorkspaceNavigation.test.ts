import { describe, expect, it } from 'vitest';
import { canAccessSupplierWorkspaceTab, canManageSupplierCashbackRules, hasSupplierWorkspacePermission, isSupplierWorkspaceScope, resolveSupplierWorkspaceTab } from './supplierWorkspaceNavigation';

describe('supplier workspace URL tabs', () => {
  it('keeps ordinary operational tabs available to supplier roles', () => {
    for (const tab of ['overview', 'stock', 'ads', 'analytics', 'catalog', 'profile']) {
      expect(canAccessSupplierWorkspaceTab(tab, 'seller')).toBe(true);
      expect(resolveSupplierWorkspaceTab(tab, 'seller')).toBe(tab);
    }
  });

  it('requires orders.read for sales and returns and orders.manage for mutations', () => {
    expect(resolveSupplierWorkspaceTab('sales', 'owner')).toBe('sales');
    expect(resolveSupplierWorkspaceTab('returns', 'manager')).toBe('returns');
    expect(resolveSupplierWorkspaceTab('sales', 'seller')).toBe('overview');
    expect(resolveSupplierWorkspaceTab('returns', 'seller')).toBe('overview');
    expect(resolveSupplierWorkspaceTab('sales', 'seller', ['orders.read'])).toBe('sales');
    expect(resolveSupplierWorkspaceTab('returns', 'seller', [])).toBe('overview');
    expect(hasSupplierWorkspacePermission('orders.read', 'seller', ['orders.read'])).toBe(true);
    expect(hasSupplierWorkspacePermission('orders.manage', 'seller', ['orders.read'])).toBe(false);
    expect(hasSupplierWorkspacePermission('orders.manage', 'manager')).toBe(true);
  });

  it('allows delivery-zone management only for supplier owners and managers', () => {
    expect(resolveSupplierWorkspaceTab('delivery', 'owner')).toBe('delivery');
    expect(resolveSupplierWorkspaceTab('delivery', 'manager')).toBe('delivery');
    expect(resolveSupplierWorkspaceTab('delivery', 'seller')).toBe('overview');
    expect(canAccessSupplierWorkspaceTab('delivery', 'qc_specialist')).toBe(false);
  });

  it('loads cashback rules only for roles with effective shop.write permission', () => {
    expect(canManageSupplierCashbackRules('owner')).toBe(true);
    expect(canManageSupplierCashbackRules('manager')).toBe(true);
    expect(canManageSupplierCashbackRules('seller')).toBe(false);
    expect(canManageSupplierCashbackRules('seller', ['shop.write'])).toBe(true);
    expect(canManageSupplierCashbackRules('manager', ['shop.read'])).toBe(false);
  });

  it('allows team only for the supplier owner', () => {
    expect(resolveSupplierWorkspaceTab('team', 'owner')).toBe('team');
    expect(resolveSupplierWorkspaceTab('team', 'manager')).toBe('overview');
    expect(resolveSupplierWorkspaceTab('team', 'seller')).toBe('overview');
  });

  it('allows finance for owner and manager, but not seller', () => {
    expect(resolveSupplierWorkspaceTab('finance', 'owner')).toBe('finance');
    expect(resolveSupplierWorkspaceTab('finance', 'manager')).toBe('finance');
    expect(resolveSupplierWorkspaceTab('finance', 'seller')).toBe('overview');
  });

  it('uses effective scoped permissions instead of role titles when provided', () => {
    expect(resolveSupplierWorkspaceTab('finance', 'seller', ['billing.read'])).toBe('finance');
    expect(resolveSupplierWorkspaceTab('team', 'seller', ['staff.manage'])).toBe('team');
    expect(resolveSupplierWorkspaceTab('delivery', 'seller', ['shop.write'])).toBe('delivery');
  });

  it('respects DENY-projected permissions even when the baseline role is privileged', () => {
    expect(resolveSupplierWorkspaceTab('finance', 'manager', ['shop.write'])).toBe('overview');
    expect(resolveSupplierWorkspaceTab('team', 'owner', ['shop.manage', 'billing.manage'])).toBe('overview');
  });

  it('does not expose payout mutation from finance-read permission alone', () => {
    expect(hasSupplierWorkspacePermission('billing.read', 'seller', ['billing.read'])).toBe(true);
    expect(hasSupplierWorkspacePermission('billing.manage', 'seller', ['billing.read'])).toBe(false);
  });

  it('normalizes role casing and rejects unknown tabs', () => {
    expect(resolveSupplierWorkspaceTab('team', ' OWNER ')).toBe('team');
    expect(resolveSupplierWorkspaceTab('unknown', 'owner')).toBe('overview');
    expect(resolveSupplierWorkspaceTab(null, 'owner')).toBe('overview');
  });
});


describe('supplier workspace scope compatibility', () => {
  it('accepts both canonical supplier scope variants used by the application router', () => {
    expect(isSupplierWorkspaceScope('SUPPLIER')).toBe(true);
    expect(isSupplierWorkspaceScope('SUPPLIER_COMPANY')).toBe(true);
    expect(isSupplierWorkspaceScope(' supplier_company ')).toBe(true);
  });

  it('does not treat unrelated partner workspaces as suppliers', () => {
    for (const scope of ['DIAGNOSTIC_CENTER', 'LABORATORY', 'EMPLOYER', 'CLINIC', null, undefined]) {
      expect(isSupplierWorkspaceScope(scope)).toBe(false);
    }
  });
});
