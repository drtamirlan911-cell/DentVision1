import { describe, expect, it } from 'vitest';

import { reconcileMedicalLabCashRegister } from './medicalLabCashRegister.service.js';

describe('medical laboratory cash register reconciliation', () => {
  it('matches immutable test-price snapshots against successful payment rows', () => {
    const result = reconcileMedicalLabCashRegister([
      { id: 'order-a', expectedAmountMinor: 125050n, branchId: 'branch-a' },
      { id: 'order-b', expectedAmountMinor: 5000n, branchId: 'branch-b' },
    ], [
      { id: 'payment-a', refId: 'order-a', provider: 'kaspi', amount: 125050n, createdAt: new Date() },
      { id: 'payment-b', refId: 'order-b', provider: 'card', amount: 5000n, createdAt: new Date() },
    ]);

    expect(result.expectedPaidMinor).toBe('130050');
    expect(result.recordedPaidMinor).toBe('130050');
    expect(result.differenceMinor).toBe('0');
    expect(result.amountMismatchCount).toBe(0);
    expect(result.orphanPaymentCount).toBe(0);
    expect(result.byMethod.other.amountMinor).toBe('125050');
    expect(result.byMethod.card.count).toBe(1);
  });

  it('flags duplicate, orphaned and amount-mismatched successful payments', () => {
    const result = reconcileMedicalLabCashRegister([
      { id: 'order-a', expectedAmountMinor: 10000n, branchId: null },
      { id: 'order-b', expectedAmountMinor: 20000n, branchId: null },
    ], [
      { id: 'payment-a1', refId: 'order-a', provider: 'kaspi', amount: 9000n, createdAt: new Date() },
      { id: 'payment-a2', refId: 'order-a', provider: 'cash', amount: 9000n, createdAt: new Date() },
      { id: 'payment-orphan', refId: 'deleted-order', provider: 'card', amount: 1000n, createdAt: new Date() },
    ]);

    expect(result.duplicateReferenceCount).toBe(1);
    expect(result.orphanPaymentCount).toBe(1);
    expect(result.amountMismatchCount).toBe(1);
    expect(result.differenceMinor).toBe('11000');
  });

  it('does not expose money in minor-unit floating point arithmetic', () => {
    const result = reconcileMedicalLabCashRegister([
      { id: 'order-a', expectedAmountMinor: 999999999999n, branchId: null },
    ], [
      { id: 'payment-a', refId: 'order-a', provider: 'cash', amount: 999999999998n, createdAt: new Date() },
    ]);
    expect(result.differenceMinor).toBe('1');
  });
});
