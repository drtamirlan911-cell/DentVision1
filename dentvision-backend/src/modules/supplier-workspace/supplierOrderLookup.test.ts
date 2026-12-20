import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSupplierOrderCandidatesQuery } from './supplierOrderLookup.js';

describe('supplier order candidate lookup', () => {
  it('applies the 200-order limit after matching the seller line snapshot', () => {
    const query = buildSupplierOrderCandidatesQuery('supplier-a', ['product-a', 'product-b']);

    expect(query.sql).toContain('FROM "orders" AS o');
    expect(query.sql).toContain('jsonb_array_elements');
    expect(query.sql).toContain('line.value->>\'supplier_id\'');
    expect(query.sql).toContain('line.value->>\'supplierId\'');
    expect(query.sql).toContain('ORDER BY o."createdAt" DESC');
    expect(query.sql).toContain('LIMIT ?');
    expect(query.values).toContain(200);
    expect(query.values).toContain('supplier-a');
    expect(query.values).toContain('product-a');
    expect(query.values).toContain('product-b');
    expect(query.sql.indexOf('WHERE EXISTS')).toBeLessThan(query.sql.indexOf('LIMIT 200'));
  });

  it('preserves legacy seller ownership without overriding explicit line snapshots', () => {
    const query = buildSupplierOrderCandidatesQuery('supplier-a', ['legacy-product']);

    expect(query.sql).toContain('NULLIF(BTRIM(o."supplierId"), \'\') =');
    expect(query.sql).toContain('NULLIF(BTRIM(o."supplierId"), \'\') IS NULL');
    expect(query.sql).toContain('line.value->>\'productId\'');
    expect(query.values).toContain('legacy-product');
  });

  it('supports an exact time window without applying the dashboard page limit', () => {
    const from = new Date('2026-11-22T00:00:00.000Z');
    const before = new Date('2026-12-20T00:00:00.000Z');
    const query = buildSupplierOrderCandidatesQuery('supplier-a', ['product-a'], {
      createdAtFrom: from,
      createdAtBefore: before,
      limit: null,
    });

    expect(query.sql).toContain('o."createdAt" >=');
    expect(query.sql).toContain('o."createdAt" <');
    expect(query.sql).not.toContain('LIMIT');
    expect(query.values).toContain(from);
    expect(query.values).toContain(before);
    expect(query.values).toContain('supplier-a');
    expect(query.values).toContain('product-a');
  });

  it('keeps seller and product identifiers parameterized', () => {
    const unsafe = "sku-a'); DELETE FROM orders; --";
    const query = buildSupplierOrderCandidatesQuery("seller'); --", [unsafe]);

    expect(query.sql).not.toContain(unsafe);
    expect(query.sql).not.toContain("seller'); --");
    expect(query.values).toContain(unsafe);
    expect(query.values).toContain("seller'); --");
  });

  it('does not emit an empty IN clause when a supplier has no current products', () => {
    const query = buildSupplierOrderCandidatesQuery('supplier-a', []);

    expect(query.sql).not.toContain('IN ()');
    expect(query.values).toContain('supplier-a');
  });

  it('wires the supplier dashboard to the seller-scoped candidate query', () => {
    const dashboard = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/supplierDashboard.ts'),
      'utf8',
    );

    expect(dashboard).toContain('buildSupplierOrderCandidatesQuery(supplierId, [...productIds])');
    expect(dashboard).toContain('where: { id: { in: candidateOrderIds } }');

    // Other dashboard queries (for example shipment history) may have their
    // own limits. Assert only that the supplier-scoped order fetch does not
    // apply a second global 200-row cap after candidate selection.
    const orderFetchStart = dashboard.indexOf('const orders = candidateOrderIds.length > 0');
    const orderFetchEnd = dashboard.indexOf('const shipments = orders.length > 0', orderFetchStart);
    expect(orderFetchStart).toBeGreaterThanOrEqual(0);
    expect(orderFetchEnd).toBeGreaterThan(orderFetchStart);
    expect(dashboard.slice(orderFetchStart, orderFetchEnd)).not.toContain('take: 200');
  });
});
