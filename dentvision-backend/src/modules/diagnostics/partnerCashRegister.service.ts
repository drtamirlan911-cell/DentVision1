import type { Prisma } from '@prisma/client';

import prisma from '../../lib/prisma.js';
import { parseTengeToMinor } from '../../lib/money.js';

export type PartnerCashOwnerType = 'CENTER' | 'LAB';
export type PartnerCashPaymentMethod = 'cash' | 'card' | 'other';

const PARTNER_CASH_REF_TYPE = 'partner_referral_cash';
const REGISTER_ROW_LIMIT = 1000;

export function parsePartnerCashPaymentMethod(value: unknown): PartnerCashPaymentMethod | null {
  if (value === 'cash' || value === 'card' || value === 'other') return value;
  return null;
}

export interface RecordPartnerCashPaymentInput {
  ownerType: PartnerCashOwnerType;
  ownerId: string;
  referralId: string;
  amountMinor: bigint;
  method: PartnerCashPaymentMethod;
  actorUserId: string;
  branchId?: string | null;
}

/**
 * Record the partner's actual collection in the same transaction as the
 * referral's paid-state transition. It is separate from platform commission:
 * the partner receives this money directly.
 */
export async function recordPartnerCashPayment(
  tx: Prisma.TransactionClient,
  input: RecordPartnerCashPaymentInput,
) {
  if (input.amountMinor <= 0n) throw new Error('Partner cash payment must be positive');

  const existing = await tx.payment.findFirst({
    where: {
      domain: 'diagnostics',
      sellerType: 'PARTNER',
      sellerId: input.ownerId,
      refType: PARTNER_CASH_REF_TYPE,
      refId: input.referralId,
      status: 'paid',
    },
    select: { id: true },
  });
  if (existing) throw new Error('Partner cash payment already recorded');

  return tx.payment.create({
    data: {
      provider: input.method,
      amount: input.amountMinor,
      currency: 'KZT',
      status: 'paid',
      refType: PARTNER_CASH_REF_TYPE,
      refId: input.referralId,
      domain: 'diagnostics',
      sellerType: 'PARTNER',
      sellerId: input.ownerId,
      meta: {
        source: 'partner_cashier',
        ownerType: input.ownerType,
        branchId: input.branchId ?? null,
        actorUserId: input.actorUserId,
      } satisfies Prisma.InputJsonValue,
    },
  });
}

export interface PartnerCashPaymentRow {
  id: string;
  refId: string | null;
  provider: string;
  amount: bigint;
  createdAt: Date;
}

export interface PartnerCashOperationRow {
  id: string;
  cost: unknown;
  paidAt: Date | null;
}

export interface PartnerCashReconciliation {
  expectedPaidMinor: string;
  recordedPaidMinor: string;
  differenceMinor: string;
  paymentCount: number;
  paidOperationCount: number;
  missingPaymentCount: number;
  orphanPaymentCount: number;
  duplicateReferenceCount: number;
  amountMismatchCount: number;
  invalidOperationAmountCount: number;
  byMethod: Record<PartnerCashPaymentMethod, { count: number; amountMinor: string }>;
}

export function reconcilePartnerCashRows(
  payments: PartnerCashPaymentRow[],
  operations: PartnerCashOperationRow[],
): PartnerCashReconciliation {
  const paymentsByReferral = new Map<string, PartnerCashPaymentRow[]>();
  const operationsById = new Map(operations.map((operation) => [operation.id, operation]));
  const byMethod: PartnerCashReconciliation['byMethod'] = {
    cash: { count: 0, amountMinor: '0' },
    card: { count: 0, amountMinor: '0' },
    other: { count: 0, amountMinor: '0' },
  };

  let recordedPaidMinor = 0n;
  let expectedPaidMinor = 0n;
  let invalidOperationAmountCount = 0;
  const operationAmounts = new Map<string, bigint | null>();

  for (const operation of operations) {
    try {
      const amount = parseTengeToMinor(String(operation.cost ?? '0'));
      operationAmounts.set(operation.id, amount);
      expectedPaidMinor += amount;
    } catch {
      operationAmounts.set(operation.id, null);
      invalidOperationAmountCount += 1;
    }
  }

  for (const payment of payments) {
    recordedPaidMinor += payment.amount;
    const method = parsePartnerCashPaymentMethod(payment.provider) ?? 'other';
    byMethod[method].count += 1;
    byMethod[method].amountMinor = (BigInt(byMethod[method].amountMinor) + payment.amount).toString();
    if (!payment.refId) continue;
    const rows = paymentsByReferral.get(payment.refId) ?? [];
    rows.push(payment);
    paymentsByReferral.set(payment.refId, rows);
  }

  let missingPaymentCount = 0;
  let amountMismatchCount = 0;
  for (const operation of operations) {
    const expectedAmount = operationAmounts.get(operation.id);
    const matching = paymentsByReferral.get(operation.id) ?? [];
    if (expectedAmount === null || expectedAmount === undefined) continue;
    // Zero-value paid referrals are not cash receipts and need no Payment row.
    if (expectedAmount === 0n && matching.length === 0) continue;
    if (matching.length === 0) {
      missingPaymentCount += 1;
      continue;
    }
    if (matching.length === 1) {
      if (matching[0].amount !== expectedAmount) amountMismatchCount += 1;
    } else {
      amountMismatchCount += 1;
    }
  }

  const orphanPaymentCount = payments.filter((payment) => !payment.refId || !operationsById.has(payment.refId)).length;
  const duplicateReferenceCount = [...paymentsByReferral.values()].filter((rows) => rows.length > 1).length;

  return {
    expectedPaidMinor: expectedPaidMinor.toString(),
    recordedPaidMinor: recordedPaidMinor.toString(),
    differenceMinor: (expectedPaidMinor - recordedPaidMinor).toString(),
    paymentCount: payments.length,
    paidOperationCount: operations.length,
    missingPaymentCount,
    orphanPaymentCount,
    duplicateReferenceCount,
    amountMismatchCount,
    invalidOperationAmountCount,
    byMethod,
  };
}

