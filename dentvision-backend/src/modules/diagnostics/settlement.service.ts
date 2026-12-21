/**
 * Diagnostics platform-commission settlement.
 *
 * Patients pay the diagnostic center / lab directly; the platform accrues its
 * commission per referral. Commission is resolved from the canonical Partner
 * Economics Engine at settlement time, so legacy/stale Referral.platformFee
 * values cannot override the current versioned business rules.
 *
 * Linking (`Referral.settlementId`) is the idempotency guard: a fee is included
 * in at most one settlement, and re-running generation never double-counts.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { parseTengeToMinor } from '../../lib/money.js';
import { providers } from '../payments/kaspi.provider.js';
import {
  calculatePartnerEconomics,
  getPartnerEconomicsRule,
  recordPartnerEconomics,
  PARTNER_VERTICALS,
} from '../finance/partner-economics.service.js';
import { PARTNER_PAYMENT_SOURCES } from '../finance/partnerPaymentSource.js';

export type SettlementOwnerType = 'CENTER' | 'LAB';

/** Convert persisted Decimal/string money to minor units without floating-point arithmetic. */
export function referralGrossMinor(cost: unknown): bigint {
  if (cost == null) return 0n;
  return parseTengeToMinor(String(cost));
}

export function sumPlatformFeeMinor(referrals: Array<{ platformFee?: unknown }>): bigint {
  return referrals.reduce((sum, r) => {
    const raw = r.platformFee;
    if (raw == null) return sum;
    let feeTenge: Prisma.Decimal;
    try { feeTenge = new Prisma.Decimal(String(raw).trim()); } catch { return sum; }
    if (!feeTenge.isFinite()) return sum;
    return sum + BigInt(feeTenge.mul(100).toFixed(0));
  }, 0n);
}

export function referralOwner(r: { centerId?: string | null; labId?: string | null }):
  | { ownerType: SettlementOwnerType; ownerId: string }
  | null {
  if (r.centerId) return { ownerType: 'CENTER', ownerId: r.centerId };
  if (r.labId) return { ownerType: 'LAB', ownerId: r.labId };
  return null;
}

export function referralPartnerVertical(r: { centerId?: string | null; labId?: string | null }) {
  if (r.centerId) return PARTNER_VERTICALS.DIAGNOSTIC_3D;
  if (r.labId) return PARTNER_VERTICALS.MEDICAL_ANALYSIS;
  return null;
}

async function resolveReferralAgreementCommissionBps(
  r: {
    partnerConnectionId?: string | null;
    partnerAgreementId?: string | null;
    partnerAgreementVersion?: number | null;
  },
  db: Prisma.TransactionClient | typeof prisma,
): Promise<number | undefined> {
  if (!r.partnerAgreementId) {
    if (r.partnerAgreementVersion != null) throw new Error('Referral agreement version exists without an agreement id');
    return undefined;
  }
  if (!r.partnerAgreementVersion || r.partnerAgreementVersion <= 0) {
    throw new Error('Referral contains an incomplete partner-agreement snapshot');
  }
  // Read the exact historical version pinned to the referral. Do not switch to
  // the newest ACTIVE agreement after a later renegotiation.
  const agreement = await db.partnerAgreement.findUnique({
    where: { id: r.partnerAgreementId },
    select: { connectionId: true, version: true, terms: true },
  });
  if (!agreement
    || agreement.version !== r.partnerAgreementVersion
    || (r.partnerConnectionId && agreement.connectionId !== r.partnerConnectionId)) {
    throw new Error('The exact partner-agreement version stored on this referral is unavailable or mismatched');
  }
  const terms = agreement.terms && typeof agreement.terms === 'object' && !Array.isArray(agreement.terms)
    ? agreement.terms as Record<string, unknown>
    : {};
  const commissionBps = terms.commissionBps;
  if (typeof commissionBps !== 'number' || !Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10_000) {
    throw new Error('The stored partner agreement has an invalid commissionBps value');
  }
  return commissionBps;
}

async function canonicalReferralCommissionMinor(
  r: {
    centerId?: string | null;
    labId?: string | null;
    cost?: unknown;
    partnerConnectionId?: string | null;
    partnerAgreementId?: string | null;
    partnerAgreementVersion?: number | null;
  },
  db: Prisma.TransactionClient | typeof prisma = prisma,
  partnerBranchId?: string | null,
): Promise<bigint> {
  const owner = referralOwner(r);
  const vertical = referralPartnerVertical(r);
  if (!owner || !vertical || r.cost == null) return 0n;
  const grossMinor = referralGrossMinor(r.cost);
  if (grossMinor <= 0n) return 0n;
  const [rule, agreementCommissionBps] = await Promise.all([
    getPartnerEconomicsRule(vertical, db, partnerBranchId),
    resolveReferralAgreementCommissionBps(r, db),
  ]);
  return calculatePartnerEconomics({
    vertical,
    partnerId: owner.ownerId,
    grossMinor,
    agreementCommissionBps,
  }, rule).commissionMinor;
}

