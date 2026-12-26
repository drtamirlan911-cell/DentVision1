import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  projectSupplierAnalyticsForRole,
  projectSupplierDashboardForRole,
  projectSupplierInsightsForRole,
  type SupplierInsight,
} from './supplierDashboard.js';

const insights: SupplierInsight[] = [
  { id: 'stock-1', type: 'stock', severity: 'warning', title: 'Stock', message: 'Stock warning' },
  { id: 'demand-1', type: 'demand', severity: 'success', title: 'Demand', message: 'Demand growth', metric: 25 },
  { id: 'price-1', type: 'price', severity: 'info', title: 'Price', message: 'Market price comparison' },
  { id: 'rating-1', type: 'rating', severity: 'warning', title: 'Rating', message: 'Rating warning' },
  { id: 'return-1', type: 'return', severity: 'warning', title: 'Returns', message: 'Open disputes', metric: 2 },
  { id: 'promo-1', type: 'promo', severity: 'info', title: 'Promotion', message: 'Promotion tip' },
];

const noOverrides = { allowed: [], denied: [] };

describe('supplier insight access boundary', () => {
  it('hides demand and open-return signals from catalogue-only seller access', () => {
    const projected = projectSupplierInsightsForRole(insights, 'seller', noOverrides);
    expect(projected.map((item) => item.type)).toEqual(['stock', 'price', 'rating', 'promo']);
    expect(projected.some((item) => item.id === 'demand-1' || item.id === 'return-1')).toBe(false);
  });

  it('allows owner and manager roles to read order-derived insight aggregates', () => {
    expect(projectSupplierInsightsForRole(insights, 'owner', noOverrides)).toEqual(insights);
    expect(projectSupplierInsightsForRole(insights, 'manager', noOverrides)).toEqual(insights);
  });

  it('honours explicit organization-scoped ALLOW and DENY for orders.read', () => {
    expect(projectSupplierInsightsForRole(insights, 'seller', {
      allowed: ['orders.read'],
      denied: [],
    })).toEqual(insights);
    expect(projectSupplierInsightsForRole(insights, 'manager', {
      allowed: ['orders.read'],
      denied: ['orders.read'],
    }).map((item) => item.type)).toEqual(['stock', 'price', 'rating', 'promo']);
  });

  it('applies the same policy to dashboard-embedded recommendations', () => {
    const dashboard = {
      kpis: { productCount: 4, orders30: 8, balanceMinor: '10000' },
      insights,
      orders: [{ id: 'order-1', buyerName: 'Buyer' }],
      returns: [{ id: 'return-1', reason: 'Private reason' }],
      payouts: [{ id: 'payout-1', amount: '1000' }],
      demandTop: [{ id: 'demand-1', type: 'demand', metric: 25 }],
    };

    const seller = projectSupplierDashboardForRole(dashboard, 'seller', noOverrides);
    expect(seller.insights.map((item) => item.type)).toEqual(['stock', 'price', 'rating', 'promo']);
    expect(seller).not.toHaveProperty('orders');
    expect(seller).not.toHaveProperty('returns');
    expect(seller).not.toHaveProperty('payouts');
    expect(seller).not.toHaveProperty('demandTop');
    expect(seller.kpis).not.toHaveProperty('balanceMinor');
    const manager = projectSupplierDashboardForRole(dashboard, 'manager', noOverrides);
    expect(manager.insights).toEqual(insights);
    expect(manager.demandTop).toEqual([{ id: 'demand-1', type: 'demand', metric: 25 }]);

    const allowedSeller = projectSupplierDashboardForRole(dashboard, 'seller', { allowed: ['orders.read'], denied: [] });
    expect(allowedSeller.demandTop).toEqual([{ id: 'demand-1', type: 'demand', metric: 25 }]);

    const deniedManager = projectSupplierDashboardForRole(dashboard, 'manager', { allowed: ['orders.read'], denied: ['orders.read'] });
    expect(deniedManager).not.toHaveProperty('demandTop');
  });

  it('applies orders.read to order-derived insights in standalone analytics', () => {
    const analytics = {
      revenue30: 250000,
      salesCount: 8,
      insights,
    };

    const seller = projectSupplierAnalyticsForRole(analytics, 'seller', noOverrides);
    expect(seller).not.toHaveProperty('revenue30');
    expect((seller.insights as SupplierInsight[]).map((item) => item.type))
      .toEqual(['stock', 'price', 'rating', 'promo']);

    const allowedSeller = projectSupplierAnalyticsForRole(analytics, 'seller', {
      allowed: ['orders.read'],
      denied: [],
    });
    expect(allowedSeller.insights).toEqual(insights);

    const deniedManager = projectSupplierAnalyticsForRole(analytics, 'manager', {
      allowed: ['orders.read'],
      denied: ['orders.read'],
    });
    expect((deniedManager.insights as SupplierInsight[]).map((item) => item.type))
      .toEqual(['stock', 'price', 'rating', 'promo']);
  });

  it('wires the standalone insights endpoint through effective permission projection', () => {
    const routes = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'),
      'utf8',
    );
    const start = routes.indexOf("supplierWorkspaceRouter.get('/insights'");
    const end = routes.indexOf("supplierWorkspaceRouter.get('/orders'", start);
    const route = routes.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('getSupplierScopedPermissionOverrides(req)');
    expect(route).toContain('projectSupplierInsightsForRole(insights, req.user!.supplierRole, overrides)');
  });

  it('limits demand aggregation to seller-owned order lines and selects no customer identity fields', () => {
    const dashboard = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/supplierDashboard.ts'),
      'utf8',
    );
    const start = dashboard.indexOf('export async function buildSupplierInsights');
    const end = dashboard.indexOf('export async function buildSupplierDashboard', start);
    const insightBuilder = dashboard.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(insightBuilder).toContain('buildSupplierOrderCandidatesQuery(supplierId, productIds, {');
    expect(insightBuilder).toContain('select: { items: true, createdAt: true, supplierId: true }');
    expect(insightBuilder).not.toContain('where: { createdAt: { gte: recentFrom } }');
    expect(insightBuilder).not.toContain('where: { createdAt: { gte: prevFrom, lt: prevTo } }');
  });
});
