import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canViewSupplierFinance, projectSupplierAnalyticsForRole, projectSupplierDashboardForRole } from './supplierDashboard.js';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const dashboard = read('dentvision-backend/src/modules/supplier-workspace/supplierDashboard.ts');
const routes = read('dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts');
const ui = read('src/pages/supplier/SupplierWorkspace.tsx');

describe('Supplier finance availability contract', () => {
  it('uses payout-aware available balance while preserving the full accounting balance', () => {
    expect(dashboard).toContain("import { availableBalanceMinor } from '../finance/payout.service.js'");
    expect(dashboard).toContain('availableBalanceMinor(wallet.id)');
    expect(dashboard).toContain('balanceMinor: availableBalance.toString()');
    expect(dashboard).toContain('accountingBalanceMinor: wallet.balance.toString()');
    expect(dashboard).toContain("where: { walletId: wallet.id }");
    expect(dashboard).toContain('payouts: payouts.map((payout)');
  });

  it('loads payout history only for the active supplier wallet', () => {
    const start = routes.indexOf("supplierWorkspaceRouter.get('/dashboard'");
    const end = routes.indexOf("supplierWorkspaceRouter.get('/insights'", start);
    const route = routes.slice(start, end);
    expect(route).toContain('buildSupplierDashboard(req.user!.supplierId!)');
    expect(route).toContain('serializeBigInt(roleScopedData)');
    expect(route).not.toContain('req.query.supplierId');
  });

  it('shows accounting and withdrawable balances separately and submits only available funds', () => {
    expect(ui).toContain('isPositiveMinor(kpis.balanceMinor)');
    expect(ui).toContain('const balanceMinor = String(kpis.balanceMinor ??');
    expect(ui).toContain('api.supplierWs.requestPayout(token, { amountMinor: balanceMinor }, idempotencyKey)');
    expect(ui).toContain('Учётный баланс');
    expect(ui).toContain('Доступно к выплате');
    expect(ui).toContain('История выплат');
    expect(ui).toContain('(dash.payouts as any[]).slice(0, 10).map');
  });
  it('protects the wallet endpoint and role-projects dashboard and analytics responses', () => {
    const walletStart = routes.indexOf("supplierWorkspaceRouter.get('/wallet'");
    const walletEnd = routes.indexOf('supplierWorkspaceRouter.', walletStart + 1);
    const walletRoute = routes.slice(walletStart, walletEnd);
    expect(walletRoute).toContain("supplierWorkspaceRouter.get('/wallet', requireSupplierBillingRead");

    const dashboardStart = routes.indexOf("supplierWorkspaceRouter.get('/dashboard'");
    const dashboardEnd = routes.indexOf("supplierWorkspaceRouter.get('/insights'", dashboardStart);
    const dashboardRoute = routes.slice(dashboardStart, dashboardEnd);
    expect(dashboardRoute).toContain('projectSupplierDashboardForRole(data, req.user!.supplierRole, overrides)');

    const analyticsStart = routes.indexOf("supplierWorkspaceRouter.get('/analytics'");
    const analyticsEnd = routes.indexOf('// ─── Delivery Zones', analyticsStart);
    const analyticsRoute = routes.slice(analyticsStart, analyticsEnd);
    expect(analyticsRoute).toContain('projectSupplierAnalyticsForRole(analytics, req.user!.supplierRole, overrides)');
  });

  it('does not render financial KPIs in seller workspace views', () => {
    expect(ui).toContain("const canViewFinance = canAccessSupplierWorkspaceTab('finance', me?.myRole, me?.workspacePermissions)");
    expect(ui).toContain("const canWrite = hasSupplierWorkspacePermission('shop.write', me?.myRole, me?.workspacePermissions)");
    expect(ui).toContain("const canManageOrders = hasSupplierWorkspacePermission('orders.manage', me?.myRole, me?.workspacePermissions)");
    expect(ui).toContain('{canViewFinance && <StatCell icon={<Wallet size={16} />} label="К выплате"');
    expect(ui).toContain('{canViewFinance && <StatCell icon={<TrendingUp size={16} />} label="Выручка 30 дн"');
    expect(ui).toContain('{canViewFinance && <StatCell icon={<Wallet size={16} />} label="Заработано"');
  });

  it('keeps supplier financial figures and payout history private from seller and unknown roles', () => {
    const dashboard = {
      kpis: {
        balanceMinor: '12000',
        accountingBalanceMinor: '15000',
        earnedMinor: '50000',
        salesCount: 12,
        orders30: 4,
        revenue30: 82000,
        productCount: 9,
        currency: 'KZT',
        openReturns: 2,
      },
      payouts: [{ id: 'payout-1', amount: '3000', status: 'requested' }],
      orders: [{ id: 'order-1', buyerName: 'Buyer', delivery: { address: 'Sensitive street' } }],
      returns: [{ id: 'return-1', reason: 'Sensitive complaint' }],
    };

    expect(canViewSupplierFinance('owner')).toBe(true);
    expect(canViewSupplierFinance('manager')).toBe(true);
    expect(canViewSupplierFinance('seller')).toBe(false);
    expect(canViewSupplierFinance('unknown')).toBe(false);

    for (const role of ['seller', 'staff', 'unknown']) {
      const projected = projectSupplierDashboardForRole(dashboard, role);
      expect(projected.kpis).not.toHaveProperty('balanceMinor');
      expect(projected.kpis).not.toHaveProperty('accountingBalanceMinor');
      expect(projected.kpis).not.toHaveProperty('earnedMinor');
      expect(projected.kpis).not.toHaveProperty('revenue30');
      expect(projected.kpis).not.toHaveProperty('currency');
      expect(projected).not.toHaveProperty('payouts');
      expect(projected).not.toHaveProperty('orders');
      expect(projected).not.toHaveProperty('returns');
      expect(projected.kpis.orders30).toBe(4);
      expect(projected.kpis.productCount).toBe(9);
    }

    expect(projectSupplierDashboardForRole(dashboard, 'owner')).toEqual(dashboard);
    expect(projectSupplierDashboardForRole(dashboard, 'manager')).toEqual(dashboard);
    expect(projectSupplierDashboardForRole(dashboard, 'seller', { allowed: ['orders.read'], denied: [] }).orders).toEqual(dashboard.orders);
  });

  it('applies the same finance projection to standalone analytics', () => {
    const analytics = {
      balanceMinor: '12000',
      earnedMinor: '50000',
      revenue30: 82000,
      currency: 'KZT',
      salesCount: 12,
      productCount: 9,
      openReturns: 2,
    };
    const sellerAnalytics = projectSupplierAnalyticsForRole(analytics, 'seller');
    expect(sellerAnalytics).not.toHaveProperty('balanceMinor');
    expect(sellerAnalytics).not.toHaveProperty('earnedMinor');
    expect(sellerAnalytics).not.toHaveProperty('revenue30');
    expect(sellerAnalytics).not.toHaveProperty('currency');
    expect(sellerAnalytics.salesCount).toBe(12);
    expect(sellerAnalytics.productCount).toBe(9);
    expect(projectSupplierAnalyticsForRole(analytics, 'manager')).toEqual(analytics);
  });


  it('uses execute semantics for transaction-scoped supplier locks', () => {
    expect(routes).toMatch(/await tx\.\$executeRaw`SELECT pg_advisory_xact_lock/);
    expect(routes.match(/await tx\.\$executeRaw`SELECT pg_advisory_xact_lock/g)?.length || 0).toBeGreaterThanOrEqual(2);
    expect(routes).not.toMatch(/await tx\.\$queryRaw`SELECT pg_advisory_xact_lock/);
  });

});
