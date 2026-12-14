import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * settlePaidPayment used to call recordSale/activateClinicSubscriptionFromPayment/
 * markSettlementPaid without ever passing along the `tx` the caller's route handler
 * opened — each of those callees then wrote through the module-level `prisma`
 * singleton, so money could commit even when the outer transaction (the one
 * flipping payment.status to 'paid') later rolled back. These tests assert the
 * `db` argument given to settlePaidPayment is the *exact* object threaded into
 * every branch's callee — not the global prisma client, not a new default.
 */

const { recordSaleTx, recordPartnerEconomics, activateClinicSubscriptionFromPayment, isSaasPlanId, getPlanCatalog, getClinicSubscriptionAmountMinor, accrueSaasCashback, markSettlementPaid, writeRevenue } =
  vi.hoisted(() => ({
    recordSaleTx: vi.fn(),
    recordPartnerEconomics: vi.fn(),
    activateClinicSubscriptionFromPayment: vi.fn(),
    isSaasPlanId: vi.fn(() => true),
  getPlanCatalog: vi.fn(() => [{ id: 'professional', amountMinor: '3990000' }, { id: 'enterprise', amountMinor: '7990000' }]),
    getClinicSubscriptionAmountMinor: vi.fn((plan: string, months: unknown) => {
      const monthly: Record<string, bigint> = { starter: 1_990_000n, professional: 3_990_000n, enterprise: 7_990_000n };
      if (typeof months !== 'number' || !Number.isInteger(months) || months < 1 || months > 24 || !monthly[plan]) return null;
      return monthly[plan] * BigInt(months);
    }),
    accrueSaasCashback: vi.fn(),
    markSettlementPaid: vi.fn(),
    writeRevenue: vi.fn(),
  }));

vi.mock('../../lib/prisma.js', () => ({ default: {} }));
vi.mock('../finance/finance.service.js', () => ({ recordSaleTx }));
vi.mock('../finance/partner-economics.service.js', () => ({ recordPartnerEconomics }));
vi.mock('../finance/revenue.service.js', () => ({ writeRevenue }));
vi.mock('../billing/clinicSubscription.service.js', () => ({
  activateClinicSubscriptionFromPayment,
  isSaasPlanId,
  getPlanCatalog,
  getClinicSubscriptionAmountMinor,
}));
vi.mock('../dentcash/cashback.engine.js', () => ({ accrueSaasCashback }));
vi.mock('../diagnostics/settlement.service.js', () => ({ markSettlementPaid }));

import { settlePaidPayment, claimPaymentForSettlement } from './payments.routes.js';

beforeEach(() => {
  vi.clearAllMocks();
  recordSaleTx.mockResolvedValue({ id: 'txn' });
  recordPartnerEconomics.mockResolvedValue({ id: 'economics-txn' });
  fakeTx.labOrder.findUnique.mockResolvedValue({
    id: 'lab-order-1',
    clinicId: 'clinic-1',
    status: 'delivered',
    serviceId: 'service-1',
    servicePriceSnapshot: 15_000,
    files: { meta: {
      laboratoryId: 'lab-1',
      technicianId: 'tech-1',
      clinicAcceptance: { status: 'accepted', shipmentId: 'shipment-1' },
    } },
    dentalLabShipments: [{
      id: 'shipment-1', laboratoryId: 'lab-1', status: 'delivered',
      deliveredAt: new Date('2026-11-24T10:00:00.000Z'),
      proofUrl: 'https://proof.example/receipt', recipientName: 'Clinic Reception',
    }],
    dentalLabInvoice: { id: 'invoice-1', amountMinor: 1_500_000n, status: 'issued', paymentId: null },
    patient: { branchId: 'branch-1' },
  });
  activateClinicSubscriptionFromPayment.mockResolvedValue({});
  accrueSaasCashback.mockResolvedValue(undefined);
  markSettlementPaid.mockResolvedValue(true);
  writeRevenue.mockResolvedValue({});
});

