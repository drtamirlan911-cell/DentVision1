import { describe, expect, it } from 'vitest';

import { reconcileMedicalLabCashRegister } from './medicalLabCashRegister.service.js';

describe('medical laboratory cash register reconciliation', () => {
  it('matches partner-economics settlements with their successful payment rows', () => {
    const result = reconcileMedicalLabCashRegister([
      { id: 'tx-a', paymentId: 'payment-a', grossAmountMinor: 125050n, branchId: 'branch-a' },
      { id: 'tx-b', paymentId: 'payment-b', grossAmountMinor: 5000n, branchId: 'branch-b' },
    ], [
      { id: 'payment-a', refId: 'order-a', provider: 'kaspi', amount: 125050n, createdAt: new Date() },
      { id: 'payment-b', refId: 'order-b', provider: 'card', amount: 5000n, createdAt: new Date() },
    ]);

    expect(result.expectedPaidMinor).toBe('130050');
    expect(result.recordedPaidMinor).toBe('130050');
    expect(result.differenceMinor).toBe('0');
    expect(result.missingPaymentCount).toBe(0);
    expect(result.orphanPaymentCount).toBe(0);
    expect(result.amountMismatchCount).toBe(0);
    expect(result.byMethod.other.amountMinor).toBe('125050');
    expect(result.byMethod.card.count).toBe(1);
  });

  it('detects a missing Payment row, a paid Payment without ledger settlement and mismatched amounts', () => {
    const result = reconcileMedicalLabCashRegister([
      { id: 'tx-a', paymentId: 'payment-a', grossAmountMinor: 10000n, branchId: null },
      { id: 'tx-b', paymentId: 'payment-missing', grossAmountMinor: 20000n, branchId: null },
      { id: 'tx-c', paymentId: null, grossAmountMinor: 30000n, branchId: null },
    ], [
      { id: 'payment-a', refId: 'order-a', provider: 'cash', amount: 9000n, createdAt: new Date() },
      { id: 'payment-orphan', refId: 'order-orphan', provider: 'card', amount: 1000n, createdAt: new Date() },
    ]);

    expect(result.missingPaymentCount).toBe(2);
    expect(result.orphanPaymentCount).toBe(1);
    expect(result.amountMismatchCount).toBe(1);
    // Expected settlements include the three ledger operations (60,000); the
    // two payment rows total 10,000, including the orphan receipt.
    expect(result.differenceMinor).toBe('50000');
  });

  it('detects duplicate links and preserves exact large integer arithmetic', () => {
    const result = reconcileMedicalLabCashRegister([
      { id: 'tx-a', paymentId: 'payment-a', grossAmountMinor: 999999999999n, branchId: null },
      { id: 'tx-b', paymentId: 'payment-a', grossAmountMinor: 1n, branchId: null },
    ], [
      { id: 'payment-a', refId: 'order-a', provider: 'cash', amount: 1000000000000n, createdAt: new Date() },
    ]);

    expect(result.duplicatePaymentLinkCount).toBe(2);
    expect(result.missingPaymentCount).toBe(0);
    expect(result.amountMismatchCount).toBe(2);
    expect(result.differenceMinor).toBe('0');
  });
});