export interface GenerateOptions {
  periodStart: Date;
  periodEnd: Date;
  dueDays?: number;
}

export async function generateSettlements(opts: GenerateOptions) {
  const { periodStart, periodEnd } = opts;
  const refs = await prisma.referral.findMany({
    where: { paid: true, settlementId: null, paidAt: { gte: periodStart, lt: periodEnd } },
    select: {
      id: true, centerId: true, labId: true, cost: true, platformFee: true, branchId: true,
      partnerConnectionId: true, partnerAgreementId: true, partnerAgreementVersion: true,
    },
  });
  const groups = new Map<string, { ownerType: SettlementOwnerType; ownerId: string; ids: string[]; refs: { platformFee: unknown }[] }>();
  const commissionByReferral = new Map<string, bigint>();
  const referralIds = refs.map((referral) => referral.id);
  const cashReceipts = referralIds.length
    ? await prisma.payment.findMany({
        where: {
          domain: 'diagnostics',
          sellerType: 'PARTNER',
          refType: 'partner_referral_cash',
          refId: { in: referralIds },
          status: 'paid',
          currency: 'KZT',
        },
        select: { id: true, refId: true, sellerId: true, amount: true, meta: true },
      })
    : [];
  const receiptsByReferral = new Map<string, typeof cashReceipts>();
  for (const receipt of cashReceipts) {
    const matches = receiptsByReferral.get(receipt.refId) || [];
    matches.push(receipt);
    receiptsByReferral.set(receipt.refId, matches);
  }

  // Record each confirmed partner-cashier receipt in the shared economics ledger
  // before calculating settlements. This also captures zero-commission referrals
  // (partner net = gross); no synthetic payment or source link is invented.
  for (const r of refs) {
    const owner = referralOwner(r);
    const vertical = referralPartnerVertical(r);
    if (!owner || !vertical || r.cost == null) continue;
    const grossMinor = referralGrossMinor(r.cost);
    if (grossMinor <= 0n) continue;
    const candidates = (receiptsByReferral.get(r.id) || []).filter((receipt) => receipt.sellerId === owner.ownerId);
    if (candidates.length > 1) {
      throw new Error('Referral ' + r.id + ' has duplicate partner cashier receipts; settlement is blocked for reconciliation.');
    }
    if (candidates.length === 0) {
      if (r.partnerConnectionId) {
        throw new Error('Partner-assigned referral ' + r.id + ' has no confirmed cashier payment; settlement is blocked.');
      }
      // Historical, unassigned referrals may predate Payment-backed cashier
      // records. Keep their legacy settlement calculation, but do not fabricate
      // a ledger payment reference for them.
      continue;
    }
    const receipt = candidates[0];
    if (receipt.amount !== grossMinor) {
      throw new Error('Referral ' + r.id + ' cashier receipt amount differs from its recorded gross; settlement is blocked.');
    }
    const receiptMeta = receipt.meta && typeof receipt.meta === 'object' && !Array.isArray(receipt.meta)
      ? receipt.meta as Record<string, unknown>
      : {};
    const branchId = typeof receiptMeta.branchId === 'string' ? receiptMeta.branchId : null;
    await prisma.$transaction(async (tx) => {
      const agreementCommissionBps = await resolveReferralAgreementCommissionBps(r, tx);
      await recordPartnerEconomics({
        vertical,
        partnerId: owner.ownerId,
        grossMinor,
        operationId: r.id,
        branchId,
        paymentId: receipt.id,
        paymentSource: PARTNER_PAYMENT_SOURCES.REFERRAL_CASH,
        partnerAgreementId: r.partnerAgreementId ?? null,
        partnerAgreementVersion: r.partnerAgreementVersion ?? null,
        agreementCommissionBps: agreementCommissionBps ?? null,
      }, tx);
    });
  }

  for (const r of refs) {
    const owner = referralOwner(r);
    const vertical = referralPartnerVertical(r);
    if (!owner || !vertical || r.cost == null) continue;
    // The agreement version pinned at referral creation controls its BPS. When
    // no version was captured (legacy referral), the canonical platform tariff
    // remains the fallback.
    const receipt = (receiptsByReferral.get(r.id) || []).find((item) => item.sellerId === owner.ownerId);
    const receiptMeta = receipt?.meta && typeof receipt.meta === 'object' && !Array.isArray(receipt.meta)
      ? receipt.meta as Record<string, unknown>
      : {};
    const partnerBranchId = typeof receiptMeta.branchId === 'string' ? receiptMeta.branchId : null;
    const commissionMinor = await canonicalReferralCommissionMinor(r, prisma, partnerBranchId);
    commissionByReferral.set(r.id, commissionMinor);
    if (commissionMinor <= 0n) continue;
    const key = `${owner.ownerType}:${owner.ownerId}`;
    let g = groups.get(key);
    if (!g) { g = { ownerType: owner.ownerType, ownerId: owner.ownerId, ids: [], refs: [] }; groups.set(key, g); }
    g.ids.push(r.id);
    g.refs.push({ platformFee: new Prisma.Decimal(commissionMinor.toString()).div(100) });
  }
  const dueDate = opts.dueDays ? new Date(Date.now() + opts.dueDays * 86_400_000) : null;
  const created: Array<Awaited<ReturnType<typeof prisma.settlement.create>>> = [];
  for (const g of groups.values()) {
    const commissionMinor = sumPlatformFeeMinor(g.refs);
    if (commissionMinor <= 0n) continue;
    const settlement = await prisma.$transaction(async (tx) => {
      const s = await tx.settlement.create({ data: { ownerType: g.ownerType, ownerId: g.ownerId, periodStart, periodEnd, referralCount: g.ids.length, commissionMinor, status: 'open', dueDate } });
      const linked = await tx.referral.updateMany({ where: { id: { in: g.ids }, settlementId: null }, data: { settlementId: s.id } });
      let currentSettlement = s;
      if (linked.count !== g.ids.length) {
        // Another settlement may have claimed some referrals between discovery
        // and this transaction. Rebuild the amount from the canonical engine,
        // never from the mutable legacy platformFee field.
        const actual = await tx.referral.findMany({
          where: { settlementId: s.id },
          select: { id: true, centerId: true, labId: true, cost: true, branchId: true, partnerConnectionId: true, partnerAgreementId: true, partnerAgreementVersion: true },
        });
        let actualCommissionMinor = 0n;
        for (const r of actual) actualCommissionMinor += commissionByReferral.get(r.id) ?? await canonicalReferralCommissionMinor(r, tx);
        currentSettlement = await tx.settlement.update({
          where: { id: s.id },
          data: { referralCount: actual.length, commissionMinor: actualCommissionMinor },
        });
      }
      return currentSettlement;
    });
    if (settlement.referralCount === 0) { await prisma.settlement.delete({ where: { id: settlement.id } }).catch(() => undefined); continue; }
    created.push(settlement);
  }
  return created;
}

