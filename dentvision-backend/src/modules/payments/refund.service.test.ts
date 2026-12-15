import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { tx, prismaMock } = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    payment: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
    transaction: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    wallet: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    payout: { findMany: vi.fn() },
    dentalLabInvoice: { findUnique: vi.fn(), update: vi.fn() },
    schoolEnrollment: { findFirst: vi.fn(), updateMany: vi.fn() },
    dentCashLedger: { findMany: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  };
  return {
    tx,
    prismaMock: {
      $transaction: vi.fn(async (fn: (client: unknown) => unknown) => fn(tx)),
    },
  };
});

vi.mock('../../lib/prisma.js', () => ({ default: prismaMock }));

const { refundPayment, PaymentRefundError } = await import('./refund.service.js');

beforeEach(() => {
  vi.clearAllMocks();
  tx.payment.update.mockImplementation(async ({ data }: any) => ({ id: 'p1', amount: 10_000n, status: data.status }));
  tx.payment.findUniqueOrThrow.mockResolvedValue({ id: 'p1', amount: 10_000n, status: 'paid' });
  tx.transaction.create.mockImplementation(async ({ data }: any) => ({ id: 'r1', amount: data.amount, ...data }));
  tx.wallet.findUnique.mockResolvedValue({ balance: 100_000n });
  tx.wallet.update.mockResolvedValue({});
  tx.wallet.updateMany.mockResolvedValue({ count: 1 });
  tx.payout.findMany.mockResolvedValue([]);
  tx.dentalLabInvoice.findUnique.mockResolvedValue({ id: 'invoice-1', paymentId: 'p-dental-1', amountMinor: 10_000n, refundedMinor: 0n, status: 'paid' });
  tx.dentalLabInvoice.update.mockImplementation(async ({ data }: any) => ({ id: 'invoice-1', ...data }));
  tx.schoolEnrollment.findFirst.mockResolvedValue(null);
  tx.schoolEnrollment.updateMany.mockResolvedValue({ count: 1 });
  tx.dentCashLedger.findMany.mockResolvedValue([]);
  tx.dentCashLedger.updateMany.mockResolvedValue({ count: 1 });
  tx.dentCashLedger.create.mockImplementation(async ({ data }: any) => ({ id: 'cashback-reversal-1', ...data }));
});

function paidPayment() {
  // Clear unconsumed one-shot query results so an early return in one test
  // cannot leak a queued result into the next test.
  tx.transaction.findMany.mockReset();
  tx.payment.findUnique.mockResolvedValue({
    id: 'p1',
    amount: 10_000n,
    currency: 'KZT',
    status: 'paid',
    refType: 'sale',
    refId: 'p1',
    meta: {},
  });
  tx.transaction.findMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{
      id: 'sale-1',
      amount: 10_000n,
      ledgerEntries: [
        { walletId: 'gateway', direction: 'debit', amount: 10_000n },
        { walletId: 'seller', direction: 'credit', amount: 9_000n },
        { walletId: 'platform', direction: 'credit', amount: 1_000n },
      ],
    }]);
}

function paidDentalLabPayment() {
  // Clear unconsumed one-shot query results so an early return in one test
  // cannot leak a queued result into the next test.
  tx.transaction.findMany.mockReset();
  tx.payment.findUnique.mockResolvedValue({
    id: 'p-dental-1',
    amount: 10_000n,
    currency: 'KZT',
    status: 'paid',
    refType: 'dental_lab_order',
    refId: 'lab-order-1',
    meta: { clinicId: 'clinic-1', laboratoryId: 'lab-1', invoiceId: 'invoice-1' },
  });
  tx.transaction.findMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{
      id: 'partner-economics-1',
      amount: 10_000n,
      ledgerEntries: [
        { walletId: 'gateway', direction: 'debit', amount: 10_000n },
        { walletId: 'partner', direction: 'credit', amount: 9_200n },
        { walletId: 'platform', direction: 'credit', amount: 800n },
      ],
    }]);
}

