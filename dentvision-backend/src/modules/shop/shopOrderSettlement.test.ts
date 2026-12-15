import { describe, expect, it } from 'vitest';
import { resolveShopOrderSettlementAllocations } from './shopOrderSettlement.js';

describe('shop order settlement allocation', () => {
  it('keeps each supplier and platform-owned merchandise in its own exact allocation', () => {
    const allocations = resolveShopOrderSettlementAllocations([
      { supplier_id: 'supplier-a', price: 1_000, quantity: 2 },
      { supplier_id: 'supplier-b', price: '250.00', quantity: 1 },
      { supplier_id: null, price: 500, quantity: 1 },
    ], 275_000n);

    expect(allocations).toEqual([
      { sellerType: 'SUPPLIER', sellerId: 'supplier-a', amountMinor: 200_000n },
      { sellerType: 'SUPPLIER', sellerId: 'supplier-b', amountMinor: 25_000n },
      { sellerType: 'PLATFORM', sellerId: 'system', amountMinor: 50_000n },
    ]);
    expect(allocations?.reduce((sum, row) => sum + row.amountMinor, 0n)).toBe(275_000n);
  });

  it('rejects when item snapshots do not reconcile to the immutable order total', () => {
    expect(resolveShopOrderSettlementAllocations([
      { supplier_id: 'supplier-a', price: 1_000, quantity: 2 },
    ], 199_999n)).toBeNull();
  });

  it('rejects malformed, negative, fractional-quantity and unsafe seller lines', () => {
    expect(resolveShopOrderSettlementAllocations([{ supplier_id: 'supplier-a', price: -1, quantity: 1 }], 0n)).toBeNull();
    expect(resolveShopOrderSettlementAllocations([{ supplier_id: 'supplier-a', price: 1, quantity: 1.5 }], 100n)).toBeNull();
    expect(resolveShopOrderSettlementAllocations([{ supplier_id: 'supplier-a', price: '1.001', quantity: 1 }], 100n)).toBeNull();
    expect(resolveShopOrderSettlementAllocations([{ supplier_id: 'x'.repeat(129), price: 1, quantity: 1 }], 100n)).toBeNull();
  });
});
