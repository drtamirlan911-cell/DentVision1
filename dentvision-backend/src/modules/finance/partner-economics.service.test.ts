import { describe, expect, it, vi } from 'vitest';
import { calculatePartnerEconomics, buildPartnerEconomicsDashboard, canonicalPartnerEconomicsRules, getPartnerEconomicsTransparency, reconcilePartnerEconomics, recordPartnerEconomics, monthlyPartnerGmv, validatePartnerEconomicsPolicyOverrides, commissionRuleScopeMatchesOperation } from './partner-economics.service.js';

const [diagnostic, analysis, dentalLab] = canonicalPartnerEconomicsRules();

describe('canonical partner branch subscription tariffs', () => {
  it('keeps finance minor-unit rules aligned with the approved KZT price book', () => {
    expect(diagnostic.subscriptionMinor).toBe(4_990_000n);
    expect(analysis.subscriptionMinor).toBe(1_990_000n);
    expect(dentalLab.subscriptionMinor).toBe(2_990_000n);
  });
});


const base = {
  partnerId: 'partner-1',
  paymentCostMinor: 0n,
  aiCostMinor: 0n,
  storageCostMinor: 0n,
  supportCostMinor: 0n,
  refundReserveMinor: 0n,
  taxMinor: 0n,
};

describe('commission policy override validation', () => {
  it('accepts non-negative fee limits and strictly increasing tier thresholds', () => {
    const result = validatePartnerEconomicsPolicyOverrides({
      minFeeMinor: '50000',
      maxFeeMinor: '1500000',
      subscriptionMinor: '2990000',
      volumeTiers: [
        { upToMinor: '100000000', percentBps: 1000 },
        { upToMinor: '500000000', percentBps: 800 },
        { upToMinor: null, percentBps: 500 },
      ],
      economicsVersion: 999,
      history: [{ forged: true }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.volumeTiers).toHaveLength(3);
      expect('economicsVersion' in result.value).toBe(false);
      expect('history' in result.value).toBe(false);
    }
  });

  it('rejects out-of-range commission rates and unordered volume tiers', () => {
    expect(validatePartnerEconomicsPolicyOverrides({
      volumeTiers: [{ upToMinor: null, percentBps: 10001 }],
    }).ok).toBe(false);
    expect(validatePartnerEconomicsPolicyOverrides({
      volumeTiers: [
        { upToMinor: '500000000', percentBps: 800 },
        { upToMinor: '100000000', percentBps: 1000 },
      ],
    }).ok).toBe(false);
    expect(validatePartnerEconomicsPolicyOverrides({ minFeeMinor: '-1' }).ok).toBe(false);
    expect(validatePartnerEconomicsPolicyOverrides({ minFeeMinor: '100', maxFeeMinor: '99' }).ok).toBe(false);
  });
});

describe('commission rule snapshot branch integrity', () => {
  it('accepts global inherited rules and only the exact branch override', () => {
    expect(commissionRuleScopeMatchesOperation(null, 'branch-a')).toBe(true);
    expect(commissionRuleScopeMatchesOperation(undefined, null)).toBe(true);
    expect(commissionRuleScopeMatchesOperation('branch-a', 'branch-a')).toBe(true);
    expect(commissionRuleScopeMatchesOperation('branch-a', 'branch-b')).toBe(false);
    expect(commissionRuleScopeMatchesOperation('branch-a', null)).toBe(false);
  });
});

describe('branch-specific partner commission rules', () => {
  it('prefers a scoped branch rule and preserves canonical defaults when fields are absent', async () => {
    const db = {
      $executeRaw: async () => undefined,
      commissionRule: {
        findFirst: async ({ where }: any) => where.scopeId === 'branch-a'
          ? { domain: 'DENTAL_LAB', scopeId: 'branch-a', percentBps: 650, splitJson: { economicsVersion: 3, effectiveFrom: '2026-12-01T00:00:00.000Z' } }
          : null,
        create: async () => { throw new Error('A branch override must not create a global rule'); },
      },
    } as any;
    const { getPartnerEconomicsRule } = await import('./partner-economics.service.js');
    const rule = await getPartnerEconomicsRule('DENTAL_LAB', db, 'branch-a');
    expect(rule.scopeId).toBe('branch-a');
    expect(rule.percentBps).toBe(650);
    expect(rule.volumeTiers).toEqual(dentalLab.volumeTiers);
    expect(rule.minFeeMinor).toBe(dentalLab.minFeeMinor);
  });

  it('preserves an explicit null max fee as an uncapped commission rule', async () => {
    const db = {
      $executeRaw: async () => undefined,
      commissionRule: {
        findFirst: async ({ where }: any) => where.scopeId === 'branch-a'
          ? { domain: 'DENTAL_LAB', scopeId: 'branch-a', percentBps: 700, splitJson: {
              economicsVersion: 5, effectiveFrom: '2026-12-01T00:00:00.000Z',
              minFeeMinor: '1000', maxFeeMinor: null, subscriptionMinor: '0',
              volumeTiers: [],
            } }
          : null,
        create: async () => { throw new Error('Scoped override exists'); },
      },
    } as any;
    const { getPartnerEconomicsRule } = await import('./partner-economics.service.js');
    const rule = await getPartnerEconomicsRule('DENTAL_LAB', db, 'branch-a');
    expect(rule.maxFeeMinor).toBeNull();
    expect(rule.volumeTiers).toEqual([]);
  });

  it('falls back to the global rule when the branch has no override', async () => {
    const db = {
      $executeRaw: async () => undefined,
      commissionRule: {
        findFirst: async ({ where }: any) => where.scopeId === null
          ? { domain: 'DENTAL_LAB', scopeId: null, percentBps: 800, splitJson: {
              economicsVersion: 4, effectiveFrom: '2026-12-01T00:00:00.000Z',
              minFeeMinor: '50000', maxFeeMinor: '1500000', subscriptionMinor: '2990000',
              volumeTiers: [{ upToMinor: '100000000', percentBps: 1000 }, { upToMinor: null, percentBps: 500 }],
            } }
          : null,
        create: async () => { throw new Error('The global rule fixture already exists'); },
      },
    } as any;
    const { getPartnerEconomicsRule } = await import('./partner-economics.service.js');
    const rule = await getPartnerEconomicsRule('DENTAL_LAB', db, 'branch-b');
    expect(rule.scopeId).toBeNull();
    expect(rule.percentBps).toBe(800);
    expect(rule.volumeTiers).toHaveLength(2);
  });
});

describe('monthly partner GMV after refunds', () => {
  it('subtracts current-month refund reversals before the next tier is selected', async () => {
    const tx = {
      transaction: {
        findMany: async () => [
          { type: 'partner_economics', amount: 100_000_000n, meta: { partnerId: 'lab-1' } },
          { type: 'partner_refund', amount: 20_000_000n, meta: { partnerId: 'lab-1' } },
          { type: 'partner_economics', amount: 10_000_000n, meta: { partnerId: 'lab-2' } },
        ],
      },
    } as any;

    const result = await monthlyPartnerGmv('DENTAL_LAB', 'lab-1', new Date('2026-12-21T00:00:00.000Z'), tx);
    expect(result).toBe(80_000_000n);
  });

  it('does not allow net GMV to become negative after refunds', async () => {
    const tx = {
      transaction: {
        findMany: async () => [
          { type: 'partner_economics', amount: 10_000n, meta: { partnerId: 'lab-1' } },
          { type: 'partner_refund', amount: 20_000n, meta: { partnerId: 'lab-1' } },
        ],
      },
    } as any;

    const result = await monthlyPartnerGmv('MEDICAL_ANALYSIS', 'lab-1', new Date('2026-12-21T00:00:00.000Z'), tx);
    expect(result).toBe(0n);
  });
});

describe('partner economics operation idempotency', () => {
  const input = {
    vertical: 'MEDICAL_ANALYSIS' as const,
    partnerId: 'lab-1',
    grossMinor: 100_000n,
    operationId: 'order-retry-1',
    paymentId: 'payment-retry-1',
  };

  it('takes an operation lock before looking up and returning the committed operation', async () => {
    const existing = {
      id: 'economics-existing',
      amount: 100_000n,
      meta: { partnerId: 'lab-1', vertical: 'MEDICAL_ANALYSIS', branchId: null, paymentId: 'payment-retry-1' },
    };
    const tx = {
      $executeRaw: vi.fn(async () => undefined),
      transaction: { findFirst: vi.fn(async () => existing) },
    } as any;

    const result = await recordPartnerEconomics(input, tx);

    expect(result).toBe(existing);
    expect(tx.$executeRaw).toHaveBeenCalledOnce();
    expect(tx.$executeRaw.mock.invocationCallOrder[0])
      .toBeLessThan(tx.transaction.findFirst.mock.invocationCallOrder[0]);
  });

  it('requires a source payment id for every new partner credit', async () => {
    const tx = {
      $executeRaw: vi.fn(async () => undefined),
      transaction: { findFirst: vi.fn(async () => null), create: vi.fn() },
      payment: { findUnique: vi.fn() },
    } as any;

    await expect(recordPartnerEconomics({ ...input, paymentId: undefined }, tx))
      .rejects.toMatchObject({ code: 'INVALID_OPERATION' });
    expect(tx.payment.findUnique).not.toHaveBeenCalled();
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });

  it('refuses partner credit when the source payment is not paid', async () => {
    const tx = {
      $executeRaw: vi.fn(async () => undefined),
      transaction: { findFirst: vi.fn(async () => null), create: vi.fn() },
      payment: {
        findUnique: vi.fn(async () => ({
          amount: 100_000n,
          status: 'pending',
          sellerId: 'lab-1',
          sellerType: 'LABORATORY',
          domain: 'medical_lab',
          currency: 'KZT',
          refType: 'medical_lab_order',
          refId: 'order-retry-1',
        })),
      },
    } as any;

    await expect(recordPartnerEconomics(input, tx))
      .rejects.toMatchObject({ code: 'INVALID_OPERATION' });
    expect(tx.payment.findUnique).toHaveBeenCalledOnce();
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });

  it('refuses partner credit when a paid source payment has the wrong owner or amount', async () => {
    const tx = {
      $executeRaw: vi.fn(async () => undefined),
      transaction: { findFirst: vi.fn(async () => null) },
      payment: {
        findUnique: vi.fn(async () => ({
          amount: 99_999n,
          status: 'paid',
          sellerId: 'another-lab',
          sellerType: 'LABORATORY',
          domain: 'medical_lab',
          currency: 'KZT',
          refType: 'medical_lab_order',
          refId: 'order-retry-1',
        })),
      },
    } as any;

    await expect(recordPartnerEconomics(input, tx))
      .rejects.toMatchObject({ code: 'INVALID_OPERATION' });
    expect(tx.payment.findUnique).toHaveBeenCalledOnce();
  });

  it('rejects reuse of an operation id with a different amount or owner', async () => {
    const existing = {
      id: 'economics-existing',
      amount: 100_000n,
      meta: { partnerId: 'lab-1', vertical: 'MEDICAL_ANALYSIS', branchId: null, paymentId: 'payment-retry-1' },
    };
    const tx = {
      $executeRaw: vi.fn(async () => undefined),
      transaction: { findFirst: vi.fn(async () => existing) },
    } as any;

    await expect(recordPartnerEconomics({ ...input, grossMinor: 110_000n }, tx))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    await expect(recordPartnerEconomics({ ...input, partnerId: 'lab-other' }, tx))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });
});

describe('dental laboratory monthly GMV tier resolution at settlement', () => {
  it('includes the current case before selecting its commission tier', async () => {
    const tx = {
      $executeRaw: async () => undefined,
      transaction: {
        findFirst: async () => null,
        findMany: async () => [{
          amount: 99_000_000n, // prior monthly GMV: ₸990,000
          meta: { partnerId: 'lab-1' },
        }],
        create: async ({ data }: any) => ({ id: 'partner-economics-current', ...data }),
      },
      commissionRule: {
        findFirst: async () => null,
        create: async ({ data }: any) => ({ domain: data.domain, percentBps: data.percentBps, splitJson: data.splitJson }),
      },
      payment: {
        findUnique: async () => ({
          amount: 2_000_000n,
          status: 'paid',
          sellerId: 'lab-1',
          sellerType: 'LABORATORY',
          domain: 'dental_lab',
          currency: 'KZT',
          refType: 'dental_lab_order',
          refId: 'case-crosses-gmv-tier',
        }),
      },
      wallet: {
        findUnique: async () => null,
        create: async ({ data }: any) => ({ id: `${data.ownerType}:${data.ownerId}`, ...data }),
        update: async () => ({}),
      },
    } as any;

    const result = await recordPartnerEconomics({
      vertical: 'DENTAL_LAB',
      partnerId: 'lab-1',
      grossMinor: 2_000_000n, // current case: ₸20,000; monthly total crosses ₸1M
      operationId: 'case-crosses-gmv-tier',
      paymentId: 'payment-1',
    }, tx);

    expect(result.meta).toMatchObject({
      partnerId: 'lab-1',
      paymentId: 'payment-1',
      rule: { percentBps: 800 },
      commissionMinor: '160000',
    });
  });
});

describe('partner economics calculator', () => {
  it('applies diagnostic 7% with a 500 KZT floor', () => {
    const result = calculatePartnerEconomics({ ...base, vertical: 'DIAGNOSTIC_3D', grossMinor: 5_000n * 100n }, diagnostic);
    expect(result.commissionMinor).toBe(50_000n);

    const normal = calculatePartnerEconomics({ ...base, vertical: 'DIAGNOSTIC_3D', grossMinor: 10_000n * 100n }, diagnostic);
    expect(normal.commissionMinor).toBe(70_000n);
  });

  it('applies diagnostic 3,000 KZT cap', () => {
    const result = calculatePartnerEconomics({ ...base, vertical: 'DIAGNOSTIC_3D', grossMinor: 100_000n * 100n }, diagnostic);
    expect(result.commissionMinor).toBe(300_000n);
  });

  it('never lets a minimum fee exceed gross or create negative partner revenue', () => {
    const smallGross = 10_000n;
    const cases = [
      calculatePartnerEconomics({ ...base, vertical: 'DIAGNOSTIC_3D', grossMinor: smallGross }, diagnostic),
      calculatePartnerEconomics({ ...base, vertical: 'MEDICAL_ANALYSIS', grossMinor: smallGross }, analysis),
      calculatePartnerEconomics({ ...base, vertical: 'DENTAL_LAB', grossMinor: smallGross, monthlyGmvMinor: smallGross }, dentalLab),
    ];

    for (const result of cases) {
      expect(result.commissionMinor).toBe(smallGross);
      expect(result.partnerRevenueMinor).toBe(0n);
      expect(result.partnerRevenueMinor).toBeGreaterThanOrEqual(0n);
      expect(result.commissionMinor).toBeLessThanOrEqual(result.grossMinor);
    }

    const zero = calculatePartnerEconomics({ ...base, vertical: 'DIAGNOSTIC_3D', grossMinor: 0n }, diagnostic);
    expect(zero.commissionMinor).toBe(0n);
    expect(zero.partnerRevenueMinor).toBe(0n);
  });

  it('applies medical analysis 6% with floor and cap', () => {
    const floor = calculatePartnerEconomics({ ...base, vertical: 'MEDICAL_ANALYSIS', grossMinor: 1_000n * 100n }, analysis);
    const normal = calculatePartnerEconomics({ ...base, vertical: 'MEDICAL_ANALYSIS', grossMinor: 10_000n * 100n }, analysis);
    const cap = calculatePartnerEconomics({ ...base, vertical: 'MEDICAL_ANALYSIS', grossMinor: 100_000n * 100n }, analysis);
    expect(floor.commissionMinor).toBe(15_000n);
    expect(normal.commissionMinor).toBe(60_000n);
    expect(cap.commissionMinor).toBe(250_000n);
  });

  it('selects dental-lab volume tiers from monthly GMV', () => {
    const low = calculatePartnerEconomics({ ...base, vertical: 'DENTAL_LAB', grossMinor: 100_000n * 100n, monthlyGmvMinor: 500_000n * 100n }, dentalLab);
    const high = calculatePartnerEconomics({ ...base, vertical: 'DENTAL_LAB', grossMinor: 100_000n * 100n, monthlyGmvMinor: 40_000_000n * 100n }, dentalLab);
    expect(low.commissionMinor).toBe(100_000n * 100n / 10n);
    expect(high.commissionMinor).toBe(100_000n * 100n / 20n);
  });

  it('never reports a healthy contribution margin when operating costs exceed commission', () => {
    const result = calculatePartnerEconomics({
      ...base,
      vertical: 'DIAGNOSTIC_3D',
      grossMinor: 10_000n * 100n,
      paymentCostMinor: 100_000n,
      aiCostMinor: 50_000n,
    }, diagnostic);
    expect(result.status).toBe('LOSS');
    expect(result.contributionMarginMinor).toBeLessThan(0n);
  });

  it('preserves the exact rule snapshot used for the calculation', () => {
    const result = calculatePartnerEconomics({ ...base, vertical: 'DIAGNOSTIC_3D', grossMinor: 20_000n * 100n }, diagnostic);
    expect(result.rule.version).toBe(1);
    expect(result.rule.minFeeMinor).toBe(50_000n);
    expect(result.rule.maxFeeMinor).toBe(300_000n);
  });
  it('aggregates durable transparency rows and emits discrepancy/low-margin/loss alerts', () => {
    const rows = [
      { transactionId:'t1', vertical:'DIAGNOSTIC_3D', partnerId:'p1', branchId:'b1', operationId:'o1', grossMinor:100000n, commissionMinor:7000n, partnerPayoutMinor:93000n, costMinor:2000n, contributionMarginMinor:5000n, contributionMarginBps:500, status:'HEALTHY', economicsVersion:1 },
      { transactionId:'t2', vertical:'MEDICAL_ANALYSIS', partnerId:'p2', branchId:'b2', operationId:'o2', grossMinor:100000n, commissionMinor:6000n, partnerPayoutMinor:94000n, costMinor:6000n, contributionMarginMinor:0n, contributionMarginBps:0, status:'LOW_MARGIN', economicsVersion:1 },
      { transactionId:'t3', vertical:'DENTAL_LAB', partnerId:'p3', branchId:'b3', operationId:'o3', grossMinor:100000n, commissionMinor:8000n, partnerPayoutMinor:92000n, costMinor:9000n, contributionMarginMinor:-1000n, contributionMarginBps:-100, status:'LOSS', economicsVersion:1 },
      { transactionId:'t4', vertical:'DENTAL_LAB', partnerId:'p3', branchId:'b3', operationId:'o4', grossMinor:100000n, commissionMinor:8000n, partnerPayoutMinor:91000n, costMinor:1000n, contributionMarginMinor:7000n, contributionMarginBps:700, status:'HEALTHY', economicsVersion:1 },
    ] as any;
    const dashboard = buildPartnerEconomicsDashboard(rows, { from:null, to:null });
    expect(dashboard.byVertical.find(x => x.vertical === 'DENTAL_LAB')?.operations).toBe(2);
    expect(dashboard.byVertical.find(x => x.vertical === 'DENTAL_LAB')?.discrepancyCount).toBe(1);
    expect(dashboard.alerts.some(x => x.type === 'LOW_MARGIN')).toBe(true);
    expect(dashboard.alerts.some(x => x.type === 'LOSS')).toBe(true);
    expect(dashboard.alerts.some(x => x.type === 'DISCREPANCY' && x.transactionId === 't4')).toBe(true);
  });

});


describe('partner economics reconciliation', () => {
  it('flags a durable ledger transaction when its immutable economics rule snapshot is missing or malformed', async () => {
    const db = {
      payout: { findMany: async () => [] },
      transaction: {
        findMany: async () => [{
          id: 'tx-rule-missing',
          type: 'partner_economics',
          status: 'completed',
          currency: 'KZT',
          amount: 100_000n,
          refType: 'DIAGNOSTIC_3D',
          refId: 'operation-rule-missing',
          meta: {
            partnerId: 'center-1',
            vertical: 'DIAGNOSTIC_3D',
            operationId: 'operation-rule-missing',
            economicsVersion: 1,
            commissionMinor: '7000',
            partnerRevenueMinor: '93000',
          },
          ledgerEntries: [
            { direction: 'debit', amount: 100_000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
            { direction: 'credit', amount: 93_000n, wallet: { ownerType: 'PARTNER', ownerId: 'center-1' } },
            { direction: 'credit', amount: 7_000n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
          ],
        }],
      },
    } as any;
    const result = await reconcilePartnerEconomics({}, db);
    expect(result.rows[0].balanced).toBe(true);
    expect(result.rows[0].amountsMatchSnapshot).toBe(true);
    expect(result.rows[0].ruleSnapshotIntact).toBe(false);
    expect(result.discrepancies).toBe(1);
  });

  it('intersects partner and branch filters instead of allowing one JSON filter to overwrite the other', async () => {
    const findMany = vi.fn(async (_args: any) => [
      { id: 'wanted', amount: 100n, type: 'partner_economics', status: 'completed', currency: 'KZT', refType: 'DENTAL_LAB', refId: 'wanted', meta: { partnerId: 'lab-1', branchId: 'branch-2', vertical: 'DENTAL_LAB', operationId: 'wanted', commissionMinor: '10', partnerRevenueMinor: '90' }, ledgerEntries: [] },
      { id: 'wrong-branch', amount: 100n, type: 'partner_economics', status: 'completed', currency: 'KZT', refType: 'DENTAL_LAB', refId: 'wrong-branch', meta: { partnerId: 'lab-1', branchId: 'branch-1', vertical: 'DENTAL_LAB', operationId: 'wrong-branch', commissionMinor: '10', partnerRevenueMinor: '90' }, ledgerEntries: [] },
      { id: 'wrong-partner', amount: 100n, type: 'partner_economics', status: 'completed', currency: 'KZT', refType: 'DENTAL_LAB', refId: 'wrong-partner', meta: { partnerId: 'lab-2', branchId: 'branch-2', vertical: 'DENTAL_LAB', operationId: 'wrong-partner', commissionMinor: '10', partnerRevenueMinor: '90' }, ledgerEntries: [] },
    ]);
    const db = { payout: { findMany: vi.fn(async () => []) }, transaction: { findMany } } as any;
    const result = await reconcilePartnerEconomics({ partnerId: 'lab-1', branchId: 'branch-2' }, db);

    expect(result.rows.map((row) => row.transactionId)).toEqual(['wanted']);
    expect(findMany.mock.calls[0][0].where.AND).toEqual([
      { meta: { path: ['partnerId'], equals: 'lab-1' } },
      { meta: { path: ['branchId'], equals: 'branch-2' } },
    ]);
  });

  it('accepts a complete immutable economics rule snapshot at the ledger boundary', async () => {
    const db = {
      payout: { findMany: async () => [] },
      transaction: {
        findMany: async () => [{
          id: 'tx-rule-ok',
          type: 'partner_economics',
          status: 'completed',
          currency: 'KZT',
          amount: 100_000n,
          refType: 'DIAGNOSTIC_3D',
          refId: 'operation-rule-ok',
          meta: {
            partnerId: 'center-1',
            vertical: 'DIAGNOSTIC_3D',
            operationId: 'operation-rule-ok',
            economicsVersion: 1,
            policyVersion: 'DENTVISION_PARTNER_ECONOMICS_V1',
            commissionMinor: '7000',
            partnerRevenueMinor: '93000',
            costs: { payment: '0', ai: '0', storage: '0', support: '0', refundReserve: '0', tax: '0' },
            rule: {
              percentBps: 700,
              minFeeMinor: '50000',
              maxFeeMinor: '300000',
              subscriptionMinor: '4990000',
              effectiveFrom: '2026-09-11T00:00:00.000Z',
            },
          },
          ledgerEntries: [
            { direction: 'debit', amount: 100_000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
            { direction: 'credit', amount: 93_000n, wallet: { ownerType: 'PARTNER', ownerId: 'center-1' } },
            { direction: 'credit', amount: 7_000n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
          ],
        }],
      },
    } as any;
    const result = await reconcilePartnerEconomics({}, db);
    expect(result.rows[0].ruleSnapshotIntact).toBe(true);
    expect(result.rows[0].ledgerRoutingIntact).toBe(true);
    expect(result.rows[0].transactionMetadataIntact).toBe(true);
    expect(result.discrepancies).toBe(0);
  });

  it('detects balanced totals that were routed to the wrong partner wallet', async () => {
    const db = {
      payout: { findMany: async () => [] },
      transaction: {
        findMany: async () => [{
          id: 'tx-wrong-wallet',
          type: 'partner_economics',
          status: 'completed',
          currency: 'KZT',
          amount: 100_000n,
          refType: 'DIAGNOSTIC_3D',
          refId: 'operation-wrong-wallet',
          meta: {
            partnerId: 'center-1',
            vertical: 'DIAGNOSTIC_3D',
            operationId: 'operation-wrong-wallet',
            economicsVersion: 1,
            policyVersion: 'DENTVISION_PARTNER_ECONOMICS_V1',
            commissionMinor: '7000',
            partnerRevenueMinor: '93000',
            costs: { payment: '0', ai: '0', storage: '0', support: '0', refundReserve: '0', tax: '0' },
            rule: {
              percentBps: 700,
              minFeeMinor: '50000',
              maxFeeMinor: '300000',
              subscriptionMinor: '4990000',
              effectiveFrom: '2026-09-11T00:00:00.000Z',
            },
          },
          ledgerEntries: [
            { direction: 'debit', amount: 100_000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
            { direction: 'credit', amount: 93_000n, wallet: { ownerType: 'PARTNER', ownerId: 'another-center' } },
            { direction: 'credit', amount: 7_000n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
          ],
        }],
      },
    } as any;

    const result = await reconcilePartnerEconomics({}, db);
    expect(result.rows[0].balanced).toBe(true);
    expect(result.rows[0].amountsMatchSnapshot).toBe(true);
    expect(result.rows[0].ledgerRoutingIntact).toBe(false);
    expect(result.discrepancies).toBe(1);
  });

  it('detects invalid currency or lifecycle state on an otherwise balanced record', async () => {
    const db = {
      payout: { findMany: async () => [] },
      transaction: {
        findMany: async () => [{
          id: 'tx-wrong-currency',
          type: 'partner_economics',
          status: 'pending',
          currency: 'USD',
          amount: 100_000n,
          refType: 'DIAGNOSTIC_3D',
          refId: 'operation-wrong-currency',
          meta: {
            partnerId: 'center-1',
            vertical: 'DIAGNOSTIC_3D',
            operationId: 'operation-wrong-currency',
            economicsVersion: 1,
            policyVersion: 'DENTVISION_PARTNER_ECONOMICS_V1',
            commissionMinor: '7000',
            partnerRevenueMinor: '93000',
            costs: { payment: '0', ai: '0', storage: '0', support: '0', refundReserve: '0', tax: '0' },
            rule: {
              percentBps: 700,
              minFeeMinor: '50000',
              maxFeeMinor: '300000',
              subscriptionMinor: '4990000',
              effectiveFrom: '2026-09-11T00:00:00.000Z',
            },
          },
          ledgerEntries: [
            { direction: 'debit', amount: 100_000n, wallet: { ownerType: 'GATEWAY', ownerId: 'system' } },
            { direction: 'credit', amount: 93_000n, wallet: { ownerType: 'PARTNER', ownerId: 'center-1' } },
            { direction: 'credit', amount: 7_000n, wallet: { ownerType: 'PLATFORM', ownerId: 'system' } },
          ],
        }],
      },
    } as any;
    const result = await reconcilePartnerEconomics({}, db);
    expect(result.rows[0].ledgerRoutingIntact).toBe(true);
    expect(result.rows[0].transactionMetadataIntact).toBe(false);
    expect(result.discrepancies).toBe(1);
  });

});

describe('partner economics transparency read model', () => {
  it('aggregates durable payout, costs and contribution by partner', async () => {
    const db = {
      payout: { findMany: async () => [{ id: 'payout-1', amount: 930_000n, status: 'approved', wallet: { ownerId: 'center-1' }, createdAt: new Date() }] },
      transaction: {
        findMany: async () => [{
          id: 'tx-1',
          amount: 1_000_000n,
          refType: 'DIAGNOSTIC_3D',
          refId: 'operation-1',
          meta: {
            partnerId: 'center-1',
            branchId: 'branch-1',
            commissionMinor: '70000',
            partnerRevenueMinor: '930000',
            contributionMarginMinor: '65000',
            economicsVersion: 1,
            status: 'HEALTHY',
            costs: { payment: '5000', ai: '0', storage: '0', support: '0', refundReserve: '0', tax: '0' },
          },
          ledgerEntries: [
            { direction: 'debit', amount: 1_000_000n },
            { direction: 'credit', amount: 930_000n },
            { direction: 'credit', amount: 70_000n },
          ],
        }],
      },
    } as any;

    const result = await getPartnerEconomicsTransparency({ partnerId: 'center-1', branchId: 'branch-1' }, db);
    expect(result.totals.operations).toBe(1);
    expect(result.totals.grossMinor).toBe(1_000_000n);
    expect(result.totals.commissionMinor).toBe(70_000n);
    expect(result.totals.partnerPayoutMinor).toBe(930_000n);
    expect(result.totals.costMinor).toBe(5_000n);
    expect(result.totals.contributionMarginMinor).toBe(65_000n);
    expect(result.rows[0].economicsVersion).toBe(1);
    expect(result.rows[0].branchId).toBe('branch-1');
    // Organization-level payouts are deliberately suppressed in branch reports.
    expect(result.rows[0].payoutStatus).toBeNull();
    expect(result.rows[0].payoutAmountMinor).toBeNull();
  });

  it('intersects partner and branch filters and suppresses organization-level payouts in branch reports', async () => {
    const findMany = vi.fn(async (_args: any) => [
      { id: 'wanted', amount: 100n, refType: 'DENTAL_LAB', refId: 'wanted', meta: { partnerId: 'lab-1', branchId: 'branch-2', commissionMinor: '10', partnerRevenueMinor: '90', contributionMarginMinor: '10', status: 'HEALTHY', economicsVersion: 1, costs: {} }, ledgerEntries: [] },
      { id: 'wrong-branch', amount: 100n, refType: 'DENTAL_LAB', refId: 'wrong-branch', meta: { partnerId: 'lab-1', branchId: 'branch-1', commissionMinor: '10', partnerRevenueMinor: '90', contributionMarginMinor: '10', status: 'HEALTHY', economicsVersion: 1, costs: {} }, ledgerEntries: [] },
      { id: 'wrong-partner', amount: 100n, refType: 'DENTAL_LAB', refId: 'wrong-partner', meta: { partnerId: 'lab-2', branchId: 'branch-2', commissionMinor: '10', partnerRevenueMinor: '90', contributionMarginMinor: '10', status: 'HEALTHY', economicsVersion: 1, costs: {} }, ledgerEntries: [] },
    ]);
    const payoutFindMany = vi.fn(async () => [{ id: 'payout-org', amount: 90n, status: 'paid', wallet: { ownerId: 'lab-1' }, createdAt: new Date() }]);
    const db = { payout: { findMany: payoutFindMany }, transaction: { findMany } } as any;
    const result = await getPartnerEconomicsTransparency({ partnerId: 'lab-1', branchId: 'branch-2' }, db);

    expect(result.rows.map((row) => row.transactionId)).toEqual(['wanted']);
    expect(result.rows[0].payoutId).toBeNull();
    expect(result.rows[0].payoutAmountMinor).toBeNull();
    expect(result.totals.operations).toBe(1);
    expect(payoutFindMany).not.toHaveBeenCalled();
    expect(findMany.mock.calls[0][0].where.AND).toEqual([
      { meta: { path: ['partnerId'], equals: 'lab-1' } },
      { meta: { path: ['branchId'], equals: 'branch-2' } },
    ]);
  });

  it('filters branch without recomputing historical economics', async () => {
    const db = {
      payout: { findMany: async () => [] },
      transaction: {
        findMany: async () => [
          { id: 'a', amount: 100n, refType: 'DENTAL_LAB', refId: 'a', meta: { partnerId: 'lab', branchId: 'b1', commissionMinor: '10', partnerRevenueMinor: '90', contributionMarginMinor: '10', status: 'HEALTHY', economicsVersion: 1, costs: {} }, ledgerEntries: [] },
          { id: 'b', amount: 200n, refType: 'DENTAL_LAB', refId: 'b', meta: { partnerId: 'lab', branchId: 'b2', commissionMinor: '20', partnerRevenueMinor: '180', contributionMarginMinor: '20', status: 'HEALTHY', economicsVersion: 1, costs: {} }, ledgerEntries: [] },
        ],
      },
    } as any;
    const result = await getPartnerEconomicsTransparency({ branchId: 'b2' }, db);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].transactionId).toBe('b');
    expect(result.totals.grossMinor).toBe(200n);
  });
});

describe('signed partner-agreement commission', () => {
  it('uses the exact agreed BPS instead of global minimums or volume tiers', () => {
    const result = calculatePartnerEconomics({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      grossMinor: 10_000n,
      agreementCommissionBps: 125,
    }, diagnostic);
    expect(result.commissionMinor).toBe(125n);
    expect(result.partnerRevenueMinor).toBe(9_875n);
  });

  it('honours an explicit zero-commission agreement', () => {
    const result = calculatePartnerEconomics({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      grossMinor: 25_000n,
      agreementCommissionBps: 0,
    }, analysis);
    expect(result.commissionMinor).toBe(0n);
    expect(result.partnerRevenueMinor).toBe(25_000n);
  });
});

describe('bilateral commission override bounds', () => {
  it('rejects fractional, negative and out-of-range BPS values', () => {
    expect(() => calculatePartnerEconomics({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      grossMinor: 10_000n,
      agreementCommissionBps: 1.5,
    }, diagnostic)).toThrow(/between 0 and 10000/);
    expect(() => calculatePartnerEconomics({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      grossMinor: 10_000n,
      agreementCommissionBps: 10_001,
    }, diagnostic)).toThrow(/between 0 and 10000/);
  });
});
