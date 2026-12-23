import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock = vi.hoisted(() => {
  const mock: any = {
    partnerFinancePeriodClose: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn() },
    transaction: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    payment: { findMany: vi.fn(), findUnique: vi.fn() },
    payout: { findMany: vi.fn() },
    branch: { findMany: vi.fn() },
    wallet: { findUnique: vi.fn(), update: vi.fn() },
    $executeRaw: vi.fn(),
  };
  mock.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => fn(mock));
  return mock;
});

vi.mock('../../lib/prisma.js', () => ({ default: prismaMock }));
vi.mock('./finance.service.js', () => ({ getOrCreateWallet: vi.fn() }));

const {
  allocatePartnerRefund,
  recordPartnerRefund,
  buildPartnerFinanceBranchBreakdown,
  buildPartnerFinanceBranchPresentation,
  assertPartnerFinancePeriodOpen,
  reconcilePartnerFinance,
  closePartnerFinancePeriod,
  partnerFinanceSnapshotHash,
  PartnerFinanceError,
} = await import('./partner-finance-ledger.service.js');

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.partnerFinancePeriodClose.findFirst.mockResolvedValue(null);
  prismaMock.transaction.findMany.mockResolvedValue([]);
  prismaMock.payment.findMany.mockResolvedValue([]);
  prismaMock.payment.findUnique.mockResolvedValue(null);
  prismaMock.payout.findMany.mockResolvedValue([]);
  prismaMock.branch.findMany.mockResolvedValue([]);
  prismaMock.wallet.findUnique.mockResolvedValue(null);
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

