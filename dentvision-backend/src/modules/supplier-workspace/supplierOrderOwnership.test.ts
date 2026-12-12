import { describe, expect, it } from 'vitest';
import {
  areAllSupplierShipmentsDelivered,
  getOrderSupplierIds,
  orderHasSupplierLine,
} from './supplierOrderOwnership.js';

describe('supplier order-line ownership', () => {
  it('allows each seller to act only on its own line in a multi-supplier order', () => {
    const orderItems = [
      { product_id: 'product-a', supplier_id: 'supplier-a' },
      { product_id: 'product-b', supplier_id: 'supplier-b' },
    ];
    // The order-level supplier pointer may identify supplier A only; it is not
    // used as proof that every line belongs to A.
    expect(orderHasSupplierLine(orderItems, 'supplier-a', new Set(['product-a']))).toBe(true);
    expect(orderHasSupplierLine(orderItems, 'supplier-b', new Set(['product-b']))).toBe(true);
    expect(orderHasSupplierLine(orderItems, 'supplier-c', new Set(['product-c']))).toBe(false);
  });

  it('uses the persisted seller snapshot even if the product is no longer in the live catalogue', () => {
    expect(orderHasSupplierLine(
      [{ product_id: 'archived-product', supplier_id: 'supplier-b' }],
      'supplier-b',
      new Set(),
    )).toBe(true);
    expect(orderHasSupplierLine(
      [{ product_id: 'archived-product', supplier_id: 'supplier-b' }],
      'supplier-a',
      new Set(['archived-product']),
    )).toBe(false);
  });

  it('uses live product ownership only for legacy lines without a seller snapshot', () => {
    expect(orderHasSupplierLine([{ product_id: 'legacy-product' }], 'supplier-a', new Set(['legacy-product']))).toBe(true);
    expect(orderHasSupplierLine([{ product_id: 'legacy-product' }], 'supplier-b', new Set())).toBe(false);
  });

  it('keeps the historical order supplier as owner of legacy lines after catalogue ownership changes', () => {
    const legacyItems = [{ product_id: 'archived-product' }];
    expect(orderHasSupplierLine(legacyItems, 'supplier-a', new Set(), 'supplier-a')).toBe(true);
    expect(orderHasSupplierLine(legacyItems, 'supplier-b', new Set(['archived-product']), 'supplier-a')).toBe(false);
  });



  it('fails closed for malformed items and missing supplier context', () => {
    expect(orderHasSupplierLine(null, 'supplier-a', new Set(['product-a']))).toBe(false);
    expect(orderHasSupplierLine(['not-an-object', null], 'supplier-a', new Set(['product-a']))).toBe(false);
    expect(orderHasSupplierLine([{ supplier_id: 'supplier-a' }], '', new Set())).toBe(false);
  });
});

describe('multi-supplier order completion', () => {
  const orderItems = [
    { product_id: 'product-a', supplier_id: 'supplier-a' },
    { product_id: 'product-b', supplier_id: 'supplier-b' },
    { product_id: 'product-c', supplier_id: 'supplier-a' },
  ];

  it('deduplicates suppliers from the persisted order-line snapshots', () => {
    expect(getOrderSupplierIds(orderItems, 'legacy-primary')).toEqual(['supplier-a', 'supplier-b']);
  });

  it('includes the legacy primary seller when legacy and snapshotted lines are mixed', () => {
    const mixedItems = [
      { product_id: 'product-a', supplier_id: 'supplier-a' },
      { product_id: 'legacy-product' },
    ];
    expect(getOrderSupplierIds(mixedItems, 'supplier-primary')).toEqual(['supplier-a', 'supplier-primary']);
    expect(areAllSupplierShipmentsDelivered(mixedItems, [
      { supplierId: 'supplier-a', status: 'delivered' },
    ], 'supplier-primary')).toBe(false);
  });



  it('does not complete an order while any seller shipment is missing or in transit', () => {
    expect(areAllSupplierShipmentsDelivered(orderItems, [
      { supplierId: 'supplier-a', status: 'delivered' },
    ])).toBe(false);
    expect(areAllSupplierShipmentsDelivered(orderItems, [
      { supplierId: 'supplier-a', status: 'delivered' },
      { supplierId: 'supplier-b', status: 'shipped' },
    ])).toBe(false);
  });

  it('completes only when every represented supplier has delivered', () => {
    expect(areAllSupplierShipmentsDelivered(orderItems, [
      { supplierId: 'supplier-a', status: 'delivered' },
      { supplierId: 'supplier-b', status: 'DELIVERED' },
    ])).toBe(true);
  });

  it('retains single-supplier behavior for legacy order snapshots', () => {
    expect(getOrderSupplierIds([{ product_id: 'legacy-product' }], 'supplier-a')).toEqual(['supplier-a']);
    expect(areAllSupplierShipmentsDelivered(
      [{ product_id: 'legacy-product' }],
      [{ supplierId: 'supplier-a', status: 'delivered' }],
      'supplier-a',
    )).toBe(true);
  });

  it('fails closed when no seller or shipment evidence exists', () => {
    expect(getOrderSupplierIds([{ product_id: 'platform-item', supplier_id: null }])).toEqual([]);
    expect(areAllSupplierShipmentsDelivered(orderItems, null)).toBe(false);
  });
});