// A stand-in transaction client, deliberately a different object identity
// than anything settlePaidPayment could conjure up itself (e.g. the default
// parameter), so `toHaveBeenCalledWith(..., fakeTx)` proves the exact object
// was threaded through, not merely "some object".
const fakeTx = {
  __marker: 'fake-tx-client',
  labOrder: {
    findUnique: vi.fn(),
    update: vi.fn(async ({ data }: any) => ({ id: 'lab-order-1', ...data })),
  },
  dentalLabInvoice: { update: vi.fn(async ({ data }: any) => ({ id: 'invoice-1', ...data })) },
  $queryRawUnsafe: vi.fn(async (sql: string) => {
    if (sql.includes('FROM "medical_lab_orders"')) return [{ clinicId: 'clinic-1', labId: 'lab-1', branchId: 'branch-1', source: 'CLINIC_REFERRAL', status: 'verified' }];
    if (sql.includes('FROM "medical_lab_order_tests"')) return [{ price: '12000' }, { price: '3000' }];
    return [];
  }),
} as any;

describe('settlePaidPayment — db threading', () => {
  it('direct diagnostic booking branch: credits the center using the immutable booking price and branch', async () => {
    fakeTx.$queryRawUnsafe.mockResolvedValueOnce([{
      centerId: 'center-1',
      branchId: 'branch-1',
      source: 'WALK_IN',
      status: 'confirmed',
      priceMinor: 125000n,
    }]);

    await settlePaidPayment(
      {
        id: 'pay-diagnostic-1',
        refType: 'diagnostic_booking',
        refId: 'booking-direct-1',
        domain: 'diagnostics',
        sellerType: 'DIAGNOSTIC_CENTER',
        sellerId: 'center-1',
        amount: 125000n,
        meta: { centerId: 'center-1', branchId: 'branch-1' },
      },
      fakeTx,
    );

    expect(recordPartnerEconomics).toHaveBeenCalledWith({
      vertical: 'DIAGNOSTIC_3D',
      partnerId: 'center-1',
      grossMinor: 125000n,
      operationId: 'booking-direct-1',
      branchId: 'branch-1',
      paymentId: 'pay-diagnostic-1',
    }, fakeTx);
  });

  it('sale branch: passes db through to recordSaleTx', async () => {
    await settlePaidPayment(
      {
        id: 'pay-1',
        refType: 'sale',
        refId: null,
        domain: 'shop',
        sellerType: 'SUPPLIER',
        sellerId: 'sup-1',
        amount: 1000n,
        meta: null,
      },
      fakeTx,
    );
    expect(recordSaleTx).toHaveBeenCalledWith(expect.objectContaining({ refType: 'payment' }), fakeTx);
  });

  it('subscription branch: passes db through to activateClinicSubscriptionFromPayment', async () => {
    await settlePaidPayment(
      {
        id: 'pay-2',
        refType: 'subscription',
        refId: 'clinic-1',
        domain: null,
        sellerType: null,
        sellerId: null,
        amount: 3990000n,
        meta: { saasPlan: 'professional', months: 1 },
      },
      fakeTx,
    );
    expect(activateClinicSubscriptionFromPayment).toHaveBeenCalledWith(
      expect.objectContaining({ clinicId: 'clinic-1' }),
      fakeTx,
    );
    expect(writeRevenue).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'SaaS', amountMinor: 3990000n, refId: 'clinic-1' }),
      fakeTx,
    );
  });


  it('subscription branch: rejects a tampered amount before activation', async () => {
    await expect(settlePaidPayment(
      {
        id: 'pay-sub-bad',
        refType: 'subscription',
        refId: 'clinic-1',
        domain: null,
        sellerType: null,
        sellerId: null,
        amount: 3990001n,
        meta: { saasPlan: 'professional', months: 1 },
      },
      fakeTx,
    )).rejects.toThrow('Сумма платежа подписки не совпадает с каноническим тарифом');
    expect(activateClinicSubscriptionFromPayment).not.toHaveBeenCalled();
  });

  it('settlement branch: passes db through to markSettlementPaid', async () => {
    await settlePaidPayment(
      {
        id: 'pay-3',
        refType: 'settlement',
        refId: 'settlement-1',
        domain: null,
        sellerType: null,
        sellerId: null,
        amount: 5000n,
        meta: null,
      },
      fakeTx,
    );
    expect(markSettlementPaid).toHaveBeenCalledWith('settlement-1', 'pay-3', fakeTx);
  });

  it('defaults to the global prisma client when called without a db argument (standalone callers, e.g. shop.routes.ts DentCash-covered orders)', async () => {
    await settlePaidPayment({
      id: 'pay-4',
      refType: 'sale',
      refId: null,
      domain: 'shop',
      sellerType: 'SUPPLIER',
      sellerId: 'sup-1',
      amount: 1000n,
      meta: null,
    });
    const [, dbArg] = recordSaleTx.mock.calls[0];
    expect(dbArg).not.toBe(fakeTx);
    expect(dbArg).toBeDefined();
  });
});