function paidDiagnosticBookingPayment() {
  tx.transaction.findMany.mockReset();
  tx.payment.findUnique.mockResolvedValue({
    id: 'p-diagnostic-1',
    amount: 10_000n,
    currency: 'KZT',
    status: 'paid',
    refType: 'diagnostic_booking',
    refId: 'booking-1',
    meta: { centerId: 'center-1', branchId: 'branch-1' },
  });
  tx.transaction.findMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{
      id: 'diagnostic-partner-economics-1',
      amount: 10_000n,
      ledgerEntries: [
        { walletId: 'gateway', direction: 'debit', amount: 10_000n },
        { walletId: 'diagnostic-partner', direction: 'credit', amount: 9_300n },
        { walletId: 'platform', direction: 'credit', amount: 700n },
      ],
    }]);
}


function paidAcademyEnrollmentPayment() {
  tx.transaction.findMany.mockReset();
  tx.payment.findUnique.mockResolvedValue({
    id: 'p-academy-1',
    amount: 10_000n,
    currency: 'KZT',
    status: 'paid',
    refType: 'enrollment',
    refId: 'course-1',
    domain: 'school',
    meta: { userId: 'student-1', courseId: 'course-1' },
  });
  tx.schoolEnrollment.findFirst.mockResolvedValue({
    id: 'enrollment-1',
    userId: 'student-1',
    courseId: 'course-1',
    paidAmountMinor: 10_000n,
    accessStatus: 'active',
    completed: false,
  });
  tx.transaction.findMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{
      id: 'academy-sale-1',
      amount: 10_000n,
      ledgerEntries: [
        { walletId: 'gateway', direction: 'debit', amount: 10_000n },
        { walletId: 'academy', direction: 'credit', amount: 9_000n },
        { walletId: 'platform', direction: 'credit', amount: 1_000n },
      ],
    }]);
}

function paidMedicalLabPayment() {
  // Clear unconsumed one-shot query results so an early return in one test
  // cannot leak a queued result into the next test.
  tx.transaction.findMany.mockReset();
  tx.payment.findUnique.mockResolvedValue({
    id: 'p-medical-1',
    amount: 10_000n,
    currency: 'KZT',
    status: 'paid',
    refType: 'medical_lab_order',
    refId: 'medical-order-1',
    meta: { clinicId: 'clinic-1', laboratoryId: 'medical-lab-1' },
  });
  tx.transaction.findMany
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{
      id: 'medical-partner-economics-1',
      amount: 10_000n,
      ledgerEntries: [
        { walletId: 'gateway', direction: 'debit', amount: 10_000n },
        { walletId: 'medical-partner', direction: 'credit', amount: 9_400n },
        { walletId: 'platform', direction: 'credit', amount: 600n },
      ],
    }]);
}

