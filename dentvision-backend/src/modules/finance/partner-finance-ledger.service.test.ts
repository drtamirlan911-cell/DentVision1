import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => {
  const mock: any = {
    partnerFinancePeriodClose: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn() },
    transaction: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    payment: { findMany: vi.fn() },
    payout: { findMany: vi.fn() },
    $executeRaw: vi.fn(),
  };
  mock.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(mock));
  return mock;
});

vi.mock('../../lib/prisma.js', () => ({ default: prismaMock }));
vi.mock('./finance.service.js', () => ({ getOrCreateWallet: vi.fn() }));

const {
  allocatePartnerRefund,
  buildPartnerFinanceBranchBreakdown,
  assertPartnerFinancePeriodOpen,
  PartnerFinanceError,
} = await import('./partner-finance-ledger.service.js');

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.partnerFinancePeriodClose.findFirst.mockResolvedValue(null);
});

describe('partner refund split allocation', () => {
  it('splits a full refund exactly into original partner and commission shares', () => {
    const result = allocatePartnerRefund({
      grossMinor: 10_000n,
      totalCommissionMinor: 1_000n,
      totalPartnerNetMinor: 9_000n,
      alreadyRefundedMinor: 0n,
      alreadyReversedCommissionMinor: 0n,
      refundMinor: 10_000n,
    });
    expect(result).toEqual({
      commissionReversalMinor: 1_000n,
      partnerReversalMinor: 9_000n,
      cumulativeRefundMinor: 10_000n,
    });
  });

  it('uses cumulative rounding so several partial refunds equal one full reversal', () => {
    const first = allocatePartnerRefund({
      grossMinor: 10_000n, totalCommissionMinor: 1_001n, totalPartnerNetMinor: 8_999n,
      alreadyRefundedMinor: 0n, alreadyReversedCommissionMinor: 0n, refundMinor: 3_333n,
    });
    const second = allocatePartnerRefund({
      grossMinor: 10_000n, totalCommissionMinor: 1_001n, totalPartnerNetMinor: 8_999n,
      alreadyRefundedMinor: first.cumulativeRefundMinor,
      alreadyReversedCommissionMinor: first.commissionReversalMinor,
      refundMinor: 3_333n,
    });
    const third = allocatePartnerRefund({
      grossMinor: 10_000n, totalCommissionMinor: 1_001n, totalPartnerNetMinor: 8_999n,
      alreadyRefundedMinor: second.cumulativeRefundMinor,
      alreadyReversedCommissionMinor: first.commissionReversalMinor + second.commissionReversalMinor,
      refundMinor: 3_334n,
    });

    expect(first.commissionReversalMinor + second.commissionReversalMinor + third.commissionReversalMinor).toBe(1_001n);
    expect(first.partnerReversalMinor + second.partnerReversalMinor + third.partnerReversalMinor).toBe(8_999n);
    expect(third.cumulativeRefundMinor).toBe(10_000n);
  });

  it('rejects over-refund and inconsistent original splits', () => {
    expect(() => allocatePartnerRefund({
      grossMinor: 10_000n, totalCommissionMinor: 1_000n, totalPartnerNetMinor: 9_000n,
      alreadyRefundedMinor: 9_000n, alreadyReversedCommissionMinor: 900n, refundMinor: 1_001n,
    })).toThrowError(PartnerFinanceError);
    expect(() => allocatePartnerRefund({
      grossMinor: 10_000n, totalCommissionMinor: 2_000n, totalPartnerNetMinor: 9_000n,
      alreadyRefundedMinor: 0n, alreadyReversedCommissionMinor: 0n, refundMinor: 1n,
    })).toThrowError(PartnerFinanceError);
  });
});

describe('partner branch financial breakdown', () => {
  it('separates gross, commissions, net, refunds and unassigned branch activity', () => {
    const rows = buildPartnerFinanceBranchBreakdown([
      { type: 'partner_economics', amount: 10_000n, meta: { branchId: 'branch-a', commissionMinor: '1000', partnerRevenueMinor: '9000' } },
      { type: 'partner_economics', amount: 20_000n, meta: { branchId: 'branch-b', commissionMinor: '2000', partnerRevenueMinor: '18000' } },
      { type: 'partner_refund', amount: 5_000n, meta: { branchId: 'branch-a', commissionReversalMinor: '500', partnerRevenueReversalMinor: '4500' } },
      { type: 'partner_economics', amount: 1_000n, meta: { commissionMinor: '100', partnerRevenueMinor: '900' } },
    ]);

    expect(rows).toEqual([
      expect.objectContaining({ branchId: null, grossMinor: '1000', operationCount: 1 }),
      expect.objectContaining({ branchId: 'branch-a', grossMinor: '10000', refundMinor: '5000', commissionReversedMinor: '500' }),
      expect.objectContaining({ branchId: 'branch-b', grossMinor: '20000', partnerNetMinor: '18000' }),
    ]);
  });
});

describe('period close guard', () => {
  it('blocks a new transaction when the organization period is closed', async () => {
    prismaMock.partnerFinancePeriodClose.findFirst.mockResolvedValue({
      id: 'close-1', scopeKey: 'ORG',
      periodStart: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2027-01-01T00:00:00.000Z'),
    });
    await expect(assertPartnerFinancePeriodOpen({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      branchId: 'branch-1',
      at: new Date('2026-12-21T00:00:00.000Z'),
    })).rejects.toMatchObject({ code: 'PERIOD_CLOSED' });
    expect(prismaMock.partnerFinancePeriodClose.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ scopeKey: { in: ['ORG', 'branch-1'] } }),
    }));
  });

  it('allows an open period when no sealed snapshot exists', async () => {
    await expect(assertPartnerFinancePeriodOpen({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      branchId: 'branch-a',
      at: new Date('2026-12-21T00:00:00.000Z'),
    })).resolves.toBeUndefined();
  });
});
