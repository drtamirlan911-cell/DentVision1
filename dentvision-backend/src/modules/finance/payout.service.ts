/**
 * Payout requests: the part that was missing.
 *
 * A lecturer or supplier could already press "withdraw" — both workspaces
 * created a `Payout` row with `status: 'requested'`. Nothing read that table.
 * No queue, no approval, no status change, no notification, and no ledger
 * entry. The button worked; the request did not exist.
 *
 * Two things were wrong, and the second is worse than the first.
 *
 * **1. Nothing consumed the request.** Money asked for simply sat in a row.
 *
 * **2. The balance was checked but never held.** Both call sites compared
 * `wallet.balance` to the requested amount and then wrote the row without
 * debiting or reserving anything. A lecturer with 100 000 could request 100 000
 * five times: each request passed the check on its own, and the five together
 * came to five times the balance. That is not a workflow gap, it is a way to be
 * owed money that does not exist.
 *
 * So `availableBalanceMinor` — not the raw balance — is what a request is
 * checked against: the wallet minus everything already requested or approved
 * and not yet resolved.
 *
 * **The ledger stays balanced.** `finance.service.ts` records money as
 * double-entry and holds the invariant that every wallet balance summed is
 * exactly zero (`ledgerNetBalance`). A payout is the mirror of a sale: a sale
 * debits GATEWAY and credits the seller, so paying out debits the seller and
 * credits GATEWAY. Posting it any other way would break the one invariant the
 * finance module actually asserts.
 *
 * The entry is posted when a payout is marked **paid**, not when it is
 * approved: approval is a decision, payment is the money leaving. Between the
 * two the funds are held by `availableBalanceMinor`, not by a ledger entry for
 * something that has not happened.
 */

import type { Prisma, WalletOwnerType } from '@prisma/client';

import prisma from '../../lib/prisma.js';
import { getOrCreateWallet } from './finance.service.js';
import { uid } from '../../lib/helpers.js';
import { canSupplierWorkspacePermission } from '../supplier-workspace/supplierAccessPolicy.js';
import { permissionKeysBlockedBy, permissionsSatisfy } from '../../lib/permissions.js';