describe('refundPayment', () => {

  it('validates clinic-cash appointment and invoice references before creating a payment', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/payments/payments.routes.ts'),
      'utf8',
    );
    const clinicCashStart = routeSource.indexOf("if (isClinicCashier)");
    const platformStart = routeSource.indexOf("// Platform Kaspi", clinicCashStart);
    const clinicCashBlock = routeSource.slice(clinicCashStart, platformStart);
    expect(clinicCashBlock).toContain("prisma.appointment.findFirst");
    expect(clinicCashBlock).toContain("id: String(refId)");
    expect(clinicCashBlock).toContain("clinicId,");
    expect(clinicCashBlock).toContain('resolveClinicBranchAccess({');
    expect(clinicCashBlock).toContain("const clinicId = String(req.user?.clinicId || '').trim()");
    expect(clinicCashBlock).toContain('paymentBranchId = appointment.branchId ?? null');
    expect(clinicCashBlock).toContain('canAccessClinicBranch(req.user, clinicId, paymentBranchId)');
    expect(clinicCashBlock).toContain("select: { id: true, clinicId: true, branchId: true }");
    expect(clinicCashBlock).toContain("prisma.invoice.findFirst");
    expect(clinicCashBlock).toContain("deletedAt: null");
    expect(clinicCashBlock).toContain("patient: { select: { branchId: true } }");
    expect(clinicCashBlock).toContain('paymentBranchId = invoice.patient?.branchId ?? null');
    expect(clinicCashBlock).not.toContain('activeBranchIds');
    expect(clinicCashBlock).not.toContain('req.body?.clinicId ||');
    expect(clinicCashBlock).toContain("minor > outstandingMinor");
    expect(clinicCashBlock.indexOf("prisma.invoice.findFirst")).toBeLessThan(clinicCashBlock.indexOf("reserveForPayment"));
  });

  it('keeps clinic refund authority behind billing.manage', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/src/modules/payments/payments.routes.ts'),
      'utf8',
    );
    expect(routeSource).toContain('async function canManageClinicBillingMutation');
    expect(routeSource).toContain("permissionsSatisfy(new Set(permissions), 'billing.manage')");
    expect(routeSource).not.toContain('// Clinic cashier payments: any active member of that clinic may confirm.');
    const clinicScopeResolver = routeSource.indexOf('function clinicPaymentScope(payment:');
    const clinicBoundary = routeSource.indexOf('const clinicId = clinicPaymentScope(payment);');
    const genericOwnerCheck = routeSource.indexOf("if (meta.userId && meta.userId === req.user!.id)");
    expect(clinicScopeResolver).toBeGreaterThan(-1);
    expect(routeSource).toContain("payment.provider === 'clinic_kaspi'");
    expect(routeSource).toContain("payment.refType === 'appointment'");
    expect(routeSource).toContain("payment.refType === 'crm_invoice'");
    expect(clinicBoundary).toBeGreaterThan(clinicScopeResolver);
    expect(genericOwnerCheck).toBeGreaterThan(clinicBoundary);
    expect(routeSource).toContain('const clinicScopedPayment = payment.provider === \'clinic_kaspi\'');
    expect(routeSource).toContain('if (clinicScopedPayment)');
    expect(routeSource).toContain('if (!clinicId) return false;');
    expect(routeSource).toContain('if (!(await canManageClinicBillingMutation(req.user!, clinicId))) return false;');
    expect(routeSource).toContain('return assertClinicPaymentBranchAccess(req, payment, clinicId);');
    const clinicCashStart = routeSource.indexOf("if (isClinicCashier)");
    const clinicCashEnd = routeSource.indexOf("// Platform Kaspi", clinicCashStart);
    const clinicCashBlock = routeSource.slice(clinicCashStart, clinicCashEnd);
    expect(clinicCashBlock).toContain("assertClinicPaymentStaffAccess(req.user!.id, clinicId)");
  });

  it('reverses the dental-laboratory partner/platform ledger on a full case refund', async () => {
    paidDentalLabPayment();
    const result = await refundPayment('p-dental-1', 10_000n, 'dental-full', 'case refund');
    expect(result.alreadyProcessed).toBe(false);
    const args = tx.transaction.create.mock.calls[0][0].data;
    expect(args.meta.originalTransactionIds).toEqual(['partner-economics-1']);
    expect(args.ledgerEntries.create).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 10_000n },
      { walletId: 'partner', direction: 'debit', amount: 9_200n },
      { walletId: 'platform', direction: 'debit', amount: 800n },
    ]);
    expect(tx.wallet.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.wallet.update).toHaveBeenCalledTimes(1);
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'refunded' } }));
    expect(tx.dentalLabInvoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { refundedMinor: 10_000n, status: 'refunded' } });
  });

  it('supports a partial refund for a dental-laboratory case without changing the paid status', async () => {
    paidDentalLabPayment();
    const result = await refundPayment('p-dental-1', 5_000n, 'dental-partial', 'partial case refund');
    expect(result.payment.status).toBe('paid');
    expect(tx.dentalLabInvoice.update).toHaveBeenCalledWith({ where: { id: 'invoice-1' }, data: { refundedMinor: 5_000n, status: 'partially_refunded' } });
    const entries = tx.transaction.create.mock.calls[0][0].data.ledgerEntries.create;
    expect(entries).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 5_000n },
      { walletId: 'partner', direction: 'debit', amount: 4_600n },
      { walletId: 'platform', direction: 'debit', amount: 400n },
    ]);
  });

  it('refuses to reverse a partner debit after the available funds have been paid out', async () => {
    paidDentalLabPayment();
    tx.wallet.findUnique.mockImplementation(async ({ where }: any) => ({
      balance: where.id === 'partner' ? 0n : 100_000n,
    }));

    await expect(refundPayment('p-dental-1', 10_000n, 'dental-after-payout', 'case refund'))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
  });

  it('does not consume funds already held by a requested or approved payout', async () => {
    paidDentalLabPayment();
    tx.wallet.findUnique.mockImplementation(async ({ where }: any) => ({
      balance: where.id === 'partner' ? 9_200n : 100_000n,
    }));
    tx.payout.findMany.mockImplementation(async ({ where }: any) =>
      where.walletId === 'partner' ? [{ amount: 9_000n }] : [],
    );

    await expect(refundPayment('p-dental-1', 10_000n, 'dental-payout-held', 'case refund'))
      .rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
  });

  it('reverses the medical-analysis partner/platform ledger on a full refund', async () => {
    paidMedicalLabPayment();
    const result = await refundPayment('p-medical-1', 10_000n, 'medical-full', 'analysis refund');

    expect(result.alreadyProcessed).toBe(false);
    const args = tx.transaction.create.mock.calls[0][0].data;
    expect(args.meta.originalTransactionIds).toEqual(['medical-partner-economics-1']);
    expect(args.ledgerEntries.create).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 10_000n },
      { walletId: 'medical-partner', direction: 'debit', amount: 9_400n },
      { walletId: 'platform', direction: 'debit', amount: 600n },
    ]);
    expect(tx.wallet.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.wallet.update).toHaveBeenCalledTimes(1);
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'refunded' } }));
    expect(tx.dentalLabInvoice.update).not.toHaveBeenCalled();
  });

  it('reverses the direct diagnostic booking partner/platform ledger on a full refund', async () => {
    paidDiagnosticBookingPayment();
    const result = await refundPayment('p-diagnostic-1', 10_000n, 'diagnostic-full', 'diagnostic refund');

    expect(result.alreadyProcessed).toBe(false);
    const args = tx.transaction.create.mock.calls[0][0].data;
    expect(args.meta.originalTransactionIds).toEqual(['diagnostic-partner-economics-1']);
    expect(args.ledgerEntries.create).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 10_000n },
      { walletId: 'diagnostic-partner', direction: 'debit', amount: 9_300n },
      { walletId: 'platform', direction: 'debit', amount: 700n },
    ]);
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'refunded' } }));
  });

  it('supports a partial direct diagnostic booking refund with proportional partner and platform reversal', async () => {
    paidDiagnosticBookingPayment();
    const result = await refundPayment('p-diagnostic-1', 4_000n, 'diagnostic-partial', 'partial diagnostic refund');

    expect(result.payment.status).toBe('paid');
    const refund = tx.transaction.create.mock.calls[0][0].data;
    expect(refund.amount).toBe(4_000n);
    expect(refund.meta).toMatchObject({ partial: true, refundedBefore: '0', refundedAfter: '4000' });
    expect(refund.ledgerEntries.create).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 4_000n },
      { walletId: 'diagnostic-partner', direction: 'debit', amount: 3_720n },
      { walletId: 'platform', direction: 'debit', amount: 280n },
    ]);
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'paid' } }));
  });

  it('binds a diagnostic refund idempotency key to its original amount and reason', async () => {
    paidDiagnosticBookingPayment();
    tx.transaction.findMany.mockReset().mockResolvedValueOnce([
      { id: 'diagnostic-refund-1', amount: 4_000n, meta: {
        refundKey: 'diagnostic-replay-key', refundedBefore: '0', reason: 'original diagnostic reason',
      } },
    ]);

    await expect(refundPayment('p-diagnostic-1', 5_000n, 'diagnostic-replay-key', 'original diagnostic reason'))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('rejects a diagnostic refund replay when the same key is reused with another reason', async () => {
    paidDiagnosticBookingPayment();
    tx.transaction.findMany.mockReset().mockResolvedValueOnce([
      { id: 'diagnostic-refund-1', amount: 4_000n, meta: {
        refundKey: 'diagnostic-replay-reason', refundedBefore: '0', reason: 'original diagnostic reason',
      } },
    ]);

    await expect(refundPayment('p-diagnostic-1', 4_000n, 'diagnostic-replay-reason', 'changed reason'))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('supports a partial medical-analysis refund with proportional platform commission reversal', async () => {
    paidMedicalLabPayment();
    const result = await refundPayment('p-medical-1', 5_000n, 'medical-partial', 'partial analysis refund');

    expect(result.payment.status).toBe('paid');
    const entries = tx.transaction.create.mock.calls[0][0].data.ledgerEntries.create;
    expect(entries).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 5_000n },
      { walletId: 'medical-partner', direction: 'debit', amount: 4_700n },
      { walletId: 'platform', direction: 'debit', amount: 300n },
    ]);
    expect(tx.dentalLabInvoice.update).not.toHaveBeenCalled();
  });


  it('reverses the academy ledger and revokes the exact course entitlement on a full refund', async () => {
    paidAcademyEnrollmentPayment();

    const result = await refundPayment('p-academy-1', null, 'academy-full', 'approved course refund');

    expect(result.alreadyProcessed).toBe(false);
    expect(tx.schoolEnrollment.findFirst).toHaveBeenCalledWith({
      where: { paymentId: 'p-academy-1', userId: 'student-1', courseId: 'course-1' },
      select: { id: true, userId: true, courseId: true, paidAmountMinor: true, accessStatus: true, completed: true },
    });
    const entries = tx.transaction.create.mock.calls[0][0].data.ledgerEntries.create;
    expect(entries).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 10_000n },
      { walletId: 'academy', direction: 'debit', amount: 9_000n },
      { walletId: 'platform', direction: 'debit', amount: 1_000n },
    ]);
    expect(tx.schoolEnrollment.updateMany).toHaveBeenCalledWith({
      where: { id: 'enrollment-1', paymentId: 'p-academy-1', accessStatus: { in: ['active', 'suspended', 'expired'] } },
      data: { accessStatus: 'refunded' },
    });
    expect(result.payment.status).toBe('refunded');
  });

  it('reverses Academy DentCash in the same transaction and leaves a clawback obligation for spent value', async () => {
    paidAcademyEnrollmentPayment();
    tx.dentCashLedger.findMany.mockResolvedValueOnce([{
      id: 'academy-cashback-1',
      userId: 'student-1',
      type: 'earn',
      status: 'available',
      amountMinor: 500n,
      currency: 'KZT',
      sellerType: 'ACADEMY',
      sellerId: 'academy-1',
    }]);
    tx.wallet.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.ownerType_ownerId_currency?.ownerType === 'USER') return { id: 'student-wallet', balance: 300n };
      if (where.ownerType_ownerId_currency?.ownerType === 'ACADEMY') return { id: 'academy-wallet', balance: 0n };
      if (where.id === 'student-wallet') return { id: 'student-wallet', balance: 300n };
      return { id: where.id || 'payment-wallet', balance: 100_000n };
    });

    const result = await refundPayment('p-academy-1', null, 'academy-cashback-refund', 'course refund');

    expect(result.payment.status).toBe('refunded');
    expect(tx.dentCashLedger.updateMany).toHaveBeenCalledWith({
      where: { id: 'academy-cashback-1', status: 'available' },
      data: { status: 'reversed' },
    });
    const clawbackTransaction = tx.transaction.create.mock.calls
      .map((call: any[]) => call[0].data)
      .find((data: any) => data.type === 'dentcash_clawback');
    expect(clawbackTransaction).toMatchObject({
      amount: 300n,
      refType: 'enrollment',
      refId: 'enrollment-1',
      ledgerEntries: { create: [
        { walletId: 'student-wallet', direction: 'debit', amount: 300n },
        { walletId: 'academy-wallet', direction: 'credit', amount: 300n },
      ] },
    });
    expect(tx.wallet.updateMany).toHaveBeenCalledWith({
      where: { id: 'student-wallet', balance: { gte: 300n } },
      data: { balance: { decrement: 300n } },
    });
    expect(tx.wallet.update).toHaveBeenCalledWith({
      where: { id: 'academy-wallet' },
      data: { balance: { increment: 300n } },
    });
    expect(tx.dentCashLedger.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'clawback', status: 'pending', amountMinor: 200n, refId: 'enrollment-1' }),
    }));
    expect(tx.dentCashLedger.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'clawback', status: 'reversed', amountMinor: 500n, refId: 'enrollment-1' }),
    }));
  });

  it('marks a pending Academy DentCash earn reversed without moving wallets or creating debt', async () => {
    paidAcademyEnrollmentPayment();
    tx.dentCashLedger.findMany.mockResolvedValueOnce([{
      id: 'academy-cashback-pending', userId: 'student-1', type: 'earn', status: 'pending',
      amountMinor: 500n, currency: 'KZT', sellerType: 'ACADEMY', sellerId: 'academy-1',
    }]);

    await refundPayment('p-academy-1', null, 'academy-pending-refund', 'course refund');

    expect(tx.dentCashLedger.updateMany).toHaveBeenCalledWith({
      where: { id: 'academy-cashback-pending', status: 'pending' }, data: { status: 'reversed' },
    });
    expect(tx.transaction.create.mock.calls.map((call: any[]) => call[0].data.type)).toEqual(['refund']);
    expect(tx.dentCashLedger.create).toHaveBeenCalledTimes(1);
    expect(tx.dentCashLedger.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'clawback', status: 'reversed', amountMinor: 500n }),
    }));
  });

  it('rejects partial course refunds until academy access and certificate policy supports proration', async () => {
    paidAcademyEnrollmentPayment();

    await expect(refundPayment('p-academy-1', 5_000n, 'academy-partial', 'partial course refund'))
      .rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.schoolEnrollment.updateMany).not.toHaveBeenCalled();
  });

  it('does not refund a completed course entitlement or change a certificate-bearing learner record', async () => {
    paidAcademyEnrollmentPayment();
    tx.schoolEnrollment.findFirst.mockResolvedValueOnce({
      id: 'enrollment-1',
      userId: 'student-1',
      courseId: 'course-1',
      paidAmountMinor: 10_000n,
      accessStatus: 'active',
      completed: true,
    });

    await expect(refundPayment('p-academy-1', null, 'academy-completed', 'completed course'))
      .rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.schoolEnrollment.updateMany).not.toHaveBeenCalled();
  });

  it("fails closed when the payment is not linked to the student's canonical enrollment snapshot", async () => {
    paidAcademyEnrollmentPayment();
    tx.schoolEnrollment.findFirst.mockResolvedValueOnce(null);

    await expect(refundPayment('p-academy-1', null, 'academy-orphan', 'orphaned course payment'))
      .rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.schoolEnrollment.updateMany).not.toHaveBeenCalled();
  });

  it('rejects Marketplace order refunds before querying or mutating seller/platform ledgers', async () => {
    tx.payment.findUnique.mockResolvedValueOnce({
      id: 'shop-payment-1',
      amount: 10_000n,
      currency: 'KZT',
      status: 'paid',
      domain: 'shop',
      refType: 'order',
      refId: 'shop-order-1',
      meta: { userId: 'buyer-1' },
    });

    tx.transaction.findMany.mockReset().mockResolvedValueOnce([]);

    await expect(refundPayment('shop-payment-1', 5_000n, 'shop-partial', 'return request'))
      .rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });

    expect(tx.transaction.findMany).toHaveBeenCalledTimes(1);
    expect(tx.transaction.findMany).toHaveBeenCalledWith({
      where: { type: 'refund', refType: 'payment', refId: 'shop-payment-1' },
      select: { id: true, amount: true, meta: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('replays an already committed Marketplace refund key without opening a new refund', async () => {
    tx.payment.findUnique.mockResolvedValueOnce({
      id: 'shop-payment-1',
      amount: 10_000n,
      currency: 'KZT',
      status: 'paid',
      refType: 'order',
      refId: 'shop-order-1',
      meta: { userId: 'buyer-1' },
    });
    tx.payment.findUniqueOrThrow.mockResolvedValueOnce({
      id: 'shop-payment-1',
      amount: 10_000n,
      currency: 'KZT',
      status: 'paid',
      refType: 'order',
      refId: 'shop-order-1',
    });
    tx.transaction.findMany.mockReset().mockResolvedValueOnce([
      { id: 'shop-refund-1', amount: 5_000n, meta: { refundKey: 'shop-existing-key', refundedBefore: '5000', reason: 'retry' } },
    ]);

    const result = await refundPayment('shop-payment-1', null, 'shop-existing-key', 'retry');

    expect(result.alreadyProcessed).toBe(true);
    expect(result.refund.id).toBe('shop-refund-1');
    expect(tx.transaction.findMany).toHaveBeenCalledTimes(1);
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('rejects a Marketplace refund key reused with a different amount', async () => {
    tx.payment.findUnique.mockResolvedValueOnce({
      id: 'shop-payment-1', amount: 10_000n, currency: 'KZT', status: 'paid',
      refType: 'order', refId: 'shop-order-1', meta: { userId: 'buyer-1' },
    });
    tx.transaction.findMany.mockReset().mockResolvedValueOnce([
      { id: 'shop-refund-1', amount: 5_000n, meta: { refundKey: 'shop-key-amount', refundedBefore: '0', reason: 'original' } },
    ]);

    await expect(refundPayment('shop-payment-1', 6_000n, 'shop-key-amount', 'original'))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('rejects a Marketplace refund key reused with a different reason', async () => {
    tx.payment.findUnique.mockResolvedValueOnce({
      id: 'shop-payment-1', amount: 10_000n, currency: 'KZT', status: 'paid',
      refType: 'order', refId: 'shop-order-1', meta: { userId: 'buyer-1' },
    });
    tx.transaction.findMany.mockReset().mockResolvedValueOnce([
      { id: 'shop-refund-1', amount: 5_000n, meta: { refundKey: 'shop-key-reason', refundedBefore: '0', reason: 'original' } },
    ]);

    await expect(refundPayment('shop-payment-1', 5_000n, 'shop-key-reason', 'changed'))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
    expect(tx.payment.update).not.toHaveBeenCalled();
  });

  it('reverses the original ledger with opposite directions', async () => {
    paidPayment();
    const result = await refundPayment('p1', 10_000n, 'refund-1', 'test');

    expect(result.alreadyProcessed).toBe(false);
    expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    const entries = tx.transaction.create.mock.calls[0][0].data.ledgerEntries.create;
    expect(entries).toEqual([
      { walletId: 'gateway', direction: 'credit', amount: 10_000n },
      { walletId: 'seller', direction: 'debit', amount: 9_000n },
      { walletId: 'platform', direction: 'debit', amount: 1_000n },
    ]);
    expect(tx.payment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'refunded' } }));
    expect(tx.wallet.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.wallet.update).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw.mock.calls.some((call: unknown[]) => String(call[1]).includes('wallet-funds:'))).toBe(true);
    expect(tx.transaction.create.mock.calls[0][0].data.meta.originalTransactionIds).toEqual(['sale-1']);
  });

  it('supports a partial refund without marking the payment fully refunded', async () => {
    paidPayment();
    const result = await refundPayment('p1', 5_000n, 'refund-partial', 'partial');

    expect(result.payment.status).toBe('paid');
    const entries = tx.transaction.create.mock.calls[0][0].data.ledgerEntries.create;
    expect(entries.map((e: any) => e.amount)).toEqual([5_000n, 4_500n, 500n]);
  });

  it('replays the same idempotency key without creating a second reversal', async () => {
    paidPayment();
    tx.transaction.findMany.mockReset().mockResolvedValue([
      { id: 'r1', amount: 5_000n, meta: { refundKey: 'same-key' } },
    ]);

    const result = await refundPayment('p1', 5_000n, 'same-key');
    expect(result.alreadyProcessed).toBe(true);
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(tx.wallet.update).not.toHaveBeenCalled();
    expect(tx.wallet.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an amount beyond the remaining refundable balance', async () => {
    paidPayment();
    tx.transaction.findMany.mockReset().mockResolvedValue([
      { id: 'r1', amount: 7_000n, meta: { refundKey: 'first' } },
    ]);

    await expect(refundPayment('p1', 4_000n, 'second')).rejects.toMatchObject({
      code: 'INVALID_AMOUNT',
    });
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });

  it('requires the idempotency key', async () => {
    await expect(refundPayment('p1', null, '')).rejects.toMatchObject({
      code: 'IDEMPOTENCY_REQUIRED',
    });
  });

  it('locks the payment before reading it', async () => {
    paidPayment();
    await refundPayment('p1', 10_000n, 'locked');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(4);
    expect(String(tx.$executeRaw.mock.calls[0][1])).toContain('payment-refund:');
    for (const call of tx.$executeRaw.mock.calls.slice(1)) {
      expect(String(call[1])).toContain('wallet-funds:');
    }
  });

  it('fails closed when no financial transaction exists', async () => {
    paidPayment();
    tx.transaction.findMany.mockReset().mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await expect(refundPayment('p1', 10_000n, 'unsupported')).rejects.toMatchObject({
      code: 'NOT_REFUNDABLE',
    });
  });
});