describe('partner refund write idempotency', () => {
  const input = {
    vertical: 'MEDICAL_ANALYSIS' as const,
    partnerId: 'lab-1',
    operationId: 'order-1',
    amountMinor: 1000n,
    reason: 'Корректировка оплаты заказа',
    externalReference: 'REF-2026-001',
    idempotencyKey: 'refund-request-2026-001',
    actorUserId: 'finance-user',
  };

  function originalSale() {
    return {
      id: 'sale-source',
      type: 'partner_economics',
      status: 'completed',
      amount: 10000n,
      currency: 'KZT',
      refType: 'MEDICAL_ANALYSIS',
      refId: 'order-1',
      meta: {
        partnerId: 'lab-1',
        vertical: 'MEDICAL_ANALYSIS',
        commissionMinor: '1000',
        partnerRevenueMinor: '9000',
        paymentId: 'source-payment',
      },
      ledgerEntries: [
        { direction: 'debit', amount: 10000n, wallet: { id: 'gateway-wallet', ownerType: 'GATEWAY', ownerId: 'system' } },
        { direction: 'credit', amount: 9000n, wallet: { id: 'partner-wallet', ownerType: 'PARTNER', ownerId: 'lab-1' } },
        { direction: 'credit', amount: 1000n, wallet: { id: 'platform-wallet', ownerType: 'PLATFORM', ownerId: 'system' } },
      ],
    };
  }

  it('rejects a refund when its original gateway payment is missing or unpaid', async () => {
    prismaMock.transaction.findUnique.mockResolvedValue(null);
    prismaMock.transaction.findFirst.mockResolvedValue(originalSale());
    prismaMock.payment.findUnique.mockResolvedValue(null);

    await expect(recordPartnerRefund(input, prismaMock as never))
      .rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
    expect(prismaMock.payment.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'source-payment' },
    }));
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(prismaMock.wallet.update).not.toHaveBeenCalled();
  });

  it('returns the persisted refund on an exact retry without posting a second journal entry', async () => {
    const persisted = new Map<string, any>();
    prismaMock.transaction.findUnique.mockImplementation(async ({ where }: any) => persisted.get(where.id) ?? null);
    prismaMock.transaction.findFirst.mockResolvedValue(originalSale());
    prismaMock.payment.findUnique.mockResolvedValue({
      amount: 10_000n, status: 'paid', sellerId: 'lab-1', sellerType: 'LABORATORY',
      domain: 'medical_lab', currency: 'KZT', refType: 'medical_lab_order', refId: 'order-1',
    });
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.create.mockImplementation(async ({ data }: any) => {
      const row = { ...data, id: data.id };
      persisted.set(data.id, row);
      return row;
    });

    const first = await recordPartnerRefund(input, prismaMock as never);
    const second = await recordPartnerRefund(input, prismaMock as never);

    expect(second).toEqual(first);
    expect(prismaMock.transaction.create).toHaveBeenCalledOnce();
    expect(prismaMock.wallet.update).toHaveBeenCalledTimes(3);
    // The wallet-funds reservation must precede the cumulative-refund read;
    // otherwise distinct keys can race and over-refund the same source.
    // The first six lock calls belong to the first refund (idempotency,
    // period, wallet owners and wallet-funds); the retry's idempotency lock
    // happens after the first cumulative-refund read and must not be compared.
    expect(prismaMock.$executeRaw.mock.invocationCallOrder.slice(0, 6).at(-1))
      .toBeLessThan(prismaMock.transaction.findMany.mock.invocationCallOrder[0]);
  });

  it('rejects reuse of a refund idempotency key with a different amount', async () => {
    const persisted = new Map<string, any>();
    prismaMock.transaction.findUnique.mockImplementation(async ({ where }: any) => persisted.get(where.id) ?? null);
    prismaMock.transaction.findFirst.mockResolvedValue(originalSale());
    prismaMock.payment.findUnique.mockResolvedValue({
      amount: 10_000n, status: 'paid', sellerId: 'lab-1', sellerType: 'LABORATORY',
      domain: 'medical_lab', currency: 'KZT', refType: 'medical_lab_order', refId: 'order-1',
    });
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.create.mockImplementation(async ({ data }: any) => {
      const row = { ...data, id: data.id };
      persisted.set(data.id, row);
      return row;
    });

    await recordPartnerRefund(input, prismaMock as never);
    await expect(recordPartnerRefund({ ...input, amountMinor: 2000n }, prismaMock as never))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(prismaMock.transaction.create).toHaveBeenCalledOnce();
    expect(prismaMock.wallet.update).toHaveBeenCalledTimes(3);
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

  it('resolves branch labels within the partner organization and includes branches without current-period activity', async () => {
    prismaMock.branch.findMany.mockResolvedValue([
      { id: 'branch-a', name: 'Главный филиал', city: 'Тараз', active: true },
      { id: 'branch-b', name: 'Северный филиал', city: 'Алматы', active: false },
    ]);

    const result = await buildPartnerFinanceBranchPresentation({
      organizationId: 'partner-org',
      transactions: [
        { type: 'partner_economics', amount: 10_000n, meta: { branchId: 'branch-a', commissionMinor: '1000', partnerRevenueMinor: '9000' } },
      ],
    });

    expect(prismaMock.branch.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'partner-org' },
      select: { id: true, name: true, city: true, active: true },
    }));
    expect(result.availableBranches).toEqual([
      { id: 'branch-a', name: 'Главный филиал', city: 'Тараз', active: true },
      { id: 'branch-b', name: 'Северный филиал', city: 'Алматы', active: false },
    ]);
    expect(result.branchBreakdown).toEqual([
      expect.objectContaining({ branchId: 'branch-a', branchName: 'Главный филиал', branchCity: 'Тараз' }),
    ]);
  });

  it('limits a branch-scoped branch lookup to the already-authorized branch', async () => {
    prismaMock.branch.findMany.mockResolvedValue([
      { id: 'branch-a', name: 'Главный филиал', city: 'Тараз', active: true },
    ]);

    await buildPartnerFinanceBranchPresentation({
      organizationId: 'partner-org',
      allowedBranchId: 'branch-a',
      transactions: [],
    });

    expect(prismaMock.branch.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'partner-org', id: 'branch-a' },
    }));
  });
});