describe('claimPaymentForSettlement — double-confirm race guard', () => {
  it('wins when the payment is not already paid', async () => {
    const db = { payment: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) } } as any;
    const won = await claimPaymentForSettlement(db, 'pay-1');
    expect(won).toBe(true);
    expect(db.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: { not: 'paid' } },
      data: { status: 'paid' },
    });
  });

  it('loses when the payment was already flipped to paid (by itself or a racer)', async () => {
    const db = { payment: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) } } as any;
    const won = await claimPaymentForSettlement(db, 'pay-1');
    expect(won).toBe(false);
  });

  it('under true concurrency, only one of two racing claims wins — simulated via a stateful fake DB', async () => {
    // Models the guarantee an atomic `UPDATE ... WHERE status != 'paid'` gives
    // in Postgres: whichever request's UPDATE statement the DB serializes
    // first flips the row and claims count=1; the second sees the row already
    // 'paid' and gets count=0. No lock is taken in application code — the
    // conditional WHERE clause is the entire guard.
    let status: 'pending' | 'paid' = 'pending';
    const db = {
      payment: {
        updateMany: vi.fn(async () => {
          if (status === 'paid') return { count: 0 };
          status = 'paid';
          return { count: 1 };
        }),
      },
    } as any;

    const [first, second] = await Promise.all([
      claimPaymentForSettlement(db, 'pay-race'),
      claimPaymentForSettlement(db, 'pay-race'),
    ]);

    const winners = [first, second].filter(Boolean);
    expect(winners).toHaveLength(1);
  });

  it('dental lab branch: settles only the delivered service snapshot through partner economics', async () => {
    await settlePaidPayment(
      { id: 'pay-dental-1', refType: 'dental_lab_order', refId: 'lab-order-1', domain: 'dental_lab', sellerType: 'LABORATORY', sellerId: 'lab-1', amount: 1_500_000n, meta: { invoiceId: 'invoice-1' } },
      fakeTx,
    );
    expect(recordPartnerEconomics).toHaveBeenCalledWith({
      vertical: 'DENTAL_LAB',
      partnerId: 'lab-1',
      grossMinor: 1_500_000n,
      operationId: 'lab-order-1',
      branchId: 'branch-1',
      paymentId: 'pay-dental-1',
    }, fakeTx);
    expect(fakeTx.dentalLabInvoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { status: 'paid', paymentId: 'pay-dental-1', paidAt: expect.any(Date) } });
    expect(fakeTx.labOrder.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'lab-order-1' },
      data: { files: expect.objectContaining({
        meta: expect.objectContaining({
          laboratoryId: 'lab-1',
          payment: expect.objectContaining({ paymentId: 'pay-dental-1', status: 'paid', amountMinor: '1500000' }),
        }),
      }) },
    }));
  });

  it('dental lab branch: rolls back when the paid amount differs from the immutable service snapshot', async () => {
    fakeTx.labOrder.findUnique.mockResolvedValueOnce({
      id: 'lab-order-1', clinicId: 'clinic-1', status: 'delivered', serviceId: 'service-1',
      servicePriceSnapshot: 15_000,
      files: { meta: { laboratoryId: 'lab-1', clinicAcceptance: { status: 'accepted', shipmentId: 'shipment-1' } } },
      dentalLabShipments: [{
        id: 'shipment-1', laboratoryId: 'lab-1', status: 'delivered',
        deliveredAt: new Date('2026-11-24T10:00:00.000Z'),
        proofUrl: 'https://proof.example/receipt', recipientName: 'Clinic Reception',
      }],
      patient: { branchId: 'branch-1' },
      dentalLabInvoice: { id: 'invoice-1', amountMinor: 1_500_000n, status: 'issued', paymentId: null },
    });
    await expect(settlePaidPayment(
      { id: 'pay-dental-bad', refType: 'dental_lab_order', refId: 'lab-order-1', domain: 'dental_lab', sellerType: null, sellerId: null, amount: 1_499_999n, meta: { invoiceId: 'invoice-1' } },
      fakeTx,
    )).rejects.toThrow('Сумма оплаты зуботехнического заказа не совпадает');
    expect(recordPartnerEconomics).not.toHaveBeenCalled();
    expect(fakeTx.labOrder.update).not.toHaveBeenCalled();
  });

  it('dental lab branch: rejects settlement before confirmed delivery', async () => {
    fakeTx.labOrder.findUnique.mockResolvedValueOnce({
      id: 'lab-order-1', clinicId: 'clinic-1', status: 'ready', serviceId: 'service-1',
      servicePriceSnapshot: 15_000, files: { meta: { laboratoryId: 'lab-1' } }, patient: { branchId: 'branch-1' },
      dentalLabInvoice: { id: 'invoice-1', amountMinor: 1_500_000n, status: 'issued', paymentId: null },
    });
    await expect(settlePaidPayment(
      { id: 'pay-dental-early', refType: 'dental_lab_order', refId: 'lab-order-1', domain: 'dental_lab', sellerType: null, sellerId: null, amount: 1_500_000n, meta: { invoiceId: 'invoice-1' } },
      fakeTx,
    )).rejects.toThrow('должен быть передан клинике');
    expect(recordPartnerEconomics).not.toHaveBeenCalled();
  });

  it('dental lab branch: refuses settlement until the clinic accepts the latest delivery', async () => {
    fakeTx.labOrder.findUnique.mockResolvedValueOnce({
      id: 'lab-order-1',
      clinicId: 'clinic-1',
      status: 'delivered',
      serviceId: 'service-1',
      servicePriceSnapshot: 15_000,
      files: { meta: { laboratoryId: 'lab-1' } },
      dentalLabShipments: [{
        id: 'shipment-1', laboratoryId: 'lab-1', status: 'delivered',
        deliveredAt: new Date('2026-11-24T10:00:00.000Z'),
        proofUrl: 'https://proof.example/receipt', recipientName: 'Clinic Reception',
      }],
      dentalLabInvoice: { id: 'invoice-1', amountMinor: 1_500_000n, status: 'issued', paymentId: null },
      patient: { branchId: 'branch-1' },
    });
    await expect(settlePaidPayment(
      { id: 'pay-dental-unaccepted', refType: 'dental_lab_order', refId: 'lab-order-1', domain: 'dental_lab', sellerType: null, sellerId: null, amount: 1_500_000n, meta: { invoiceId: 'invoice-1' } },
      fakeTx,
    )).rejects.toThrow('клиникой последней поставки');
    expect(recordPartnerEconomics).not.toHaveBeenCalled();
    expect(fakeTx.dentalLabInvoice.update).not.toHaveBeenCalled();
    expect(fakeTx.labOrder.update).not.toHaveBeenCalled();
  });

  it('medical lab branch: derives the order amount and records canonical partner economics', async () => {
    await settlePaidPayment(
      { id: 'pay-med-1', refType: 'medical_lab_order', refId: 'lab-order-1', domain: 'medical', sellerType: null, sellerId: null, amount: 1_500_000n, meta: null },
      fakeTx,
    );
    expect(recordPartnerEconomics).toHaveBeenCalledWith({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      grossMinor: 1_500_000n,
      operationId: 'lab-order-1',
      branchId: 'branch-1',
      paymentId: 'pay-med-1',
    }, fakeTx);
  });

  it('accepted → paid → settled: two concurrent confirmations produce one settlement side effect', async () => {
    let status: 'accepted' | 'paid' = 'accepted';
    const db = {
      payment: {
        updateMany: vi.fn(async () => {
          if (status === 'paid') return { count: 0 };
          status = 'paid';
          return { count: 1 };
        }),
      },
      $queryRawUnsafe: fakeTx.$queryRawUnsafe,
    } as any;

    const payment = {
      id: 'pay-integrated-race',
      refType: 'medical_lab_order',
      refId: 'lab-order-race',
      domain: 'medical',
      sellerType: null,
      sellerId: null,
      amount: 1_500_000n,
      meta: null,
    };

    const settleOne = async () => {
      if (!(await claimPaymentForSettlement(db, payment.id))) return false;
      await settlePaidPayment(payment, db);
      return true;
    };

    const [first, second] = await Promise.all([settleOne(), settleOne()]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(recordPartnerEconomics).toHaveBeenCalledTimes(1);
    expect(recordPartnerEconomics).toHaveBeenCalledWith({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      grossMinor: 1_500_000n,
      operationId: 'lab-order-race',
      branchId: 'branch-1',
      paymentId: 'pay-integrated-race',
    }, db);
  });

  it('direct medical lab branch: credits the saved snapshot, not the current catalogue price', async () => {
    fakeTx.$queryRawUnsafe
      .mockResolvedValueOnce([{
        clinicId: null, labId: 'lab-1', branchId: 'branch-1',
        source: 'PUBLIC_ONLINE', status: 'verified',
      }])
      .mockResolvedValueOnce([{ priceMinor: 1_500_000n, price: '99999' }]);

    await settlePaidPayment(
      { id: 'pay-med-direct-1', refType: 'medical_lab_order', refId: 'direct-lab-order-1', domain: 'medical', sellerType: null, sellerId: null, amount: 1_500_000n, meta: null },
      fakeTx,
    );

    expect(recordPartnerEconomics).toHaveBeenCalledWith({
      vertical: 'MEDICAL_ANALYSIS',
      partnerId: 'lab-1',
      grossMinor: 1_500_000n,
      operationId: 'direct-lab-order-1',
      branchId: 'branch-1',
      paymentId: 'pay-med-direct-1',
    }, fakeTx);
  });

  it('direct medical lab branch: refuses settlement of cancelled orders', async () => {
    fakeTx.$queryRawUnsafe.mockResolvedValueOnce([{
      clinicId: null, labId: 'lab-1', branchId: 'branch-1',
      source: 'WALK_IN', status: 'cancelled',
    }]);

    await expect(settlePaidPayment(
      { id: 'pay-med-cancelled', refType: 'medical_lab_order', refId: 'cancelled-order', domain: 'medical', sellerType: null, sellerId: null, amount: 1_500_000n, meta: null },
      fakeTx,
    )).rejects.toThrow('Заказ отменён или больше не принимает оплату');
    expect(recordPartnerEconomics).not.toHaveBeenCalled();
  });

  it('direct medical lab branch: refuses settlement without a saved price for every test', async () => {
    fakeTx.$queryRawUnsafe
      .mockResolvedValueOnce([{
        clinicId: null, labId: 'lab-1', branchId: 'branch-1',
        source: 'WALK_IN', status: 'verified',
      }])
      .mockResolvedValueOnce([{ priceMinor: null, price: '15000' }]);

    await expect(settlePaidPayment(
      { id: 'pay-med-no-snapshot', refType: 'medical_lab_order', refId: 'no-snapshot-order', domain: 'medical', sellerType: null, sellerId: null, amount: 1_500_000n, meta: null },
      fakeTx,
    )).rejects.toThrow('Заказ лаборатории не найден или не имеет полного снимка цены');
    expect(recordPartnerEconomics).not.toHaveBeenCalled();
  });

  it('medical lab branch: rejects a payment amount that differs from the priced tests', async () => {
    await expect(settlePaidPayment(
      { id: 'pay-med-2', refType: 'medical_lab_order', refId: 'lab-order-2', domain: 'medical', sellerType: null, sellerId: null, amount: 1_400_000n, meta: null },
      fakeTx,
    )).rejects.toThrow('Сумма оплаты медицинского анализа не совпадает');
    expect(recordPartnerEconomics).not.toHaveBeenCalled();
  });
});