export const PAYOUT_STATUSES = ['requested', 'approved', 'paid', 'rejected'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/**
 * Which moves are legal.
 *
 * `paid` and `rejected` are terminal on purpose: a paid payout that can be
 * re-approved would post the ledger entry twice, and this is the only place
 * that stops it.
 */
export const PAYOUT_TRANSITIONS: Record<PayoutStatus, readonly PayoutStatus[]> = {
  requested: ['approved', 'rejected'],
  approved: ['paid', 'rejected'],
  paid: [],
  rejected: [],
};

/** Statuses that still lay claim to the money. */
export const PENDING_PAYOUT_STATUSES: readonly PayoutStatus[] = ['requested', 'approved'];

const PAYOUT_STATUS_TITLE: Record<PayoutStatus, string> = {
  requested: 'Заявка на выплату подана',
  approved: 'Заявка на выплату одобрена',
  paid: 'Выплата произведена',
  rejected: 'Заявка на выплату отклонена',
};

function payoutStatusMessage(status: PayoutStatus, amountMinor: bigint, currency: string): string {
  const amount = `${(Number(amountMinor) / 100).toLocaleString('ru-RU')} ${currency}`;
  switch (status) {
    case 'approved': return `Ваша заявка на выплату ${amount} одобрена и ожидает перечисления.`;
    case 'paid': return `Выплата ${amount} произведена.`;
    case 'rejected': return `Ваша заявка на выплату ${amount} отклонена.`;
    default: return amount;
  }
}

/**
 * Resolve payout recipients from the owner record behind the wallet. Lecturer,
 * supplier and partner wallets use different canonical owner entities; partner
 * payouts are visible only to laboratory management and finance members.
 */
async function resolvePayoutRequesterUserIds(
  ownerType: WalletOwnerType,
  ownerId: string,
  db: Db,
): Promise<string[]> {
  if (ownerType === 'LECTURER') {
    const lecturer = await db.lecturer.findUnique({ where: { id: ownerId }, select: { userId: true } });
    return lecturer ? [lecturer.userId] : [];
  }
  if (ownerType === 'SUPPLIER') {
    const members = await db.supplierMember.findMany({
      where: { supplierId: ownerId },
      select: { id: true, userId: true, role: true },
    });
    if (members.length === 0) return [];

    const organization = await db.organization.findFirst({
      where: {
        type: 'SUPPLIER_COMPANY',
        originalType: 'Supplier',
        originalId: ownerId,
        archivedAt: null,
      },
      select: { id: true },
    });

    const people = organization
      ? await db.person.findMany({
          where: {
            organizationId: organization.id,
            originalType: 'SupplierMember',
            originalId: { in: members.map((member) => member.id) },
          },
          select: { id: true, originalId: true, userId: true },
        })
      : [];

    const memberById = new Map(members.map((member) => [member.id, member]));
    const activePeople = people.filter((person) => {
      const member = memberById.get(person.originalId);
      return Boolean(member && member.userId === person.userId);
    });
    const personIds = activePeople.map((person) => person.id);
    const overrides = organization && personIds.length > 0
      ? await db.personPermissionOverride.findMany({
          where: {
            personId: { in: personIds },
            scopeType: 'organization',
            scopeId: organization.id,
            scopeKey: `organization:${organization.id}`,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          include: { permission: { select: { key: true } } },
        })
      : [];

    const overridesByPerson = new Map<string, { allowed: string[]; denied: string[] }>();
    for (const person of activePeople) {
      overridesByPerson.set(person.id, { allowed: [], denied: [] });
    }
    for (const override of overrides) {
      const key = String(override.permission?.key || '').trim();
      if (!key) continue;
      const policy = overridesByPerson.get(override.personId);
      if (!policy) continue;
      if (String(override.effect).toUpperCase() === 'ALLOW') policy.allowed.push(key);
      if (String(override.effect).toUpperCase() === 'DENY') policy.denied.push(key);
    }

    // Payout notifications include amounts and status. Treat them as finance
    // data: only active supplier members with effective billing.read receive
    // them; the same organization-scoped DENY policy used by /wallet applies.
    return members
      .filter((member) => {
        const person = activePeople.find((candidate) => candidate.originalId === member.id);
        const policy = person ? overridesByPerson.get(person.id) : undefined;
        return canSupplierWorkspacePermission(member.role, 'billing.read', policy || { allowed: [], denied: [] });
      })
      .map((member) => member.userId);
  }
  if (ownerType === 'PARTNER') {
    const [legacyLabMembers, legacyDiagnosticMembers] = await Promise.all([
      db.laboratoryMember.findMany({
        where: {
          labId: ownerId,
          role: { in: ['owner', 'admin', 'manager', 'director', 'lab_manager', 'lab_finance', 'finance', 'accountant'] },
        },
        select: { userId: true },
      }),
      db.diagnosticCenterMember.findMany({
        where: {
          centerId: ownerId,
          role: { in: ['owner', 'admin', 'manager', 'director', 'finance', 'accountant'] },
        },
        select: { userId: true },
      }),
    ]);

    // New partner workspaces use organization-scoped PersonRole as the
    // authority. Resolve finance/management recipients through that contract
    // as well as legacy member tables during migration.
    const organization = await db.organization.findFirst({
      where: { originalType: { in: ['Laboratory', 'DiagnosticCenter'] }, originalId: ownerId },
      select: { id: true },
    });
    const canonicalRoles = new Set([
      'diagnostic_owner', 'diagnostic_admin', 'diagnostic_manager', 'diagnostic_finance', 'diagnostic_reception',
      'medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager', 'medical_lab_reception', 'medical_lab_finance',
      'dental_lab_owner', 'dental_lab_admin', 'dental_lab_manager', 'lab_finance',
    ]);
    const canonicalMembers = organization
      ? await db.personRole.findMany({
          where: {
            scopeType: 'organization',
            scopeId: organization.id,
            person: { organizationId: organization.id, userId: { not: null } },
          },
          select: { role: { select: { key: true } }, person: { select: { userId: true } } },
        })
      : [];
    const canonicalUserIds = canonicalMembers
      .filter((member) => canonicalRoles.has(String(member.role.key || '').trim().toLowerCase()))
      .map((member) => member.person.userId)
      .filter((userId): userId is string => Boolean(userId));
    const candidateUserIds = [...new Set(
      [...legacyLabMembers, ...legacyDiagnosticMembers].map((member) => member.userId).concat(canonicalUserIds),
    )];
    if (!organization || candidateUserIds.length === 0) return candidateUserIds;

    // Payout notifications carry money amounts. Apply a current, organization-
    // scoped DENY to legacy and canonical recipients alike so the notification
    // channel cannot bypass the billing permission enforced by /wallet.
    const people = await db.person.findMany({
      where: { organizationId: organization.id, userId: { in: candidateUserIds } },
      select: { id: true, userId: true },
    });
    if (people.length === 0) return candidateUserIds;
    const overrides = await db.personPermissionOverride.findMany({
      where: {
        personId: { in: people.map((person) => person.id) },
        scopeType: 'organization',
        scopeId: organization.id,
        scopeKey: `organization:${organization.id}`,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: { permission: { select: { key: true } } },
    });
    const overridesByPerson = new Map<string, { allowed: string[]; denied: string[] }>();
    for (const person of people) overridesByPerson.set(person.id, { allowed: [], denied: [] });
    for (const override of overrides) {
      const key = String(override.permission?.key || '').trim();
      if (!key) continue;
      const policy = overridesByPerson.get(override.personId);
      if (!policy) continue;
      if (String(override.effect).toUpperCase() === 'ALLOW') policy.allowed.push(key);
      if (String(override.effect).toUpperCase() === 'DENY') policy.denied.push(key);
    }

    const personByUserId = new Map(people.map((person) => [person.userId, person]));
    return candidateUserIds.filter((userId) => {
      const person = personByUserId.get(userId);
      // A true legacy member without a canonical Person has no scoped override
      // graph yet; preserve the existing role allow-list during migration.
      if (!person) return true;
      const policy = overridesByPerson.get(person.id);
      const effective = new Set(['billing.read']);
      for (const key of policy?.allowed || []) effective.add(key);
      for (const key of policy?.denied || []) {
        for (const blocked of permissionKeysBlockedBy(key)) effective.delete(blocked);
      }
      return permissionsSatisfy(effective, 'billing.read');
    });
  }
  return [];
}

/** Tell the person who asked for the money what happened to their request. */
async function notifyPayoutRequester(
  payout: { id: string; amount: bigint; status: PayoutStatus },
  wallet: { ownerType: WalletOwnerType; ownerId: string; currency: string },
  db: Db,
): Promise<void> {
  const userIds = await resolvePayoutRequesterUserIds(wallet.ownerType, wallet.ownerId, db);
  if (userIds.length === 0) return;
  const title = PAYOUT_STATUS_TITLE[payout.status];
  const message = payoutStatusMessage(payout.status, payout.amount, wallet.currency);
  await Promise.all(
    userIds.map((userId) =>
      db.notification.create({
        data: { id: uid(), userId, type: 'payout', title, message },
      }),
    ),
  );
}

export class PayoutError extends Error {
  constructor(
    public code: 'NOT_FOUND' | 'INSUFFICIENT_FUNDS' | 'BAD_TRANSITION' | 'INVALID_AMOUNT' | 'INVALID_REFERENCE' | 'IDEMPOTENCY_CONFLICT',
    message: string,
  ) {
    super(message);
    this.name = 'PayoutError';
  }
}

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * What this wallet may still ask for:
 * - subtract pending payout holds;
 * - subtract partner-economics credits for direct collections already received by
 *   the partner, because those funds are not held by DentVision;
 * - retain gateway-backed partner proceeds proven by paymentId or a legacy paid
 *   Payment reference.
 *
 * Checking the raw balance alone lets mirrored partner revenue be withdrawn twice.
 */
export async function availableBalanceMinor(walletId: string, db: Db = prisma): Promise<bigint> {
  const [wallet, pending] = await Promise.all([
    db.wallet.findUnique({ where: { id: walletId }, select: { balance: true, ownerType: true } }),
    db.payout.findMany({
      where: { walletId, status: { in: [...PENDING_PAYOUT_STATUSES] } },
      select: { amount: true },
    }),
  ]);
  if (!wallet) return 0n;
  const held = pending.reduce((sum, p) => sum + p.amount, 0n);

  // Diagnostic and medical-lab referrals are collected directly by the partner.
  // Their partner_economics wallet credit is an analytics mirror of partner net,
  // not cash held by DentVision and therefore not money the platform can pay out.
  // Exclude only this non-cash credit; genuine Marketplace / platform-collected
  // sale proceeds remain withdrawable under the normal payout rules.
  let externallyCollectedPartnerRevenue = 0n;
  if (wallet.ownerType === 'PARTNER') {
    const mirroredCredits = await db.ledgerEntry.findMany({
      where: { walletId, direction: 'credit', transaction: { type: 'partner_economics' } },
      select: { amount: true, transaction: { select: { meta: true, refType: true, refId: true } } },
    });
    // Older medical-lab platform payments predate paymentId snapshots in
    // partner_economics metadata. Recover their cash-backed state from the
    // immutable Payment reference rather than freezing valid historic proceeds.
    const legacyPlatformPaymentRefs = mirroredCredits.flatMap((entry) => {
      const meta = entry.transaction?.meta as Record<string, unknown> | null;
      if (meta?.paymentId || !entry.transaction?.refId) return [];
      if (entry.transaction.refType === 'DENTAL_LAB') {
        return [{ refType: 'dental_lab_order', refId: entry.transaction.refId }];
      }
      if (entry.transaction.refType === 'MEDICAL_ANALYSIS') {
        return [{ refType: 'medical_lab_order', refId: entry.transaction.refId }];
      }
      return [];
    });
    const confirmedLegacyPayments = legacyPlatformPaymentRefs.length
      ? await db.payment.findMany({
          where: {
            status: 'paid',
            OR: legacyPlatformPaymentRefs.map((ref) => ({ refType: ref.refType, refId: ref.refId })),
          },
          select: { refType: true, refId: true },
        })
      : [];
    const confirmedLegacyPaymentKeys = new Set(
      confirmedLegacyPayments.map((payment) => `${payment.refType}:${payment.refId}`),
    );
    externallyCollectedPartnerRevenue = mirroredCredits.reduce((sum, entry) => {
      const meta = entry.transaction?.meta as Record<string, unknown> | null;
      if (meta?.paymentId) return sum;
      const refType = entry.transaction?.refType === 'DENTAL_LAB' ? 'dental_lab_order'
        : entry.transaction?.refType === 'MEDICAL_ANALYSIS' ? 'medical_lab_order'
          : null;
      const refId = entry.transaction?.refId;
      // A verified legacy platform Payment also proves that the funds are
      // held by DentVision. All other entries are direct partner collections.
      if (refType && refId && confirmedLegacyPaymentKeys.has(`${refType}:${refId}`)) return sum;
      return sum + entry.amount;
    }, 0n);
  }

  return wallet.balance - held - externallyCollectedPartnerRevenue;
}

export interface RequestPayoutInput {
  ownerType: WalletOwnerType;
  ownerId: string;
  amountMinor: bigint;
  currency?: string;
  /** Stable client key (Idempotency-Key header) for retry-safe request creation. */
  idempotencyKey?: string;
}

/**
 * File a payout request against genuinely available funds. The owner-wallet
 * lock serializes wallet initialization and monetary writers; wallet-funds
 * then serializes balance/hold calculation with refunds and payout execution.
 */
export async function requestPayout(input: RequestPayoutInput, db: Db = prisma) {
  if (input.amountMinor <= 0n) {
    throw new PayoutError('INVALID_AMOUNT', 'Сумма выплаты должна быть больше нуля');
  }
  const currency = input.currency || 'KZT';
  const idempotencyKey = input.idempotencyKey?.trim();
  if (input.idempotencyKey !== undefined
    && (!idempotencyKey || idempotencyKey.length < 12 || idempotencyKey.length > 120)) {
    throw new PayoutError('INVALID_REFERENCE', 'Ключ идемпотентности должен содержать от 12 до 120 символов');
  }

  const createRequest = async (tx: Prisma.TransactionClient) => {
    if (idempotencyKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'payout-request:' + idempotencyKey}))`;
      const existing = await tx.payout.findUnique({
        where: { requestKey: idempotencyKey },
        include: { wallet: { select: { ownerType: true, ownerId: true, currency: true } } },
      });
      if (existing) {
        const sameRequest = existing.wallet.ownerType === input.ownerType
          && existing.wallet.ownerId === input.ownerId
          && existing.wallet.currency === currency
          && existing.amount === input.amountMinor;
        if (!sameRequest) {
          throw new PayoutError('IDEMPOTENCY_CONFLICT', 'Ключ идемпотентности уже использован для другой выплаты');
        }
        return existing;
      }
    }

    // Use the same owner lock as partner-economics and refund postings. It
    // protects the read→create wallet path when the first payout arrives.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.partner-wallet:${input.ownerType}:${input.ownerId}:${currency}`}))`;
    const wallet = await getOrCreateWallet(input.ownerType, input.ownerId, currency, tx);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wallet-funds:' + wallet.id}))`;
    const available = await availableBalanceMinor(wallet.id, tx);
    if (available < input.amountMinor) {
      throw new PayoutError(
        'INSUFFICIENT_FUNDS',
        'Недостаточно средств с учётом уже поданных заявок',
      );
    }
    return tx.payout.create({
      data: {
        walletId: wallet.id,
        amount: input.amountMinor,
        status: 'requested',
        ...(idempotencyKey ? { requestKey: idempotencyKey } : {}),
      },
    });
  };

  return db === prisma
    ? prisma.$transaction(createRequest)
    : createRequest(db as Prisma.TransactionClient);
}