export async function listSettlements(filter: { ownerType?: SettlementOwnerType; ownerId?: string; status?: string } = {}) {
  const where: Record<string, unknown> = {};
  if (filter.ownerType) where.ownerType = filter.ownerType;
  if (filter.ownerId) where.ownerId = filter.ownerId;
  if (filter.status) where.status = filter.status;
  return prisma.settlement.findMany({ where, orderBy: { createdAt: 'desc' } });
}

export async function userOwnsSettlement(userId: string, ownerType: string, ownerId: string): Promise<boolean> {
  if (ownerType === 'CENTER') return !!(await prisma.diagnosticCenterMember.findFirst({ where: { centerId: ownerId, userId } }));
  if (ownerType === 'LAB') return !!(await prisma.laboratoryMember.findFirst({ where: { labId: ownerId, userId } }));
  return false;
}

/**
 * Create (or reuse) a Kaspi pay-link for a settlement.
 *
 * `IdempotencyRecord` is the reservation boundary. The unique key is claimed
 * before the network call, so two concurrent requests cannot both create a
 * gateway payment. A winning request stores the durable Payment id; a request
 * that loses the reservation re-reads it and reuses the completed payment.
 */
async function ensureSettlementInvoiced(settlement: NonNullable<Awaited<ReturnType<typeof prisma.settlement.findUnique>>>, payment: { id: string }) {
  // Never downgrade a settlement that a webhook has already marked paid.
  await prisma.settlement.updateMany({
    where: { id: settlement.id, status: { notIn: ['paid', 'void'] } },
    data: { status: 'invoiced', paymentId: payment.id },
  });
  return (await prisma.settlement.findUnique({ where: { id: settlement.id } })) ?? settlement;
}