describe('Shop order settlement compare-and-set', () => {
  it('does not post a sale when cancellation or another transition wins the order status race', async () => {
    const db = {
      order: {
        findUnique: vi.fn().mockResolvedValue({ id: 'order-cancel-race', status: 'pending', items: [], meta: { source: 'checkout' } }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      transaction: { findFirst: vi.fn() },
    } as any;
    const settled = await settlePaidPayment({
      id: 'payment-cancel-race', refType: 'order', refId: 'order-cancel-race',
      domain: 'shop', sellerType: null, sellerId: null, amount: 1000n, meta: null,
    }, db);
    expect(settled).toBe(false);
    expect(db.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'order-cancel-race', status: 'pending' },
      data: expect.objectContaining({ status: 'paid', paymentStatus: 'paid' }),
    }));
    expect(db.transaction.findFirst).not.toHaveBeenCalled();
    expect(recordSaleTx).not.toHaveBeenCalled();
  });

  it('treats an already-paid order as an idempotent success without posting another sale', async () => {
    const db = {
      order: {
        findUnique: vi.fn().mockResolvedValue({ id: 'order-already-paid', status: 'paid', items: [], meta: {} }),
        updateMany: vi.fn(),
      },
      transaction: { findFirst: vi.fn() },
    } as any;
    const settled = await settlePaidPayment({
      id: 'payment-repeat-confirm', refType: 'order', refId: 'order-already-paid',
      domain: 'shop', sellerType: null, sellerId: null, amount: 1000n, meta: null,
    }, db);
    expect(settled).toBe(true);
    expect(db.order.updateMany).not.toHaveBeenCalled();
    expect(recordSaleTx).not.toHaveBeenCalled();
  });

  it('does not attempt to revive an order already cancelled before a late payment callback', async () => {
    const db = {
      order: {
        findUnique: vi.fn().mockResolvedValue({ id: 'order-already-cancelled', status: 'cancelled', items: [], meta: {} }),
        updateMany: vi.fn(),
      },
      transaction: { findFirst: vi.fn() },
    } as any;
    const settled = await settlePaidPayment({
      id: 'payment-late-callback', refType: 'order', refId: 'order-already-cancelled',
      domain: 'shop', sellerType: null, sellerId: null, amount: 1000n, meta: null,
    }, db);
    expect(settled).toBe(false);
    expect(db.order.updateMany).not.toHaveBeenCalled();
    expect(recordSaleTx).not.toHaveBeenCalled();
  });
});


