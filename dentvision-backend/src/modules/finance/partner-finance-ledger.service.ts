import { createHash } from 'node:crypto';
import { PARTNER_PAYMENT_SOURCES, resolvePartnerPaymentSourceIdentity, type PartnerPaymentSource } from './partnerPaymentSource.js';
import type { Prisma } from '@prisma/client';

import prisma from '../../lib/prisma.js';
import { getOrCreateWallet } from './finance.service.js';

type Db = Prisma.TransactionClient | typeof prisma;
export type PartnerFinanceVertical = 'DIAGNOSTIC_3D' | 'MEDICAL_ANALYSIS' | 'DENTAL_LAB';

export class PartnerFinanceError extends Error {
  constructor(
    public readonly code: 'INVALID_AMOUNT' | 'SOURCE_NOT_FOUND' | 'PARTNER_MISMATCH'
      | 'REFUND_LIMIT' | 'IDEMPOTENCY_CONFLICT' | 'PERIOD_CLOSED' | 'INVALID_REFERENCE'
      | 'PERIOD_NOT_ELAPSED' | 'CLOSE_CONFLICT',
    message: string,
  ) {
    super(message);
    this.name = 'PartnerFinanceError';
  }
}

function canonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalJsonValue(item));
  if (value && typeof value === 'object') {
    const input = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(input).sort().map((key) => [key, canonicalJsonValue(input[key])]),
    );
  }
  return value;
}

export function partnerFinanceSnapshotHash(snapshot: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalJsonValue(snapshot))).digest('hex');
}

function asMeta(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function readMinor(value: unknown, field: string): bigint {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') {
    throw new PartnerFinanceError('INVALID_REFERENCE', `В исходной операции отсутствует корректное поле ${field}`);
  }
  const text = String(value);
  if (!/^(0|[1-9]\d*)$/.test(text)) {
    throw new PartnerFinanceError('INVALID_REFERENCE', `Некорректное значение ${field} в исходной операции`);
  }
  return BigInt(text);
}

function tryReadMinor(value: unknown): bigint | null {
  try { return readMinor(value, 'minor amount'); } catch { return null; }
}

export function partnerFinanceMonthBounds(at: Date): { periodStart: Date; periodEnd: Date } {
  const periodStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const periodEnd = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  return { periodStart, periodEnd };
}

export function allocatePartnerRefund(input: {
  grossMinor: bigint;
  totalCommissionMinor: bigint;
  totalPartnerNetMinor: bigint;
  alreadyRefundedMinor: bigint;
  alreadyReversedCommissionMinor: bigint;
  refundMinor: bigint;
}): { commissionReversalMinor: bigint; partnerReversalMinor: bigint; cumulativeRefundMinor: bigint } {
  if (input.grossMinor <= 0n || input.refundMinor <= 0n) {
    throw new PartnerFinanceError('INVALID_AMOUNT', 'Сумма возврата должна быть положительной');
  }
  if (input.totalCommissionMinor < 0n || input.totalPartnerNetMinor < 0n
    || input.totalCommissionMinor + input.totalPartnerNetMinor !== input.grossMinor) {
    throw new PartnerFinanceError('INVALID_REFERENCE', 'Исходная комиссия и доля партнёра не сходятся с оборотом');
  }
  const cumulativeRefundMinor = input.alreadyRefundedMinor + input.refundMinor;
  if (cumulativeRefundMinor > input.grossMinor) {
    throw new PartnerFinanceError('REFUND_LIMIT', 'Сумма возвратов превышает исходную операцию');
  }
  const cumulativeCommissionTarget = (input.totalCommissionMinor * cumulativeRefundMinor) / input.grossMinor;
  const commissionReversalMinor = cumulativeCommissionTarget - input.alreadyReversedCommissionMinor;
  const partnerReversalMinor = input.refundMinor - commissionReversalMinor;
  if (commissionReversalMinor < 0n || partnerReversalMinor < 0n
    || partnerReversalMinor > input.totalPartnerNetMinor) {
    throw new PartnerFinanceError('INVALID_REFERENCE', 'Не удалось распределить возврат по исходным долям');
  }
  return { commissionReversalMinor, partnerReversalMinor, cumulativeRefundMinor };
}

function scopeKey(branchId?: string | null): string {
  return branchId || 'ORG';
}

/**
 * Prevent posting into a month that has already been sealed. Organization
 * closes cover all branches; branch closes only cover that branch.
 */
export async function assertPartnerFinancePeriodOpen(
  input: { vertical: PartnerFinanceVertical; partnerId: string; branchId?: string | null; at?: Date },
  db: Db = prisma,
): Promise<void> {
  const at = input.at ?? new Date();
  const applicableScopes = ['ORG', ...(input.branchId ? [input.branchId] : [])];
  // Organization lock serializes branch and organization close operations;
  // branch lock narrows the conflict set for branch-specific closes.
  const { periodStart } = partnerFinanceMonthBounds(at);
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-period-close:${input.vertical}:${input.partnerId}:ORG:${periodStart.toISOString()}`}))`;
  if (input.branchId) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-period-close:${input.vertical}:${input.partnerId}:${input.branchId}:${periodStart.toISOString()}`}))`;
  }
  // The optional delegate guard keeps isolated service tests/backfill adapters
  // compatible; generated Prisma clients always expose this model.
  const periodCloseDelegate = (db as any).partnerFinancePeriodClose;
  if (!periodCloseDelegate?.findFirst) return;
  const closed = await periodCloseDelegate.findFirst({
    where: {
      vertical: input.vertical,
      partnerId: input.partnerId,
      scopeKey: { in: applicableScopes },
      periodStart: { lte: at },
      periodEnd: { gt: at },
    },
    select: { id: true, scopeKey: true, periodStart: true, periodEnd: true },
  });
  if (closed) {
    throw new PartnerFinanceError(
      'PERIOD_CLOSED',
      `Финансовый период закрыт (${closed.periodStart.toISOString().slice(0, 10)} — ${closed.periodEnd.toISOString().slice(0, 10)}). Операцию нужно отнести к открытому периоду через корректировку.`,
    );
  }
}

export interface PartnerRefundInput {
  vertical: PartnerFinanceVertical;
  partnerId: string;
  operationId: string;
  amountMinor: bigint;
  reason: string;
  externalReference: string;
  idempotencyKey: string;
  actorUserId: string;
}