export async function paySettlement(settlementId: string) {
  const settlement = await prisma.settlement.findUnique({ where: { id: settlementId } });
  if (!settlement) { const err = new Error('Расчёт не найден'); (err as any).status = 404; (err as any).code = 'SETTLEMENT_NOT_FOUND'; throw err; }
  if (settlement.status === 'paid') return { settlement, payment: null, alreadyPaid: true as const };
  if (settlement.status === 'void') { const err = new Error('Аннулированный расчёт нельзя оплатить'); (err as any).status = 409; (err as any).code = 'SETTLEMENT_VOID'; throw err; }
  if (settlement.commissionMinor <= 0n) { const err = new Error('Нулевая сумма расчёта'); (err as any).status = 400; (err as any).code = 'SETTLEMENT_ZERO_AMOUNT'; throw err; }

  const idempotencyKey = `settlement-payment:${settlementId}`;
  const existing = await prisma.idempotencyRecord.findUnique({ where: { key: idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.paymentId) {
      const payment = await prisma.payment.findUnique({ where: { id: existing.paymentId } });
      if (payment) return { settlement: await ensureSettlementInvoiced(settlement, payment), payment, alreadyPaid: false as const, qr: (payment.meta as any)?.qr };
    }
    const pending = await prisma.payment.findFirst({ where: { refType: 'settlement', refId: settlementId, status: 'pending' } });
    if (pending) return { settlement: await ensureSettlementInvoiced(settlement, pending), payment: pending, alreadyPaid: false as const, qr: (pending.meta as any)?.qr };
    const err = new Error('Платёж для расчёта уже создаётся');
    (err as any).status = 409;
    (err as any).code = 'SETTLEMENT_PAYMENT_PENDING';
    throw err;
  }

  // An expired reservation without a durable payment is reclaimable. Do not
  // blindly insert the same unique key: remove only the stale empty record,
  // then claim a fresh five-minute reservation. A paymentId always wins even
  // when the TTL elapsed, because it is durable evidence that the gateway call
  // already completed.
  if (existing) {
    if (existing.paymentId) {
      const payment = await prisma.payment.findUnique({ where: { id: existing.paymentId } });
      if (payment) return { settlement: await ensureSettlementInvoiced(settlement, payment), payment, alreadyPaid: false as const, qr: (payment.meta as any)?.qr };
    }
    await prisma.idempotencyRecord.deleteMany({ where: { id: existing.id, paymentId: null } });
  }

  let reservation;
  try {
    reservation = await prisma.idempotencyRecord.create({
      data: { key: idempotencyKey, expiresAt: new Date(Date.now() + 5 * 60_000) },
    });
  } catch {
    const raced = await prisma.idempotencyRecord.findUnique({ where: { key: idempotencyKey } });
    if (raced?.paymentId) {
      const payment = await prisma.payment.findUnique({ where: { id: raced.paymentId } });
      if (payment) return { settlement: await ensureSettlementInvoiced(settlement, payment), payment, alreadyPaid: false as const, qr: (payment.meta as any)?.qr };
    }
    const pending = await prisma.payment.findFirst({ where: { refType: 'settlement', refId: settlementId, status: 'pending' } });
    if (pending) return { settlement: await ensureSettlementInvoiced(settlement, pending), payment: pending, alreadyPaid: false as const, qr: (pending.meta as any)?.qr };
    const err = new Error('Платёж для расчёта уже создаётся');
    (err as any).status = 409;
    (err as any).code = 'SETTLEMENT_PAYMENT_PENDING';
    throw err;
  }

  const gateway = providers.kaspi_qr;
  let paymentPersisted = false;
  try {
    const created = await gateway.createPayment({ amountMinor: settlement.commissionMinor, refId: settlementId });
    const payment = await prisma.payment.create({
      data: {
        provider: 'kaspi_qr', externalId: created.externalId, amount: settlement.commissionMinor, status: 'pending',
        refType: 'settlement', refId: settlementId, domain: 'diagnostics',
        meta: { qr: created.qr, ownerType: settlement.ownerType, ownerId: settlement.ownerId, settlementId },
      },
    });
    paymentPersisted = true;
    // The webhook may win the race after the gateway responds. Only move an
    // active settlement to invoiced; a paid/void state must never be downgraded.
    await prisma.settlement.updateMany({
      where: { id: settlementId, status: { notIn: ['paid', 'void'] } },
      data: { status: 'invoiced', paymentId: payment.id },
    });
    const invoicedSettlement = (await prisma.settlement.findUnique({ where: { id: settlementId } })) ?? settlement;
    await prisma.idempotencyRecord.update({ where: { id: reservation.id }, data: { paymentId: payment.id } });
    return { settlement: invoicedSettlement, payment, alreadyPaid: invoicedSettlement.status === 'paid', qr: created.qr };
  } catch (error) {
    // Once a pending Payment exists, retain the idempotency reservation. A
    // retry can find and reuse that payment rather than create another QR link.
    if (!paymentPersisted) {
      await prisma.idempotencyRecord.delete({ where: { id: reservation.id } }).catch(() => undefined);
    }
    throw error;
  }
}

export async function markSettlementPaid(
  settlementId: string,
  paymentId?: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<boolean> {
  const res = await db.settlement.updateMany({
    where: { id: settlementId, status: { not: 'paid' } },
    data: { status: 'paid', paidAt: new Date(), ...(paymentId ? { paymentId } : {}) },
  });
  return res.count === 1;
}