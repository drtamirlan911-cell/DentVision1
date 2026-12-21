import { describe, expect, it } from 'vitest';

import { reconcilePartnerCashRows, reconcilePartnerCashBookingRows, parsePartnerCashPaymentMethod } from './partnerCashRegister.service.js';

describe('partner cash register reconciliation', () => {
  it('accepts only supported desk payment methods', () => {
    expect(parsePartnerCashPaymentMethod('cash')).toBe('cash');
    expect(parsePartnerCashPaymentMethod('card')).toBe('card');
    expect(parsePartnerCashPaymentMethod('other')).toBe('other');
    expect(parsePartnerCashPaymentMethod('kaspi_qr')).toBeNull();
    expect(parsePartnerCashPaymentMethod(undefined)).toBeNull();
  });

  it('reconciles recorded receipts against paid referrals using exact minor units', () => {
    const result = reconcilePartnerCashRows([
      { id: 'p1', refId: 'r1', provider: 'cash', amount: 125050n, createdAt: new Date('2026-12-20T10:00:00Z') },
      { id: 'p2', refId: 'r2', provider: 'card', amount: 5000n, createdAt: new Date('2026-12-20T11:00:00Z') },
    ], [
      { id: 'r1', cost: '1250.50', paidAt: new Date('2026-12-20T10:00:00Z') },
      { id: 'r2', cost: '50.00', paidAt: new Date('2026-12-20T11:00:00Z') },
    ]);

    expect(result.expectedPaidMinor).toBe('130050');
    expect(result.recordedPaidMinor).toBe('130050');
    expect(result.differenceMinor).toBe('0');
    expect(result.missingPaymentCount).toBe(0);
    expect(result.orphanPaymentCount).toBe(0);
    expect(result.amountMismatchCount).toBe(0);
    expect(result.byMethod.cash.amountMinor).toBe('125050');
    expect(result.byMethod.card.count).toBe(1);
  });

  it('flags missing, orphaned, duplicated and amount-mismatched receipts', () => {
    const result = reconcilePartnerCashRows([
      { id: 'p1', refId: 'r1', provider: 'cash', amount: 4000n, createdAt: new Date() },
      { id: 'p2', refId: 'r1', provider: 'cash', amount: 4000n, createdAt: new Date() },
      { id: 'p3', refId: 'gone', provider: 'card', amount: 1500n, createdAt: new Date() },
    ], [
      { id: 'r1', cost: '50.00', paidAt: new Date() },
      { id: 'r2', cost: '20.00', paidAt: new Date() },
    ]);

    expect(result.missingPaymentCount).toBe(1);
    expect(result.orphanPaymentCount).toBe(1);
    expect(result.duplicateReferenceCount).toBe(1);
    expect(result.amountMismatchCount).toBe(1);
    expect(result.differenceMinor).toBe('-2500');
  });

  it('does not require a cash row for zero-value paid referrals', () => {
    const result = reconcilePartnerCashRows([], [
      { id: 'free', cost: '0.00', paidAt: new Date() },
    ]);
    expect(result.missingPaymentCount).toBe(0);
    expect(result.expectedPaidMinor).toBe('0');
  });

  it('reconciles independent center booking receipts against immutable booking prices', () => {
    const result = reconcilePartnerCashBookingRows([
      { id: 'p1', refId: 'b1', provider: 'cash', amount: 125050n, createdAt: new Date() },
      { id: 'p2', refId: 'b2', provider: 'card', amount: 5000n, createdAt: new Date() },
    ], [
      { id: 'b1', priceMinorSnapshot: 125050n, branchId: 'branch-a' },
      { id: 'b2', priceMinorSnapshot: 5000n, branchId: 'branch-b' },
    ]);

    expect(result.expectedPaidMinor).toBe('130050');
    expect(result.recordedPaidMinor).toBe('130050');
    expect(result.paidBookingCount).toBe(2);
    expect(result.amountMismatchCount).toBe(0);
    expect(result.orphanPaymentCount).toBe(0);
    expect(result.byMethod.cash.amountMinor).toBe('125050');
    expect(result.byMethod.card.count).toBe(1);
  });

  it('flags duplicate, orphaned, unreferenced and invalid direct booking receipts', () => {
    const result = reconcilePartnerCashBookingRows([
      { id: 'p1', refId: 'b1', provider: 'cash', amount: 4000n, createdAt: new Date() },
      { id: 'p2', refId: 'b1', provider: 'cash', amount: 4000n, createdAt: new Date() },
      { id: 'p3', refId: 'missing', provider: 'card', amount: 1500n, createdAt: new Date() },
      { id: 'p4', refId: null, provider: 'other', amount: 500n, createdAt: new Date() },
      { id: 'p5', refId: 'b-invalid', provider: 'cash', amount: 1000n, createdAt: new Date() },
    ], [
      { id: 'b1', priceMinorSnapshot: 5000n, branchId: 'branch-a' },
      { id: 'b-invalid', priceMinorSnapshot: null, branchId: 'branch-a' },
    ]);

    expect(result.duplicateReferenceCount).toBe(1);
    expect(result.orphanPaymentCount).toBe(1);
    expect(result.missingReferenceCount).toBe(1);
    expect(result.invalidPriceCount).toBe(1);
    expect(result.amountMismatchCount).toBe(2);
    expect(result.differenceMinor).toBe('-5000');
  });

  it('reports invalid persisted amounts rather than silently counting them as zero', () => {
    const result = reconcilePartnerCashRows([], [
      { id: 'bad', cost: 'not-a-number', paidAt: new Date() },
    ]);
    expect(result.invalidOperationAmountCount).toBe(1);
  });
});