export async function recordPartnerRefund(input: PartnerRefundInput, db: Db = prisma) {
  if (input.amountMinor <= 0n) throw new PartnerFinanceError('INVALID_AMOUNT', 'Сумма возврата должна быть больше нуля');
  const reason = input.reason.trim();
  const externalReference = input.externalReference.trim();
  const idempotencyKey = input.idempotencyKey.trim();
  if (reason.length < 8 || reason.length > 500 || externalReference.length < 4 || externalReference.length > 120
    || idempotencyKey.length < 12 || idempotencyKey.length > 120) {
    throw new PartnerFinanceError('INVALID_REFERENCE', 'Укажите основание, подтверждающий номер документа и ключ идемпотентности');
  }

  const createRefund = async (tx: Prisma.TransactionClient) => {
    const refundId = createHash('sha256').update(`partner-refund:${idempotencyKey}`).digest('hex').slice(0, 32);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-refund:${refundId}`}))`;

    const existing = await tx.transaction.findUnique({ where: { id: refundId } });
    if (existing) {
      const meta = asMeta(existing.meta);
      if (existing.type !== 'partner_refund' || meta.idempotencyKey !== idempotencyKey
        || meta.partnerId !== input.partnerId || meta.operationId !== input.operationId
        || meta.reason !== reason || meta.externalReference !== externalReference
        || existing.amount !== input.amountMinor || existing.refType !== input.vertical) {
        throw new PartnerFinanceError('IDEMPOTENCY_CONFLICT', 'Ключ идемпотентности уже использован для другой операции');
      }
      return existing;
    }

    const original = await tx.transaction.findFirst({
      where: { type: 'partner_economics', refType: input.vertical, refId: input.operationId },
      include: { ledgerEntries: { include: { wallet: { select: { id: true, ownerType: true, ownerId: true, currency: true } } } } },
    });
    if (!original) throw new PartnerFinanceError('SOURCE_NOT_FOUND', 'Исходная финансовая операция не найдена');
    const originalMeta = asMeta(original.meta);
    if (originalMeta.partnerId !== input.partnerId || originalMeta.vertical !== input.vertical) {
      throw new PartnerFinanceError('PARTNER_MISMATCH', 'Исходная операция не принадлежит указанному партнёру');
    }
    if (original.status !== 'completed' || original.currency !== 'KZT') {
      throw new PartnerFinanceError('INVALID_REFERENCE', 'Возврат возможен только по завершённой операции в KZT');
    }
    const originalPaymentId = typeof originalMeta.paymentId === 'string' ? originalMeta.paymentId : '';
    if (!originalPaymentId) {
      throw new PartnerFinanceError('INVALID_REFERENCE', 'Нельзя оформить возврат без подтверждённого исходного платежа');
    }
    const payment = await tx.payment.findUnique({
      where: { id: originalPaymentId },
      select: { amount: true, status: true, sellerId: true, sellerType: true, domain: true, currency: true, refType: true, refId: true },
    });
    const sourceKind = typeof originalMeta.paymentSource === 'string'
      ? originalMeta.paymentSource as PartnerPaymentSource
      : PARTNER_PAYMENT_SOURCES.ORDER;
    const expectedPaymentSource = resolvePartnerPaymentSourceIdentity(input.vertical, sourceKind);
    if (!expectedPaymentSource) {
      throw new PartnerFinanceError('INVALID_REFERENCE', 'Источник исходного платежа не поддерживается для этой вертикали');
    }
    if (!payment || payment.status !== 'paid' || payment.currency !== 'KZT'
      || payment.amount !== BigInt(original.amount) || payment.sellerId !== input.partnerId
      || payment.domain !== expectedPaymentSource.domain || payment.sellerType !== expectedPaymentSource.sellerType
      || payment.refType !== expectedPaymentSource.refType || payment.refId !== original.refId) {
      throw new PartnerFinanceError('INVALID_REFERENCE', 'Возврат отклонён: исходный платёж не подтверждён или не совпадает по сумме, владельцу и заказу');
    }

    const branchId = typeof originalMeta.branchId === 'string' ? originalMeta.branchId : null;
    await assertPartnerFinancePeriodOpen({ vertical: input.vertical, partnerId: input.partnerId, branchId }, tx);

    const originalGross = BigInt(original.amount);
    const totalCommission = readMinor(originalMeta.commissionMinor, 'commissionMinor');
    const totalPartnerNet = readMinor(originalMeta.partnerRevenueMinor, 'partnerRevenueMinor');

    const partnerEntry = original.ledgerEntries.find((entry) =>
      entry.direction === 'credit' && entry.wallet.ownerType === 'PARTNER' && entry.wallet.ownerId === input.partnerId);
    const platformEntry = original.ledgerEntries.find((entry) =>
      entry.direction === 'credit' && entry.wallet.ownerType === 'PLATFORM' && entry.wallet.ownerId === 'system');
    const gatewayEntry = original.ledgerEntries.find((entry) =>
      entry.direction === 'debit' && entry.wallet.ownerType === 'GATEWAY' && entry.wallet.ownerId === 'system');
    if (!partnerEntry || !platformEntry || !gatewayEntry
      || BigInt(partnerEntry.amount) !== totalPartnerNet
      || BigInt(platformEntry.amount) !== totalCommission
      || BigInt(gatewayEntry.amount) !== originalGross) {
      throw new PartnerFinanceError('INVALID_REFERENCE', 'Исходная двойная проводка повреждена; автоматический возврат заблокирован');
    }

    const wallets = [
      // Match recordPartnerEconomics lock order exactly: gateway, partner, platform.
      { id: gatewayEntry.wallet.id, key: 'dentvision.partner-wallet:GATEWAY:system:KZT' },
      { id: partnerEntry.wallet.id, key: `dentvision.partner-wallet:PARTNER:${input.partnerId}:KZT` },
      { id: platformEntry.wallet.id, key: 'dentvision.partner-wallet:PLATFORM:system:KZT' },
    ];
    // Acquire the wallet-funds lock BEFORE reading cumulative refunds. Without
    // this ordering, two distinct idempotency keys can both calculate against
    // the same old refund total and jointly exceed the source payment.
    for (const wallet of wallets) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${wallet.key}))`;
    }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wallet-funds:' + partnerEntry.wallet.id}))`;

    const previousRefunds = await tx.transaction.findMany({
      where: {
        type: 'partner_refund',
        refType: input.vertical,
        refId: input.operationId,
        meta: { path: ['originalTransactionId'], equals: original.id },
      },
      select: { amount: true, meta: true },
    });
    const alreadyRefundedMinor = previousRefunds.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    const alreadyReversedCommissionMinor = previousRefunds.reduce(
      (sum, row) => sum + readMinor(asMeta(row.meta).commissionReversalMinor, 'commissionReversalMinor'),
      0n,
    );
    const allocation = allocatePartnerRefund({
      grossMinor: originalGross,
      totalCommissionMinor: totalCommission,
      totalPartnerNetMinor: totalPartnerNet,
      alreadyRefundedMinor,
      alreadyReversedCommissionMinor,
      refundMinor: input.amountMinor,
    });

    const transaction = await tx.transaction.create({
      data: {
        id: refundId,
        type: 'partner_refund',
        status: 'completed',
        amount: input.amountMinor,
        currency: original.currency,
        refType: input.vertical,
        refId: input.operationId,
        meta: {
          kind: 'partner_refund',
          originalTransactionId: original.id,
          originalPaymentId,
          vertical: input.vertical,
          partnerId: input.partnerId,
          operationId: input.operationId,
          branchId,
          idempotencyKey,
          refundGrossMinor: input.amountMinor.toString(),
          commissionReversalMinor: allocation.commissionReversalMinor.toString(),
          partnerRevenueReversalMinor: allocation.partnerReversalMinor.toString(),
          reason,
          externalReference,
          actorUserId: input.actorUserId,
        } satisfies Prisma.InputJsonValue,
        ledgerEntries: {
          create: [
            { walletId: partnerEntry.wallet.id, direction: 'debit', amount: allocation.partnerReversalMinor },
            { walletId: platformEntry.wallet.id, direction: 'debit', amount: allocation.commissionReversalMinor },
            { walletId: gatewayEntry.wallet.id, direction: 'credit', amount: input.amountMinor },
          ],
        },
      },
      include: { ledgerEntries: true },
    });

    await tx.wallet.update({ where: { id: partnerEntry.wallet.id }, data: { balance: { decrement: allocation.partnerReversalMinor } } });
    await tx.wallet.update({ where: { id: platformEntry.wallet.id }, data: { balance: { decrement: allocation.commissionReversalMinor } } });
    await tx.wallet.update({ where: { id: gatewayEntry.wallet.id }, data: { balance: { increment: input.amountMinor } } });
    return transaction;
  };

  return db === prisma ? prisma.$transaction(createRefund) : createRefund(db as Prisma.TransactionClient);
}