describe('Shop order seller allocation on preview-only checkout', () => {
  it('settles each supplier from its own item lines and keeps platform goods separate', async () => {
    const db = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'order-mixed-sellers',
          status: 'pending',
          total: 2_750,
          items: [
            { product_id: 'a-1', supplier_id: 'supplier-a', price: 1_000, quantity: 2 },
            { product_id: 'b-1', supplier_id: 'supplier-b', price: 250, quantity: 1 },
            { product_id: 'p-1', supplier_id: null, price: 500, quantity: 1 },
          ],
          meta: { deliveryChargeStatus: 'PREVIEW_ONLY', deliveryCost: 0, dentCashMinor: '0' },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      transaction: { findFirst: vi.fn().mockResolvedValue(null) },
    } as any;

    const settled = await settlePaidPayment({
      id: 'pay-mixed-sellers', refType: 'order', refId: 'order-mixed-sellers',
      domain: 'shop', sellerType: null, sellerId: null, amount: 275_000n, meta: null,
    }, db);

    expect(settled).toBe(true);
    expect(recordSaleTx).toHaveBeenCalledTimes(3);
    expect(recordSaleTx).toHaveBeenNthCalledWith(1, expect.objectContaining({
      sellerType: 'SUPPLIER', sellerId: 'supplier-a', amountMinor: 200_000n,
    }), db);
    expect(recordSaleTx).toHaveBeenNthCalledWith(2, expect.objectContaining({
      sellerType: 'SUPPLIER', sellerId: 'supplier-b', amountMinor: 25_000n,
    }), db);
    expect(recordSaleTx).toHaveBeenNthCalledWith(3, expect.objectContaining({
      sellerType: 'PLATFORM', sellerId: 'system', amountMinor: 50_000n,
    }), db);
  });

  it('rejects a gateway payment that does not reconcile to new checkout merchandise', async () => {
    const db = {
      order: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'order-mismatch',
          status: 'pending',
          total: 2_750,
          items: [{ product_id: 'a-1', supplier_id: 'supplier-a', price: 1_000, quantity: 2 }],
          meta: { deliveryChargeStatus: 'PREVIEW_ONLY', deliveryCost: 0, dentCashMinor: '0' },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      transaction: { findFirst: vi.fn().mockResolvedValue(null) },
    } as any;

    await expect(settlePaidPayment({
      id: 'pay-mismatch', refType: 'order', refId: 'order-mismatch',
      domain: 'shop', sellerType: null, sellerId: null, amount: 200_000n, meta: null,
    }, db)).rejects.toThrow('Сумма заказа не совпадает с распределением товаров');
    expect(recordSaleTx).not.toHaveBeenCalled();
  });
});