export interface GetPartnerCashRegisterInput {
  ownerType: PartnerCashOwnerType;
  ownerId: string;
  from: Date;
  to: Date;
  /** undefined means organization scope; [] means no visible referrals. */
  allowedReferralIds?: string[];
  /** For centers, undefined means organization scope; [] means no visible direct bookings. */
  allowedBookingIds?: string[];
  /** Active branch restriction for direct booking payments. */
  bookingBranchId?: string;
}

/**
 * One register combines partner-referral cash receipts and a center's own
 * WALK_IN/PUBLIC_ONLINE bookings. Direct bookings use the booking price snapshot;
 * clinic-referral payments and platform commission are not mixed into them.
 */
export async function getPartnerCashRegister(input: GetPartnerCashRegisterInput) {
  const paymentWhere: Prisma.PaymentWhereInput = {
    domain: 'diagnostics',
    sellerType: 'PARTNER',
    sellerId: input.ownerId,
    refType: PARTNER_CASH_REF_TYPE,
    status: 'paid',
    createdAt: { gte: input.from, lt: input.to },
    ...(input.allowedReferralIds ? { refId: { in: input.allowedReferralIds } } : {}),
  };
  const operationWhere: Prisma.ReferralWhereInput = {
    ...(input.ownerType === 'CENTER' ? { centerId: input.ownerId } : { labId: input.ownerId }),
    paid: true,
    paidAt: { gte: input.from, lt: input.to },
    ...(input.allowedReferralIds ? { id: { in: input.allowedReferralIds } } : {}),
  };

  const bookingPaymentsWhere: Prisma.PaymentWhereInput = {
    domain: 'diagnostics',
    sellerType: 'DIAGNOSTIC_CENTER',
    sellerId: input.ownerId,
    refType: 'diagnostic_booking',
    status: 'paid',
    createdAt: { gte: input.from, lt: input.to },
    ...(input.ownerType === 'CENTER' && input.allowedBookingIds !== undefined
      ? { refId: { in: input.allowedBookingIds } }
      : input.ownerType === 'CENTER' && input.bookingBranchId
        ? { meta: { path: ['branchId'], equals: input.bookingBranchId } }
        : input.ownerType !== 'CENTER' ? { refId: { in: [] } } : {}),
  };

  const [paymentRows, operationRows, totalPaymentRows, totalPaidOperations, bookingPaymentRows, totalBookingPaymentRows] = await Promise.all([
    prisma.payment.findMany({
      where: paymentWhere,
      select: { id: true, refId: true, provider: true, amount: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: REGISTER_ROW_LIMIT + 1,
    }),
    prisma.referral.findMany({
      where: operationWhere,
      select: { id: true, cost: true, paidAt: true },
      orderBy: { paidAt: 'desc' },
      take: REGISTER_ROW_LIMIT + 1,
    }),
    prisma.payment.count({ where: paymentWhere }),
    prisma.referral.count({ where: operationWhere }),
    input.ownerType === 'CENTER' && input.allowedBookingIds?.length !== 0
      ? prisma.payment.findMany({
          where: bookingPaymentsWhere,
          select: { id: true, refId: true, provider: true, amount: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: REGISTER_ROW_LIMIT + 1,
        })
      : Promise.resolve([]),
    input.ownerType === 'CENTER' && input.allowedBookingIds?.length !== 0
      ? prisma.payment.count({ where: bookingPaymentsWhere })
      : Promise.resolve(0),
  ]);

  const payments = paymentRows.slice(0, REGISTER_ROW_LIMIT) as PartnerCashPaymentRow[];
  const operations = operationRows.slice(0, REGISTER_ROW_LIMIT) as PartnerCashOperationRow[];
  const base = reconcilePartnerCashRows(payments, operations);

  const bookingPayments = bookingPaymentRows.slice(0, REGISTER_ROW_LIMIT) as PartnerCashPaymentRow[];
  const bookingIds = [...new Set(bookingPayments.map((payment) => payment.refId).filter((id): id is string => Boolean(id)))];
  const bookings = bookingIds.length
    ? await prisma.diagnosticBooking.findMany({
        where: {
          id: { in: bookingIds },
          centerId: input.ownerId,
          source: { in: ['WALK_IN', 'PUBLIC_ONLINE'] },
          ...(input.allowedBookingIds ? { id: { in: input.allowedBookingIds } } : {}),
          ...(input.bookingBranchId ? { branchId: input.bookingBranchId } : {}),
        },
        select: { id: true, priceMinorSnapshot: true, branchId: true },
      })
    : [];
  const bookingsById = new Map(bookings.map((booking) => [booking.id, booking]));
  const paymentsByBooking = new Map<string, PartnerCashPaymentRow[]>();
  for (const payment of bookingPayments) {
    if (!payment.refId) continue;
    const matches = paymentsByBooking.get(payment.refId) ?? [];
    matches.push(payment);
    paymentsByBooking.set(payment.refId, matches);
  }

  let bookingExpectedMinor = 0n;
  let bookingRecordedMinor = 0n;
  let bookingOrphanCount = 0;
  let bookingDuplicateCount = 0;
  let bookingMismatchCount = 0;
  let bookingInvalidPriceCount = 0;
  const byMethod = {
    cash: { ...base.byMethod.cash },
    card: { ...base.byMethod.card },
    other: { ...base.byMethod.other },
  };
  for (const payment of bookingPayments) {
    bookingRecordedMinor += payment.amount;
    const method = parsePartnerCashPaymentMethod(payment.provider) ?? 'other';
    byMethod[method].count += 1;
    byMethod[method].amountMinor = (BigInt(byMethod[method].amountMinor) + payment.amount).toString();
  }
  for (const [bookingId, rows] of paymentsByBooking) {
    const booking = bookingsById.get(bookingId);
    if (!booking) {
      bookingOrphanCount += rows.length;
      continue;
    }
    if (booking.priceMinorSnapshot === null || booking.priceMinorSnapshot < 0n) {
      bookingInvalidPriceCount += 1;
      bookingMismatchCount += 1;
      continue;
    }
    bookingExpectedMinor += booking.priceMinorSnapshot;
    if (rows.length > 1) {
      bookingDuplicateCount += 1;
      bookingMismatchCount += 1;
    } else if (rows[0].amount !== booking.priceMinorSnapshot) {
      bookingMismatchCount += 1;
    }
  }
  const bookingMissingReferenceCount = bookingPayments.filter((payment) => !payment.refId).length;
  const totalExpected = BigInt(base.expectedPaidMinor) + bookingExpectedMinor;
  const totalRecorded = BigInt(base.recordedPaidMinor) + bookingRecordedMinor;
  const totalBookingCount = bookings.length;

  const records = [
    ...payments.map((payment) => ({
      id: payment.id,
      referralId: payment.refId,
      source: 'referral' as const,
      method: parsePartnerCashPaymentMethod(payment.provider) ?? 'other',
      amountMinor: payment.amount.toString(),
      createdAt: payment.createdAt,
    })),
    ...bookingPayments.map((payment) => ({
      id: payment.id,
      referralId: payment.refId,
      source: 'booking' as const,
      method: parsePartnerCashPaymentMethod(payment.provider) ?? 'other',
      amountMinor: payment.amount.toString(),
      createdAt: payment.createdAt,
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 100);

  return {
    period: { from: input.from, to: input.to },
    records,
    reconciliation: {
      ...base,
      expectedPaidMinor: totalExpected.toString(),
      recordedPaidMinor: totalRecorded.toString(),
      differenceMinor: (totalExpected - totalRecorded).toString(),
      paymentCount: base.paymentCount + bookingPayments.length,
      paidOperationCount: base.paidOperationCount + totalBookingCount,
      orphanPaymentCount: base.orphanPaymentCount + bookingOrphanCount + bookingMissingReferenceCount,
      duplicateReferenceCount: base.duplicateReferenceCount + bookingDuplicateCount,
      amountMismatchCount: base.amountMismatchCount + bookingMismatchCount,
      invalidOperationAmountCount: base.invalidOperationAmountCount + bookingInvalidPriceCount,
      byMethod,
      directBookingCount: totalBookingCount,
      directBookingPaymentCount: totalBookingPaymentRows,
      directBookingMismatchCount: bookingMismatchCount,
      complete: totalPaymentRows <= REGISTER_ROW_LIMIT
        && totalPaidOperations <= REGISTER_ROW_LIMIT
        && totalBookingPaymentRows <= REGISTER_ROW_LIMIT,
      totalPaymentRows: totalPaymentRows + totalBookingPaymentRows,
      totalPaidOperations: totalPaidOperations + totalBookingCount,
    },
  };
}