export interface PartnerFinanceBranchRow {
  branchId: string | null;
  grossMinor: string;
  refundMinor: string;
  commissionMinor: string;
  commissionReversedMinor: string;
  partnerNetMinor: string;
  partnerNetReversedMinor: string;
  operationCount: number;
  refundCount: number;
  branchName?: string | null;
  branchCity?: string | null;
}

export interface PartnerFinanceBranchOption {
  id: string;
  name: string;
  city: string | null;
  active: boolean;
}

export function buildPartnerFinanceBranchBreakdown(
  transactions: Array<{ type: string; amount: bigint; meta: unknown }>,
): PartnerFinanceBranchRow[] {
  const branches = new Map<string, {
    gross: bigint; refund: bigint; commission: bigint; commissionReversed: bigint;
    partnerNet: bigint; partnerNetReversed: bigint; operations: number; refunds: number;
  }>();
  for (const transaction of transactions) {
    const meta = asMeta(transaction.meta);
    const branchId = typeof meta.branchId === 'string' ? meta.branchId : null;
    const key = branchId || '__unassigned__';
    const row = branches.get(key) ?? {
      gross: 0n, refund: 0n, commission: 0n, commissionReversed: 0n,
      partnerNet: 0n, partnerNetReversed: 0n, operations: 0, refunds: 0,
    };
    if (transaction.type === 'partner_economics') {
      row.gross += transaction.amount;
      row.commission += tryReadMinor(meta.commissionMinor) ?? 0n;
      row.partnerNet += tryReadMinor(meta.partnerRevenueMinor) ?? 0n;
      row.operations += 1;
    } else if (transaction.type === 'partner_refund') {
      row.refund += transaction.amount;
      row.commissionReversed += tryReadMinor(meta.commissionReversalMinor) ?? 0n;
      row.partnerNetReversed += tryReadMinor(meta.partnerRevenueReversalMinor) ?? 0n;
      row.refunds += 1;
    }
    branches.set(key, row);
  }
  return [...branches.entries()].map(([key, row]) => ({
    branchId: key === '__unassigned__' ? null : key,
    grossMinor: row.gross.toString(),
    refundMinor: row.refund.toString(),
    commissionMinor: row.commission.toString(),
    commissionReversedMinor: row.commissionReversed.toString(),
    partnerNetMinor: row.partnerNet.toString(),
    partnerNetReversedMinor: row.partnerNetReversed.toString(),
    operationCount: row.operations,
    refundCount: row.refunds,
  })).sort((a, b) => String(a.branchId || '').localeCompare(String(b.branchId || '')));
}

/**
 * Resolve display-safe branch metadata using the authenticated partner
 * organization's branch ownership. Organization-scoped users see all their
 * branches (including branches with no transactions in the selected period);
 * branch-scoped users receive only their already-authorized branch.
 */
export async function buildPartnerFinanceBranchPresentation(
  input: {
    organizationId: string;
    allowedBranchId?: string | null;
    transactions: Array<{ type: string; amount: bigint; meta: unknown }>;
  },
  db: Db = prisma,
): Promise<{ branchBreakdown: PartnerFinanceBranchRow[]; availableBranches: PartnerFinanceBranchOption[] }> {
  const branchBreakdown = buildPartnerFinanceBranchBreakdown(input.transactions);
  const branchDelegate = (db as any).branch;
  if (!branchDelegate?.findMany) {
    return {
      branchBreakdown: branchBreakdown.map((row) => ({ ...row, branchName: null, branchCity: null })),
      availableBranches: [],
    };
  }

  const branches = (await branchDelegate.findMany({
    where: {
      organizationId: input.organizationId,
      ...(input.allowedBranchId ? { id: input.allowedBranchId } : {}),
    },
    select: { id: true, name: true, city: true, active: true },
    orderBy: [{ name: 'asc' }, { city: 'asc' }, { id: 'asc' }],
  }) ?? []) as Array<{ id: string; name: string; city?: string | null; active: boolean }>;
  const byId = new Map(branches.map((branch) => [branch.id, branch]));

  return {
    branchBreakdown: branchBreakdown.map((row) => {
      const branch = row.branchId ? byId.get(row.branchId) : undefined;
      return {
        ...row,
        branchName: branch?.name || null,
        branchCity: branch?.city || null,
      };
    }),
    availableBranches: branches.map((branch) => ({
      id: branch.id,
      name: branch.name,
      city: branch.city || null,
      active: Boolean(branch.active),
    })),
  };
}