describe('partner finance reconciliation', () => {
  it('matches paid source payments and paid payout transactions to the double-entry ledger', async () => {
    const createdAt = new Date('2026-11-15T12:00:00.000Z');
    prismaMock.transaction.findMany.mockImplementation(async ({ where }: any) => {
      if (where?.type === 'payout') {
        return [{
          id: 'payout-ledger-1',
          type: 'payout',
          status: 'completed',
          currency: 'KZT',
          amount: 3000n,
          refId: 'payout-1',
          ledgerEntries: [
            { direction: 'debit', amount: 3000n, wallet: { ownerType: 'PARTNER', ownerId: 'lab-1' } },
            { direction: 'credit', amount: 3000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
          ],
        }];
      }
      return [{
        id: 'sale-1',
        type: 'partner_economics',
        status: 'completed',
        currency: 'KZT',
        amount: 10000n,
        refType: 'MEDICAL_ANALYSIS',
        refId: 'order-1',
        meta: { partnerId: 'lab-1', vertical: 'MEDICAL_ANALYSIS', operationId: 'order-1', paymentId: 'payment-1', commissionMinor: '1000', partnerRevenueMinor: '9000' },
        ledgerEntries: [
          { direction: 'debit', amount: 10000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
          { direction: 'credit', amount: 9000n, wallet: { ownerType: 'PARTNER', ownerId: 'lab-1' } },
          { direction: 'credit', amount: 1000n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
        ],
      }];
    });
    prismaMock.payment.findMany.mockResolvedValue([
      { id: 'payment-1', amount: 10000n, status: 'paid', sellerId: 'lab-1', sellerType: 'LABORATORY', domain: 'medical_lab', currency: 'KZT', refType: 'medical_lab_order', refId: 'order-1', createdAt },
    ]);
    prismaMock.payout.findMany.mockResolvedValue([
      { id: 'payout-1', amount: 3000n, status: 'paid', updatedAt: createdAt },
    ]);

    const result = await reconcilePartnerFinance({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      from: new Date('2026-11-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    }, prismaMock as never);

    expect(result.checkedTransactions).toBe(1);
    expect(result.checkedPayments).toBe(1);
    expect(result.checkedPayouts).toBe(1);
    expect(result.payoutMinor).toBe('3000');
    expect(result.commissionNetMinor).toBe('1000');
    expect(result.partnerNetAfterRefundMinor).toBe('9000');
    expect(result.discrepancies).toEqual([]);
  });

  it('flags a balanced sale whose credits are routed to the wrong partner/platform wallets', async () => {
    prismaMock.transaction.findMany.mockResolvedValue([{
      id: 'sale-misrouted',
      type: 'partner_economics',
      status: 'completed',
      currency: 'KZT',
      amount: 10000n,
      refType: 'MEDICAL_ANALYSIS',
      refId: 'order-misrouted',
      meta: { partnerId: 'lab-1', vertical: 'MEDICAL_ANALYSIS', operationId: 'order-misrouted', commissionMinor: '1000', partnerRevenueMinor: '9000' },
      ledgerEntries: [
        { direction: 'debit', amount: 10000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
        { direction: 'credit', amount: 9000n, wallet: { ownerType: 'PARTNER', ownerId: 'lab-other' } },
        { direction: 'credit', amount: 1000n, wallet: { ownerType: 'PARTNER', ownerId: 'lab-1' } },
      ],
    }]);
    prismaMock.payment.findMany.mockResolvedValue([
      { id: 'payment-source', amount: 10_000n, status: 'paid', sellerId: 'lab-1', sellerType: 'LABORATORY', domain: 'medical_lab', currency: 'KZT', refType: 'medical_lab_order', refId: 'order-1' },
    ]);
    prismaMock.payout.findMany.mockResolvedValue([]);

    const result = await reconcilePartnerFinance({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      from: new Date('2026-11-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    }, prismaMock as never);

    expect(result.discrepancies).toContainEqual(expect.objectContaining({
      code: 'ECONOMICS_LEDGER_ROUTING_MISMATCH',
      transactionId: 'sale-misrouted',
    }));
  });

  it('detects lifetime over-refunds split across different accounting periods', async () => {
    const source = {
      id: 'sale-lifetime',
      amount: 10_000n,
      status: 'completed',
      currency: 'KZT',
      refId: 'order-lifetime',
      meta: {
        partnerId: 'lab-1',
        vertical: 'MEDICAL_ANALYSIS',
        operationId: 'order-lifetime',
        paymentId: 'payment-lifetime',
        commissionMinor: '1000',
        partnerRevenueMinor: '9000',
      },
    };
    const olderRefund = {
      id: 'refund-older-period',
      amount: 6_000n,
      refId: 'order-lifetime',
      meta: {
        partnerId: 'lab-1',
        vertical: 'MEDICAL_ANALYSIS',
        operationId: 'order-lifetime',
        originalTransactionId: 'sale-lifetime',
        originalPaymentId: 'payment-lifetime',
        refundGrossMinor: '6000',
        commissionReversalMinor: '600',
        partnerRevenueReversalMinor: '5400',
      },
    };
    const currentRefund = {
      id: 'refund-current-period',
      type: 'partner_refund',
      status: 'completed',
      currency: 'KZT',
      amount: 5_000n,
      refType: 'MEDICAL_ANALYSIS',
      refId: 'order-lifetime',
      meta: {
        partnerId: 'lab-1',
        vertical: 'MEDICAL_ANALYSIS',
        operationId: 'order-lifetime',
        originalTransactionId: 'sale-lifetime',
        originalPaymentId: 'payment-lifetime',
        refundGrossMinor: '5000',
        commissionReversalMinor: '500',
        partnerRevenueReversalMinor: '4500',
      },
      ledgerEntries: [
        { direction: 'debit', amount: 4500n, wallet: { ownerType: 'PARTNER', ownerId: 'lab-1' } },
        { direction: 'debit', amount: 500n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
        { direction: 'credit', amount: 5000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
      ],
    };

    prismaMock.transaction.findMany.mockImplementation(async ({ where }: any) => {
      if (where?.id?.in) return [source];
      if (where?.type === 'partner_refund') return [olderRefund, currentRefund];
      if (where?.type === 'payout') return [];
      return [currentRefund];
    });
    prismaMock.payment.findMany.mockResolvedValue([{
      id: 'payment-lifetime',
      amount: 10_000n,
      status: 'paid',
      sellerId: 'lab-1',
      sellerType: 'LABORATORY',
      domain: 'medical_lab',
      currency: 'KZT',
      refType: 'medical_lab_order',
      refId: 'order-lifetime',
      createdAt: new Date('2026-10-15T12:00:00.000Z'),
    }]);
    prismaMock.payout.findMany.mockResolvedValue([]);

    const result = await reconcilePartnerFinance({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      from: new Date('2026-11-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    }, prismaMock as never);

    expect(result.discrepancies).toContainEqual(expect.objectContaining({
      code: 'REFUND_CUMULATIVE_LIMIT_EXCEEDED',
      transactionId: 'sale-lifetime',
    }));
  });

  it('flags a balanced refund whose reversals are routed to the wrong wallets', async () => {
    prismaMock.transaction.findMany.mockImplementation(async ({ where }: any) => {
      if (where?.id?.in) {
        return [{
          id: 'sale-source',
          amount: 10_000n,
          status: 'completed',
          currency: 'KZT',
          refId: 'order-1',
          meta: {
            partnerId: 'lab-1',
            vertical: 'MEDICAL_ANALYSIS',
            operationId: 'order-1',
            paymentId: 'payment-source',
            commissionMinor: '100',
            partnerRevenueMinor: '9900',
          },
        }];
      }
      return [{
        id: 'refund-misrouted',
        type: 'partner_refund',
        status: 'completed',
        currency: 'KZT',
        amount: 1000n,
        refType: 'MEDICAL_ANALYSIS',
        refId: 'order-1',
        meta: {
          partnerId: 'lab-1',
          vertical: 'MEDICAL_ANALYSIS',
          operationId: 'order-1',
          originalTransactionId: 'sale-source',
          originalPaymentId: 'payment-source',
          refundGrossMinor: '1000',
          commissionReversalMinor: '100',
          partnerRevenueReversalMinor: '900',
        },
        ledgerEntries: [
          { direction: 'debit', amount: 900n, wallet: { ownerType: 'PARTNER', ownerId: 'lab-other' } },
          { direction: 'debit', amount: 100n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
          { direction: 'credit', amount: 1000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
        ],
      }];
    });
    prismaMock.payment.findMany.mockResolvedValue([
      { id: 'payment-source', amount: 10_000n, status: 'paid', sellerId: 'lab-1', sellerType: 'LABORATORY', domain: 'medical_lab', currency: 'KZT', refType: 'medical_lab_order', refId: 'order-1' },
    ]);
    prismaMock.payout.findMany.mockResolvedValue([]);

    const result = await reconcilePartnerFinance({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      from: new Date('2026-11-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    }, prismaMock as never);

    expect(result.discrepancies).toContainEqual(expect.objectContaining({
      code: 'REFUND_LEDGER_ROUTING_MISMATCH',
      transactionId: 'refund-misrouted',
    }));
  });

  it('flags paid payout requests that have no corresponding payout ledger transaction', async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.payout.findMany.mockResolvedValue([
      { id: 'payout-missing', amount: 5000n, status: 'paid', updatedAt: new Date('2026-11-15T12:00:00.000Z') },
    ]);

    const result = await reconcilePartnerFinance({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      from: new Date('2026-11-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    }, prismaMock as never);

    expect(result.checkedPayouts).toBe(1);
    expect(result.discrepancies).toContainEqual(expect.objectContaining({
      code: 'PAYOUT_LEDGER_MISSING',
      transactionId: 'payout-missing',
    }));
  });
});

describe('period close snapshot integrity hash', () => {
  it('is stable for equivalent JSON objects regardless of key insertion order', () => {
    const first = { z: 1, nested: { b: true, a: 'value' }, a: [3, 2, 1] };
    const second = { a: [3, 2, 1], nested: { a: 'value', b: true }, z: 1 };
    expect(partnerFinanceSnapshotHash(first)).toBe(partnerFinanceSnapshotHash(second));
  });

  it('changes when a closed snapshot value changes', () => {
    expect(partnerFinanceSnapshotHash({ totalMinor: '1000' }))
      .not.toBe(partnerFinanceSnapshotHash({ totalMinor: '1001' }));
  });
});

describe('immutable partner period close', () => {
  it('refuses to seal a month with unresolved ledger or payment discrepancies', async () => {
    const badSale = {
      id: 'sale-bad',
      type: 'partner_economics',
      status: 'completed',
      amount: 10000n,
      currency: 'KZT',
      refType: 'DIAGNOSTIC_3D',
      refId: 'booking-1',
      meta: {
        partnerId: 'center-1',
        vertical: 'DIAGNOSTIC_3D',
        paymentId: 'missing-payment',
        commissionMinor: '1000',
        partnerRevenueMinor: '9000',
      },
      createdAt: new Date('2026-11-15T12:00:00.000Z'),
      ledgerEntries: [
        { direction: 'debit', amount: 9000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
        { direction: 'credit', amount: 9000n, wallet: { ownerType: 'PARTNER', ownerId: 'center-1' } },
      ],
    };
    prismaMock.transaction.findMany.mockResolvedValue([badSale]);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payout.findMany.mockResolvedValue([]);

    await expect(closePartnerFinancePeriod({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-01T00:00:00.000Z'),
      actorUserId: 'finance-user',
    }, prismaMock as never)).rejects.toMatchObject({ code: 'CLOSE_CONFLICT' });

    expect(prismaMock.partnerFinancePeriodClose.create).not.toHaveBeenCalled();
  });

  it('rejects a branch close after the organization period was sealed', async () => {
    prismaMock.partnerFinancePeriodClose.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'organization-close' });
    await expect(closePartnerFinancePeriod({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      branchId: 'branch-a',
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-01T00:00:00.000Z'),
      actorUserId: 'finance-user',
    }, prismaMock as never)).rejects.toMatchObject({ code: 'PERIOD_CLOSED' });
    expect(prismaMock.partnerFinancePeriodClose.create).not.toHaveBeenCalled();
  });

  it('returns the existing immutable snapshot when the same month is closed again', async () => {
    const existing = {
      id: 'close-existing',
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      scopeKey: 'ORG',
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-01T00:00:00.000Z'),
      snapshot: { schemaVersion: 1, totals: { grossMinor: '125000' } },
      snapshotHash: 'persisted-hash',
    };
    prismaMock.partnerFinancePeriodClose.findFirst.mockResolvedValue(existing);

    const result = await closePartnerFinancePeriod({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      periodStart: existing.periodStart,
      periodEnd: existing.periodEnd,
      actorUserId: 'finance-user-retry',
    }, prismaMock as never);

    expect(result).toBe(existing);
    expect(prismaMock.partnerFinancePeriodClose.create).not.toHaveBeenCalled();
    expect(prismaMock.transaction.findMany).not.toHaveBeenCalled();
  });

  it('locks gateway, partner, platform and available funds before reading the month snapshot', async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payout.findMany.mockResolvedValue([]);
    prismaMock.wallet.findUnique.mockResolvedValue({ id: 'partner-wallet' });
    prismaMock.partnerFinancePeriodClose.create.mockImplementation(async ({ data }: any) => ({ id: 'close-locked', ...data }));

    await closePartnerFinancePeriod({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-locked',
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-01T00:00:00.000Z'),
      actorUserId: 'finance-user',
    }, prismaMock as never);

    expect(prismaMock.$executeRaw).toHaveBeenCalledTimes(5);
    expect(prismaMock.$executeRaw.mock.invocationCallOrder[0])
      .toBeLessThan(prismaMock.wallet.findUnique.mock.invocationCallOrder[0]);
    expect(prismaMock.$executeRaw.mock.invocationCallOrder[1])
      .toBeLessThan(prismaMock.wallet.findUnique.mock.invocationCallOrder[0]);
    expect(prismaMock.$executeRaw.mock.invocationCallOrder[2])
      .toBeLessThan(prismaMock.wallet.findUnique.mock.invocationCallOrder[0]);
    expect(prismaMock.wallet.findUnique.mock.invocationCallOrder[0])
      .toBeLessThan(prismaMock.$executeRaw.mock.invocationCallOrder[4]);
    expect(prismaMock.$executeRaw.mock.invocationCallOrder[4])
      .toBeLessThan(prismaMock.transaction.findMany.mock.invocationCallOrder[0]);
  });

  it('persists a hash-sealed snapshot for a fully reconciled elapsed month', async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.payment.findMany.mockResolvedValue([]);
    prismaMock.payout.findMany.mockResolvedValue([]);
    prismaMock.partnerFinancePeriodClose.create.mockImplementation(async ({ data }: any) => ({ id: 'close-1', ...data }));

    const result = await closePartnerFinancePeriod({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-01T00:00:00.000Z'),
      actorUserId: 'finance-user',
    }, prismaMock as never);

    expect(result.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.scopeKey).toBe('ORG');
    expect(result.discrepancyCount).toBe(0);
    expect(prismaMock.partnerFinancePeriodClose.create).toHaveBeenCalledOnce();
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