describe('Academy settlement source-of-truth contract', () => {
  it('derives course payment amount and seller identity from the canonical course', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/payments/payments.routes.ts'),
      'utf8',
    );
    const start = source.indexOf('async function settleEnrollmentPayment(');
    const end = source.indexOf('async function settleAcademyEventPayment(', start);
    const block = source.slice(start, end);
    expect(block).toContain('const expectedAmountMinor = course.price == null ? 0n : tengeToMinor(course.price);');
    expect(block).toContain('if (expectedAmountMinor <= 0n || payment.amount !== expectedAmountMinor)');
    expect(block).toContain("const sellerType = course.lecturerId ? 'LECTURER' : course.academyId ? 'ACADEMY' : null;");
    expect(block).toContain('const sellerId = course.lecturerId || course.academyId || null;');
    expect(block).not.toContain('payment.sellerId');
    expect(block).not.toContain('payment.sellerType');
  });
});

describe('Subscription payment creation boundary', () => {
  it('requires scoped billing access and exact tariff amount before creating a subscription payment', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/payments/payments.routes.ts'),
      'utf8',
    );
    const createStart = source.indexOf("paymentsRouter.post('/', authenticate");
    const refundStart = source.indexOf("paymentsRouter.post('/:id/refund", createStart);
    const block = source.slice(createStart, refundStart);
    expect(block).toContain("if (refType === 'subscription')");
    expect(block).toContain("assertClinicBillingAccess(req.user!.id, String(refId))");
    expect(block).toContain("const expectedMinor = getClinicSubscriptionAmountMinor(saasPlan, months)");
    expect(block).toContain("if (expectedMinor === null)");
    expect(block).toContain("if (minor !== expectedMinor)");
  });
});