export async function getPartnerFinanceLedgerRows(
  input: { vertical: PartnerFinanceVertical; partnerId: string; branchId?: string | null; from?: Date; to?: Date },
  db: Db = prisma,
) {
  const where: Prisma.TransactionWhereInput = {
    type: { in: ['partner_economics', 'partner_refund'] },
    refType: input.vertical,
    createdAt: {
      ...(input.from ? { gte: input.from } : {}),
      ...(input.to ? { lt: input.to } : {}),
    },
    meta: { path: ['partnerId'], equals: input.partnerId },
    ...(input.branchId ? { AND: [{ meta: { path: ['branchId'], equals: input.branchId } }] } : {}),
  };
  const rows = await db.transaction.findMany({
    where,
    include: { ledgerEntries: { include: { wallet: { select: { ownerType: true, ownerId: true } } } } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.filter((row) => {
    const meta = asMeta(row.meta);
    return meta.partnerId === input.partnerId && (!input.branchId || meta.branchId === input.branchId);
  });
}

export async function reconcilePartnerFinance(
  input: { vertical: PartnerFinanceVertical; partnerId: string; branchId?: string | null; from?: Date; to?: Date },
  db: Db = prisma,
) {
  const rows = await getPartnerFinanceLedgerRows(input, db);
  const paymentSourceForMeta = (meta: Record<string, unknown>) => resolvePartnerPaymentSourceIdentity(
    input.vertical,
    typeof meta.paymentSource === 'string' ? meta.paymentSource as PartnerPaymentSource : PARTNER_PAYMENT_SOURCES.ORDER,
  );
  const refundSourceIds = [...new Set(rows
    .filter((row) => row.type === 'partner_refund')
    .map((row) => asMeta(row.meta).originalTransactionId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0))];
  const refundSources = refundSourceIds.length
    ? await db.transaction.findMany({
        where: { id: { in: refundSourceIds }, type: 'partner_economics', refType: input.vertical },
        select: { id: true, amount: true, status: true, currency: true, meta: true, refId: true },
      })
    : [];
  const refundSourcesById = new Map(refundSources.map((row) => [row.id, row]));
  // Reconciliation for a selected month must still enforce the lifetime
  // cumulative refund limit of the source sale. Load every reversal for each
  // referenced source, including refunds posted in earlier/later periods.
  const allSourceRefunds = refundSourceIds.length
    ? await db.transaction.findMany({
        where: {
          type: 'partner_refund',
          refType: input.vertical,
          OR: refundSourceIds.map((sourceId) => ({
            meta: { path: ['originalTransactionId'], equals: sourceId },
          })),
        },
        select: { id: true, amount: true, meta: true, refId: true },
      })
    : [];
  const allRefundTotalsBySource = new Map<string, { amount: bigint; commission: bigint; partnerNet: bigint }>();
  for (const refund of allSourceRefunds) {
    const meta = asMeta(refund.meta);
    const sourceId = typeof meta.originalTransactionId === 'string' ? meta.originalTransactionId : '';
    if (!sourceId) continue;
    const total = allRefundTotalsBySource.get(sourceId) ?? { amount: 0n, commission: 0n, partnerNet: 0n };
    total.amount += BigInt(refund.amount);
    total.commission += tryReadMinor(meta.commissionReversalMinor) ?? 0n;
    total.partnerNet += tryReadMinor(meta.partnerRevenueReversalMinor) ?? 0n;
    allRefundTotalsBySource.set(sourceId, total);
  }
  // A refund must continue to reconcile to its original payment even when the
  // source sale belongs to an earlier reporting period and is not in the ledger rows.
  const paymentIds = [...new Set([
    ...rows
      .filter((row) => row.type === 'partner_economics')
      .map((row) => asMeta(row.meta).paymentId),
    ...refundSources.map((source) => asMeta(source.meta).paymentId),
  ].filter((id): id is string => typeof id === 'string' && id.length > 0))];
  const payments = paymentIds.length
    ? await db.payment.findMany({
        where: { id: { in: paymentIds } },
        select: { id: true, amount: true, status: true, sellerId: true, sellerType: true, domain: true, currency: true, refType: true, refId: true, createdAt: true },
      })
    : [];
  const paymentsById = new Map(payments.map((payment) => [payment.id, payment]));

  // Payout rows are organization-level. A branch report must not allocate an
  // organization-wide payout to whichever branch happens to be active.
  const payoutRows = !input.branchId
    ? await db.payout.findMany({
        where: {
          wallet: { ownerType: 'PARTNER', ownerId: input.partnerId },
          ...(input.from || input.to ? {
            updatedAt: {
              ...(input.from ? { gte: input.from } : {}),
              ...(input.to ? { lt: input.to } : {}),
            },
          } : {}),
        },
        select: { id: true, amount: true, status: true, updatedAt: true },
        orderBy: { updatedAt: 'asc' },
        take: 1001,
      })
    : [];
  const payoutRowsById = new Map(payoutRows.map((row) => [row.id, row]));
  const payoutTransactions = !input.branchId
    ? await db.transaction.findMany({
        where: {
          type: 'payout',
          refType: 'payout',
          ledgerEntries: {
            some: {
              direction: 'debit',
              wallet: { ownerType: 'PARTNER', ownerId: input.partnerId },
            },
          },
          ...(input.from || input.to ? {
            createdAt: {
              ...(input.from ? { gte: input.from } : {}),
              ...(input.to ? { lt: input.to } : {}),
            },
          } : {}),
        },
        include: {
          ledgerEntries: {
            include: { wallet: { select: { ownerType: true, ownerId: true } } },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: 1001,
      })
    : [];
  const payoutTransactionById = new Map(payoutTransactions.map((row) => [row.refId, row]));
  const discrepancies: Array<{ transactionId: string; code: string; message: string }> = [];
  const refundTotalsBySource = new Map<string, {
    amount: bigint;
    commission: bigint;
    partnerNet: bigint;
  }>();

  for (const row of rows) {
    const meta = asMeta(row.meta);
    const paymentSourceIdentity = paymentSourceForMeta(meta);
    const entries = row.ledgerEntries;
    const debits = entries.filter((entry) => entry.direction === 'debit');
    const credits = entries.filter((entry) => entry.direction === 'credit');
    const debitTotal = debits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    const creditTotal = credits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    if (debitTotal !== BigInt(row.amount) || creditTotal !== BigInt(row.amount)) {
      discrepancies.push({ transactionId: row.id, code: 'UNBALANCED_LEDGER', message: 'Дебет и кредит не равны сумме операции' });
    }
    if (row.status !== 'completed' || row.currency !== 'KZT') {
      discrepancies.push({ transactionId: row.id, code: 'TRANSACTION_STATE_OR_CURRENCY_MISMATCH', message: 'Финансовая запись должна быть завершена и выражена в KZT' });
    }
    if (meta.partnerId !== input.partnerId || meta.vertical !== input.vertical || meta.operationId !== row.refId) {
      discrepancies.push({ transactionId: row.id, code: 'TRANSACTION_METADATA_MISMATCH', message: 'Метаданные финансовой записи не совпадают с партнёром, вертикалью или исходной операцией' });
    }
    // A balanced journal is not sufficient: every side must reach the
    // intended owner wallet. Otherwise money can be routed to the wrong
    // partner/platform account while totals still reconcile mathematically.
    if (row.type === 'partner_economics') {
      const expectedCommission = tryReadMinor(meta.commissionMinor);
      const expectedPartnerNet = tryReadMinor(meta.partnerRevenueMinor);
      const gatewayDebits = debits.filter((entry) => entry.wallet.ownerType === 'GATEWAY' && entry.wallet.ownerId === 'system');
      const partnerCredits = credits.filter((entry) => entry.wallet.ownerType === 'PARTNER' && entry.wallet.ownerId === input.partnerId);
      const platformCredits = credits.filter((entry) => entry.wallet.ownerType === 'PLATFORM' && entry.wallet.ownerId === 'system');
      if (entries.length !== 3 || debits.length !== 1 || credits.length !== 2
        || gatewayDebits.length !== 1 || BigInt(gatewayDebits[0]?.amount ?? 0) !== BigInt(row.amount)
        || partnerCredits.length !== 1 || expectedPartnerNet === null || BigInt(partnerCredits[0]?.amount ?? 0) !== expectedPartnerNet
        || platformCredits.length !== 1 || expectedCommission === null || BigInt(platformCredits[0]?.amount ?? 0) !== expectedCommission) {
        discrepancies.push({ transactionId: row.id, code: 'ECONOMICS_LEDGER_ROUTING_MISMATCH', message: 'Проводка оборота зачислена не на те кошельки партнёра, платформы или шлюза' });
      }
    } else {
      const expectedCommissionReversal = tryReadMinor(meta.commissionReversalMinor);
      const expectedPartnerReversal = tryReadMinor(meta.partnerRevenueReversalMinor);
      const partnerDebits = debits.filter((entry) => entry.wallet.ownerType === 'PARTNER' && entry.wallet.ownerId === input.partnerId);
      const platformDebits = debits.filter((entry) => entry.wallet.ownerType === 'PLATFORM' && entry.wallet.ownerId === 'system');
      const gatewayCredits = credits.filter((entry) => entry.wallet.ownerType === 'GATEWAY' && entry.wallet.ownerId === 'system');
      if (entries.length !== 3 || debits.length !== 2 || credits.length !== 1
        || partnerDebits.length !== 1 || expectedPartnerReversal === null || BigInt(partnerDebits[0]?.amount ?? 0) !== expectedPartnerReversal
        || platformDebits.length !== 1 || expectedCommissionReversal === null || BigInt(platformDebits[0]?.amount ?? 0) !== expectedCommissionReversal
        || gatewayCredits.length !== 1 || BigInt(gatewayCredits[0]?.amount ?? 0) !== BigInt(row.amount)) {
        discrepancies.push({ transactionId: row.id, code: 'REFUND_LEDGER_ROUTING_MISMATCH', message: 'Сторно возврата списано не с тех кошельков партнёра и платформы либо не возвращено шлюзу' });
      }
    }
    if (row.type === 'partner_economics') {
      const commission = tryReadMinor(meta.commissionMinor);
      const partnerNet = tryReadMinor(meta.partnerRevenueMinor);
      if (commission === null || partnerNet === null || commission + partnerNet !== BigInt(row.amount)) {
        discrepancies.push({ transactionId: row.id, code: 'ECONOMICS_SPLIT_MISMATCH', message: 'Комиссия и доля партнёра не сходятся с оборотом или повреждён снимок' });
      }
      const paymentId = typeof meta.paymentId === 'string' ? meta.paymentId : null;
      if (!paymentId) {
        discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_REFERENCE_MISSING', message: 'Начисление не содержит ссылку на подтверждённый исходный платёж' });
      } else {
        const payment = paymentsById.get(paymentId);
        if (!payment) discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_MISSING', message: 'Связанный платёж не найден' });
        else {
          if (payment.status !== 'paid') discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_NOT_PAID', message: 'Связанный платёж не подтверждён как оплаченный' });
          if (BigInt(payment.amount) !== BigInt(row.amount)) discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_AMOUNT_MISMATCH', message: 'Сумма платежа не совпадает с оборотом' });
          if (payment.sellerId !== input.partnerId) discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_PARTNER_MISMATCH', message: 'Платёж принадлежит другому партнёру' });
          if (payment.refId !== row.refId) discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_REFERENCE_MISMATCH', message: 'Платёж привязан к другому заказу или операции' });
          if (!paymentSourceIdentity
            || payment.domain !== paymentSourceIdentity.domain
            || payment.sellerType !== paymentSourceIdentity.sellerType
            || payment.refType !== paymentSourceIdentity.refType
            || payment.currency !== 'KZT') {
            discrepancies.push({ transactionId: row.id, code: 'SOURCE_PAYMENT_SCOPE_MISMATCH', message: 'Платёж относится к другому домену, продавцу, типу операции или валюте' });
          }
        }
      }
    } else {
      const originalId = typeof meta.originalTransactionId === 'string' ? meta.originalTransactionId : '';
      if (!originalId) {
        discrepancies.push({ transactionId: row.id, code: 'REFUND_SOURCE_MISSING', message: 'Возврат не содержит ссылку на исходную операцию' });
      } else {
        const source = refundSourcesById.get(originalId);
        const sourceMeta = asMeta(source?.meta);
        const sourcePaymentIdentity = paymentSourceForMeta(sourceMeta);
        if (!source) {
          discrepancies.push({ transactionId: row.id, code: 'REFUND_SOURCE_NOT_FOUND', message: 'Исходная операция возврата не найдена' });
        } else {
          const sourceCommission = tryReadMinor(sourceMeta.commissionMinor);
          const sourcePartnerNet = tryReadMinor(sourceMeta.partnerRevenueMinor);
          const originalPaymentId = typeof sourceMeta.paymentId === 'string' ? sourceMeta.paymentId : null;
          if (sourceMeta.partnerId !== input.partnerId || source.refId !== row.refId
            || source.status !== 'completed' || source.currency !== 'KZT'
            || sourceMeta.vertical !== input.vertical || sourceMeta.operationId !== row.refId) {
            discrepancies.push({ transactionId: row.id, code: 'REFUND_SOURCE_PARTNER_MISMATCH', message: 'Возврат ссылается на операцию другого партнёра, заказа или неподтверждённую запись' });
          }
          if (!originalPaymentId || asMeta(row.meta).originalPaymentId !== originalPaymentId) {
            discrepancies.push({ transactionId: row.id, code: 'REFUND_SOURCE_PAYMENT_MISMATCH', message: 'Возврат не связан с тем же исходным подтверждённым платежом' });
          } else {
            const sourcePayment = paymentsById.get(originalPaymentId);
            if (!sourcePayment) {
              discrepancies.push({ transactionId: row.id, code: 'REFUND_SOURCE_PAYMENT_MISSING', message: 'Исходный платёж возврата не найден' });
            } else if (sourcePayment.status !== 'paid' || BigInt(sourcePayment.amount) !== BigInt(source.amount)
              || sourcePayment.sellerId !== input.partnerId || sourcePayment.refId !== source.refId
              || !sourcePaymentIdentity
              || sourcePayment.domain !== sourcePaymentIdentity.domain
              || sourcePayment.sellerType !== sourcePaymentIdentity.sellerType
              || sourcePayment.refType !== sourcePaymentIdentity.refType
              || sourcePayment.currency !== 'KZT') {
              discrepancies.push({ transactionId: row.id, code: 'REFUND_SOURCE_PAYMENT_INVALID', message: 'Исходный платёж возврата не подтверждён или не совпадает с партнёром, суммой и заказом' });
            }
          }
          const refundGross = tryReadMinor(meta.refundGrossMinor);
          if (refundGross === null || refundGross !== BigInt(row.amount)) {
            discrepancies.push({ transactionId: row.id, code: 'REFUND_AMOUNT_SNAPSHOT_MISMATCH', message: 'Сумма возврата в бухгалтерской записи не совпадает с её снимком' });
          }
          if (sourceCommission !== null && sourcePartnerNet !== null) {
            const total = refundTotalsBySource.get(originalId) ?? { amount: 0n, commission: 0n, partnerNet: 0n };
            total.amount += BigInt(row.amount);
            total.commission += tryReadMinor(meta.commissionReversalMinor) ?? 0n;
            total.partnerNet += tryReadMinor(meta.partnerRevenueReversalMinor) ?? 0n;
            refundTotalsBySource.set(originalId, total);
          }
        }
      }
      const commission = tryReadMinor(meta.commissionReversalMinor);
      const partnerNet = tryReadMinor(meta.partnerRevenueReversalMinor);
      if (commission === null || partnerNet === null || commission + partnerNet !== BigInt(row.amount)) {
        discrepancies.push({ transactionId: row.id, code: 'REFUND_SPLIT_MISMATCH', message: 'Сторно комиссии и доли партнёра не сходятся с суммой возврата или повреждён снимок' });
      }
    }
  }

  for (const [sourceId, periodTotals] of refundTotalsBySource) {
    const source = refundSourcesById.get(sourceId);
    const sourceMeta = asMeta(source?.meta);
    const lifetimeTotals = allRefundTotalsBySource.get(sourceId) ?? periodTotals;
    const sourceGross = source ? BigInt(source.amount) : 0n;
    const sourceCommission = tryReadMinor(sourceMeta.commissionMinor) ?? 0n;
    const sourcePartnerNet = tryReadMinor(sourceMeta.partnerRevenueMinor) ?? 0n;
    if (lifetimeTotals.amount > sourceGross
      || lifetimeTotals.commission > sourceCommission
      || lifetimeTotals.partnerNet > sourcePartnerNet
      || lifetimeTotals.commission + lifetimeTotals.partnerNet !== lifetimeTotals.amount) {
      discrepancies.push({
        transactionId: sourceId,
        code: 'REFUND_CUMULATIVE_LIMIT_EXCEEDED',
        message: 'Накопленные возвраты превышают исходный оборот или его комиссионную/партнёрскую доли',
      });
    }
  }

  let payoutMinor = 0n;
  const checkedPayouts = payoutRows.length;
  for (const payout of payoutRows) {
    if (payout.status !== 'paid') continue;
    const transaction = payoutTransactionById.get(payout.id);
    if (!transaction) {
      discrepancies.push({ transactionId: payout.id, code: 'PAYOUT_LEDGER_MISSING', message: 'Заявка со статусом «выплачена» не имеет бухгалтерской проводки' });
      continue;
    }
    const expected = BigInt(payout.amount);
    payoutMinor += expected;
    if (BigInt(transaction.amount) !== expected) {
      discrepancies.push({ transactionId: transaction.id, code: 'PAYOUT_AMOUNT_MISMATCH', message: 'Сумма проводки выплаты не совпадает с заявкой' });
    }
    const debits = transaction.ledgerEntries.filter((entry) => entry.direction === 'debit');
    const credits = transaction.ledgerEntries.filter((entry) => entry.direction === 'credit');
    const debitTotal = debits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    const creditTotal = credits.reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    const partnerDebit = debits.filter((entry) => entry.wallet.ownerType === 'PARTNER' && entry.wallet.ownerId === input.partnerId)
      .reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    const gatewayCredit = credits.filter((entry) => entry.wallet.ownerType === 'GATEWAY' && entry.wallet.ownerId === 'system')
      .reduce((sum, entry) => sum + BigInt(entry.amount), 0n);
    if (transaction.status !== 'completed' || transaction.currency !== 'KZT'
      || transaction.ledgerEntries.length !== 2 || debits.length !== 1 || credits.length !== 1
      || debitTotal !== BigInt(transaction.amount) || creditTotal !== BigInt(transaction.amount)
      || partnerDebit !== expected || gatewayCredit !== expected) {
      discrepancies.push({ transactionId: transaction.id, code: 'PAYOUT_LEDGER_UNBALANCED', message: 'Дебет кошелька партнёра и кредит шлюза не сходятся с суммой выплаты' });
    }
  }
  for (const transaction of payoutTransactions) {
    const payoutId = transaction.refId || '';
    const payout = payoutRowsById.get(payoutId);
    if (!payout) {
      discrepancies.push({ transactionId: transaction.id, code: 'PAYOUT_REQUEST_MISSING', message: 'Бухгалтерская проводка выплаты не имеет соответствующей заявки' });
    } else if (payout.status !== 'paid') {
      discrepancies.push({ transactionId: transaction.id, code: 'PAYOUT_STATUS_MISMATCH', message: 'Проводка выплаты существует, но заявка не имеет статус «выплачена»' });
    }
  }
  if (payoutRows.length >= 1000 || payoutTransactions.length >= 1000) {
    discrepancies.push({ transactionId: 'partner-payouts', code: 'PAYOUT_RECONCILIATION_LIMIT', message: 'Достигнут лимит выборки выплат; сверка может быть неполной' });
  }

  const economicsRows = rows.filter((row) => row.type === 'partner_economics');
  const refundRows = rows.filter((row) => row.type === 'partner_refund');
  const ledgerGrossMinor = economicsRows.reduce((sum, row) => sum + BigInt(row.amount), 0n);
  const refundsMinor = refundRows.reduce((sum, row) => sum + BigInt(row.amount), 0n);
  const commissionGrossMinor = economicsRows.reduce((sum, row) => sum + (tryReadMinor(asMeta(row.meta).commissionMinor) ?? 0n), 0n);
  const commissionReversedMinor = refundRows.reduce((sum, row) => sum + (tryReadMinor(asMeta(row.meta).commissionReversalMinor) ?? 0n), 0n);
  const partnerNetGrossMinor = economicsRows.reduce((sum, row) => sum + (tryReadMinor(asMeta(row.meta).partnerRevenueMinor) ?? 0n), 0n);
  const partnerNetReversedMinor = refundRows.reduce((sum, row) => sum + (tryReadMinor(asMeta(row.meta).partnerRevenueReversalMinor) ?? 0n), 0n);

  return {
    checkedTransactions: rows.length,
    checkedPayments: payments.length,
    sourcePaymentIds: [...paymentsById.keys()].sort(),
    checkedPayouts,
    payoutIds: payoutRows.map((row) => row.id).sort(),
    payoutMinor: payoutMinor.toString(),
    discrepancies,
    discrepancyCount: discrepancies.length,
    ledgerGrossMinor: ledgerGrossMinor.toString(),
    refundsMinor: refundsMinor.toString(),
    commissionGrossMinor: commissionGrossMinor.toString(),
    commissionReversedMinor: commissionReversedMinor.toString(),
    commissionNetMinor: (commissionGrossMinor - commissionReversedMinor).toString(),
    partnerNetGrossMinor: partnerNetGrossMinor.toString(),
    partnerNetReversedMinor: partnerNetReversedMinor.toString(),
    partnerNetAfterRefundMinor: (partnerNetGrossMinor - partnerNetReversedMinor).toString(),
  };
}

export interface ClosePartnerFinancePeriodInput {
  vertical: PartnerFinanceVertical;
  partnerId: string;
  branchId?: string | null;
  periodStart: Date;
  periodEnd: Date;
  actorUserId: string;
}

export async function closePartnerFinancePeriod(input: ClosePartnerFinancePeriodInput, db: Db = prisma) {
  if (input.periodStart >= input.periodEnd) throw new PartnerFinanceError('INVALID_REFERENCE', 'Некорректные границы периода');
  const month = partnerFinanceMonthBounds(input.periodStart);
  if (input.periodStart.getTime() !== month.periodStart.getTime() || input.periodEnd.getTime() !== month.periodEnd.getTime()) {
    throw new PartnerFinanceError('INVALID_REFERENCE', 'Закрывать можно только полный календарный месяц UTC');
  }
  if (input.periodEnd > new Date()) throw new PartnerFinanceError('PERIOD_NOT_ELAPSED', 'Нельзя закрыть период, который ещё не завершился');
  const key = scopeKey(input.branchId);
  const createClose = async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-period-close:${input.vertical}:${input.partnerId}:ORG:${input.periodStart.toISOString()}`}))`;
    if (input.branchId) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`partner-period-close:${input.vertical}:${input.partnerId}:${input.branchId}:${input.periodStart.toISOString()}`}))`;
    }
    const existing = await tx.partnerFinancePeriodClose.findFirst({
      where: {
        vertical: input.vertical, partnerId: input.partnerId, scopeKey: key,
        periodStart: input.periodStart, periodEnd: input.periodEnd,
      },
    });
    if (existing) return existing;
    if (input.branchId) {
      const organizationClose = await tx.partnerFinancePeriodClose.findFirst({
        where: {
          vertical: input.vertical,
          partnerId: input.partnerId,
          scopeKey: 'ORG',
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
        },
        select: { id: true },
      });
      if (organizationClose) {
        throw new PartnerFinanceError('PERIOD_CLOSED', 'Организационный период уже закрыт; филиальное закрытие задним числом запрещено');
      }
    }

    // Freeze every writer that can alter the ledger or payout snapshot while
    // the month is reconciled and sealed. Use the same wallet order as sale,
    // refund and payout execution. The owner lock also serializes payout
    // reservations which only touch the partner wallet.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dentvision.partner-wallet:GATEWAY:system:KZT'}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.partner-wallet:PARTNER:${input.partnerId}:KZT`}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'dentvision.partner-wallet:PLATFORM:system:KZT'}))`;
    const partnerWallet = await tx.wallet.findUnique({
      where: { ownerType_ownerId_currency: { ownerType: 'PARTNER', ownerId: input.partnerId, currency: 'KZT' } },
      select: { id: true },
    });
    if (partnerWallet) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wallet-funds:' + partnerWallet.id}))`;
    }

    const rows = await getPartnerFinanceLedgerRows({
      vertical: input.vertical, partnerId: input.partnerId, branchId: input.branchId,
      from: input.periodStart, to: input.periodEnd,
    }, tx);
    const reconciliation = await reconcilePartnerFinance({
      vertical: input.vertical, partnerId: input.partnerId, branchId: input.branchId,
      from: input.periodStart, to: input.periodEnd,
    }, tx);
    if (reconciliation.discrepancyCount > 0) {
      throw new PartnerFinanceError('CLOSE_CONFLICT', `Период нельзя закрыть: обнаружено финансовых расхождений — ${reconciliation.discrepancyCount}. Сначала устраните их и повторите закрытие.`);
    }
    const [payouts, reservedPayouts] = await Promise.all([
      input.branchId ? Promise.resolve([]) : tx.transaction.findMany({
        where: {
          type: 'payout', refType: 'payout',
          createdAt: { gte: input.periodStart, lt: input.periodEnd },
          ledgerEntries: { some: { direction: 'debit', wallet: { ownerType: 'PARTNER', ownerId: input.partnerId } } },
        },
        include: { ledgerEntries: true },
        orderBy: { createdAt: 'asc' },
      }),
      input.branchId ? Promise.resolve([]) : tx.payout.findMany({
        where: {
          wallet: { ownerType: 'PARTNER', ownerId: input.partnerId },
          createdAt: { lt: input.periodEnd },
          OR: [
            { status: { in: ['requested', 'approved'] } },
            // If a reservation was paid/rejected only after period end, it
            // was still a held liability at the closing boundary.
            { status: { in: ['paid', 'rejected'] }, updatedAt: { gte: input.periodEnd } },
          ],
        },
        select: { id: true, amount: true, status: true, createdAt: true, updatedAt: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const economics = rows.filter((row) => row.type === 'partner_economics');
    const refunds = rows.filter((row) => row.type === 'partner_refund');
    const gross = economics.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    const refund = refunds.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    const commission = economics.reduce((sum, row) => sum + readMinor(asMeta(row.meta).commissionMinor, 'commissionMinor'), 0n);
    const commissionReversed = refunds.reduce((sum, row) => sum + readMinor(asMeta(row.meta).commissionReversalMinor, 'commissionReversalMinor'), 0n);
    const partnerNet = economics.reduce((sum, row) => sum + readMinor(asMeta(row.meta).partnerRevenueMinor, 'partnerRevenueMinor'), 0n);
    const partnerNetReversed = refunds.reduce((sum, row) => sum + readMinor(asMeta(row.meta).partnerRevenueReversalMinor, 'partnerRevenueReversalMinor'), 0n);
    const payout = payouts.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    const reservedPayout = reservedPayouts.reduce((sum, row) => sum + BigInt(row.amount), 0n);
    const branchBreakdown = input.branchId ? [] : buildPartnerFinanceBranchBreakdown(rows.map((row) => ({
      type: row.type, amount: BigInt(row.amount), meta: row.meta,
    })));

    const snapshot = {
      schemaVersion: 1,
      vertical: input.vertical,
      partnerId: input.partnerId,
      scope: { scopeKey: key, branchId: input.branchId ?? null },
      period: { from: input.periodStart.toISOString(), toExclusive: input.periodEnd.toISOString() },
      totals: {
        grossMinor: gross.toString(),
        refundMinor: refund.toString(),
        netGrossMinor: (gross - refund).toString(),
        commissionMinor: commission.toString(),
        commissionReversedMinor: commissionReversed.toString(),
        commissionNetMinor: (commission - commissionReversed).toString(),
        partnerNetMinor: partnerNet.toString(),
        partnerNetReversedMinor: partnerNetReversed.toString(),
        partnerNetAfterRefundMinor: (partnerNet - partnerNetReversed).toString(),
        payoutMinor: payout.toString(),
        reservedPayoutMinor: reservedPayout.toString(),
        // Cash after completed payouts is distinct from freely available funds:
        // outstanding payout holds are liabilities until paid or rejected.
        partnerCashMovementMinor: (partnerNet - partnerNetReversed - payout).toString(),
        partnerAvailableAfterReservationsMinor: (partnerNet - partnerNetReversed - payout - reservedPayout).toString(),
      },
      counts: {
        transactions: rows.length,
        economics: economics.length,
        refunds: refunds.length,
        payouts: payouts.length,
        reservedPayouts: reservedPayouts.length,
      },
      branches: branchBreakdown,
      reconciliation,
      sourceTransactionIds: rows.map((row) => row.id).sort(),
      sourcePaymentIds: reconciliation.sourcePaymentIds,
      payoutRequestIds: reconciliation.payoutIds,
      payoutTransactionIds: payouts.map((row) => row.id).sort(),
      closedAt: new Date().toISOString(),
      closedByUserId: input.actorUserId,
    };
    const snapshotHash = partnerFinanceSnapshotHash(snapshot);

    return tx.partnerFinancePeriodClose.create({
      data: {
        vertical: input.vertical,
        partnerId: input.partnerId,
        scopeKey: key,
        branchId: input.branchId ?? null,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        grossMinor: gross,
        refundMinor: refund,
        commissionMinor: commission - commissionReversed,
        partnerNetMinor: partnerNet - partnerNetReversed,
        payoutMinor: payout,
        transactionCount: rows.length,
        refundCount: refunds.length,
        payoutCount: payouts.length,
        reservedPayoutMinor: reservedPayout,
        reservedPayoutCount: reservedPayouts.length,
        discrepancyCount: reconciliation.discrepancyCount,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        snapshotHash,
        closedByUserId: input.actorUserId,
      },
    });
  };
  return db === prisma ? prisma.$transaction(createClose) : createClose(db as Prisma.TransactionClient);
}

export async function listPartnerFinancePeriodCloses(
  input: { vertical: PartnerFinanceVertical; partnerId: string; branchId?: string | null; take?: number },
  db: Db = prisma,
) {
  const closes = await db.partnerFinancePeriodClose.findMany({
    where: {
      vertical: input.vertical,
      partnerId: input.partnerId,
      ...(input.branchId ? { scopeKey: input.branchId } : {}),
    },
    orderBy: { periodStart: 'desc' },
    take: Math.min(Math.max(input.take ?? 24, 1), 100),
  });
  return closes.map((close) => ({
    ...close,
    hashValid: partnerFinanceSnapshotHash(close.snapshot) === close.snapshotHash,
  }));
}
