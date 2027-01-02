import { describe, expect, it } from 'vitest';

import { reconcileDentalLabDirectOrderPayments } from './dentalLabDirectOrderFinance.js';

describe('dental lab direct-order cash reconciliation', () => {
  it('matches paid B2B order totals and separates payment methods', () => {
    const result = reconcileDentalLabDirectOrderPayments([
      { id: 'o1', acceptedAmountMinor: 125000n },
      { id: 'o2', acceptedAmountMinor: 50000n },
    ], [
      { id: 'p1', refId: 'o1', provider: 'cash', amount: 125000n, createdAt: new Date() },
      { id: 'p2', refId: 'o2', provider: 'card', amount: 50000n, createdAt: new Date() },
    ]);
    expect(result.expectedPaidMinor).toBe('175000');
    expect(result.recordedPaidMinor).toBe('175000');
    expect(result.differenceMinor).toBe('0');
    expect(result.missingPaymentCount).toBe(0);
    expect(result.byMethod.cash.amountMinor).toBe('125000');
    expect(result.byMethod.card.count).toBe(1);
  });

  it('detects missing, orphaned, duplicated and amount-mismatched payments', () => {
    const result = reconcileDentalLabDirectOrderPayments([
      { id: 'o1', acceptedAmountMinor: 10000n },
      { id: 'o2', acceptedAmountMinor: 20000n },
    ], [
      { id: 'p1', refId: 'o1', provider: 'cash', amount: 9000n, createdAt: new Date() },
      { id: 'p2', refId: 'o1', provider: 'cash', amount: 9000n, createdAt: new Date() },
      { id: 'p3', refId: 'missing', provider: 'card', amount: 1000n, createdAt: new Date() },
    ]);
    expect(result.missingPaymentCount).toBe(1);
    expect(result.orphanPaymentCount).toBe(1);
    expect(result.duplicateReferenceCount).toBe(1);
    expect(result.amountMismatchCount).toBe(1);
    expect(result.differenceMinor).toBe('11000');
  });
});