export interface PayoutFilters {
  status?: PayoutStatus;
  ownerType?: WalletOwnerType;
  ownerId?: string;
  take?: number;
}

/** The queue somebody actually looks at — the read that did not exist. */
export async function listPayouts(filters: PayoutFilters = {}) {
  const where: Prisma.PayoutWhereInput = {};
  if (filters.status) where.status = filters.status;
  if (filters.ownerType || filters.ownerId) {
    where.wallet = {
      ...(filters.ownerType ? { ownerType: filters.ownerType } : {}),
      ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
    };
  }
  return prisma.payout.findMany({
    where,
    include: { wallet: { select: { ownerType: true, ownerId: true, currency: true, balance: true } } },
    orderBy: { createdAt: 'desc' },
    take: Math.min(filters.take ?? 100, 500),
  });
}

/**
 * Move a payout along, posting the ledger entry when — and only when — the
 * money actually leaves.
 *
 * The whole state machine lives here rather than in the routes, so a second
 * caller cannot invent a transition the first one forbids.
 */
export async function transitionPayout(
  payoutId: string,
  next: PayoutStatus,
  opts: {
    actorUserId?: string | null;
    /** Called in the same DB transaction as the status and ledger transition. */
    onTransition?: (tx: Prisma.TransactionClient) => Promise<void>;
  } = {},
) {
  return prisma.$transaction(async (tx) => {
    // Serialize every transition for this payout. Without a transaction-scoped
    // lock, two workers can both read "approved" and both post the payout ledger
    // entry before either updates the status to "paid".
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'payout-transition:' + payoutId}))`;

    const payout = await tx.payout.findUnique({
      where: { id: payoutId },
      include: { wallet: true },
    });
    if (!payout) throw new PayoutError('NOT_FOUND', 'Заявка на выплату не найдена');

    const current = payout.status as PayoutStatus;
    const allowed = PAYOUT_TRANSITIONS[current] ?? [];
    if (!allowed.includes(next)) {
      throw new PayoutError(
        'BAD_TRANSITION',
        `Нельзя перевести заявку из «${current}» в «${next}»`,
      );
    }

    if (next === 'paid') {
      // Every writer uses one global order: GATEWAY → owner → PLATFORM →
      // wallet-funds. Refunds use this same sequence. Taking wallet-funds
      // before wallet-owner locks would deadlock against a refund that already
      // holds the GATEWAY lock and is waiting for wallet-funds.
      const currency = payout.wallet.currency;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.partner-wallet:GATEWAY:system:${currency}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.partner-wallet:${payout.wallet.ownerType}:${payout.wallet.ownerId}:${currency}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`dentvision.partner-wallet:PLATFORM:system:${currency}`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wallet-funds:' + payout.walletId}))`;
      const debited = await tx.wallet.updateMany({
        where: { id: payout.walletId, balance: { gte: payout.amount } },
        data: { balance: { decrement: payout.amount } },
      });
      if (debited.count !== 1) {
        throw new PayoutError('INSUFFICIENT_FUNDS', 'На кошельке недостаточно средств для выплаты');
      }

      const gateway = await getOrCreateWallet('GATEWAY', 'system', payout.wallet.currency, tx);

      // The mirror of a sale: a sale debits GATEWAY and credits the seller, so
      // a payout debits the seller and credits GATEWAY. The wallet debit and
      // the double-entry ledger write are one DB transaction.
      await tx.transaction.create({
        data: {
          type: 'payout',
          status: 'completed',
          amount: payout.amount,
          currency: payout.wallet.currency,
          refType: 'payout',
          refId: payout.id,
          meta: { actorUserId: opts.actorUserId ?? null } as Prisma.InputJsonValue,
          ledgerEntries: {
            create: [
              { walletId: payout.walletId, direction: 'debit', amount: payout.amount },
              { walletId: gateway.id, direction: 'credit', amount: payout.amount },
            ],
          },
        },
      });
      await tx.wallet.update({
        where: { id: gateway.id },
        data: { balance: { increment: payout.amount } },
      });
    }

    const updated = await tx.payout.update({ where: { id: payoutId }, data: { status: next } });
    // Audit the status decision before commit so a failed audit rolls back the
    // wallet debit, balanced ledger entries, status change and notification.
    await opts.onTransition?.(tx);
    // Amount comes from the row fetched before the update, not from what
    // `.update()` returns — that call's `data` only carries `{ status }`.
    await notifyPayoutRequester(
      { id: payout.id, amount: payout.amount, status: next },
      { ownerType: payout.wallet.ownerType, ownerId: payout.wallet.ownerId, currency: payout.wallet.currency },
      tx,
    );
    return updated;
  });
}
