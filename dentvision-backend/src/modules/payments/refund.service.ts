import prisma from '../../lib/prisma.js';
import type { Prisma } from '@prisma/client';

export class PaymentRefundError extends Error {
  constructor(
    public code: 'NOT_FOUND' | 'FORBIDDEN' | 'INVALID_AMOUNT' | 'IDEMPOTENCY_REQUIRED' | 'IDEMPOTENCY_CONFLICT' | 'NOT_REFUNDABLE' | 'ALREADY_REFUNDED' | 'INSUFFICIENT_FUNDS',
    message: string,
  ) {
    super(message);
    this.name = 'PaymentRefundError';
  }
}

type PaymentForRefund = {
  id: string;
  amount: bigint;
  status: string;
  currency: string;
  refType: string | null;
  refId: string | null;
  domain: string | null;
  meta: unknown;
};

function refundKey(meta: unknown): string | null {
  const value = (meta && typeof meta === 'object' ? meta : {}) as Record<string, unknown>;
  return typeof value.refundKey === 'string' ? value.refundKey : null;
}

export async function refundPayment(
  paymentId: string,
  amountMinor: bigint | null,
  idempotencyKey: string,
  reason: string | undefined,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  if (!idempotencyKey.trim()) throw new PaymentRefundError('IDEMPOTENCY_REQUIRED', 'Idempotency-Key обязателен');

  const run = async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'payment-refund:' + paymentId}))`;

    const payment = await tx.payment.findUnique({ where: { id: paymentId } }) as PaymentForRefund | null;
    if (!payment) throw new PaymentRefundError('NOT_FOUND', 'Платёж не найден');
    if (payment.status !== 'paid' && payment.status !== 'refunded') {
      throw new PaymentRefundError('NOT_REFUNDABLE', 'Возврат возможен только для оплаченного платежа');
    }

    const previous = await tx.transaction.findMany({
      where: { type: 'refund', refType: 'payment', refId: paymentId },
      select: { id: true, amount: true, meta: true },
      orderBy: { createdAt: 'asc' },
    });
    const duplicate = previous.find((row) => refundKey(row.meta) === idempotencyKey);
    if (duplicate) {
      if (payment.refType === 'order' || payment.refType === 'shop_order') {
        const duplicateMeta = duplicate.meta && typeof duplicate.meta === 'object' && !Array.isArray(duplicate.meta)
          ? duplicate.meta as Record<string, unknown>
          : {};
        const refundedBeforeRaw = duplicateMeta.refundedBefore;
        const refundedBefore = typeof refundedBeforeRaw === 'string' && /^[0-9]+$/.test(refundedBeforeRaw)
          ? BigInt(refundedBeforeRaw)
          : 0n;
        // A null amount means "refund the remaining balance". Reconstruct the
        // original remaining amount from the committed snapshot, not today's
        // remaining balance, so exact retries remain stable after later refunds.
        const expectedAmount = amountMinor ?? (payment.amount - refundedBefore);
        const expectedReason = reason || null;
        const committedReason = typeof duplicateMeta.reason === 'string' ? duplicateMeta.reason : null;
        if (duplicate.amount !== expectedAmount || committedReason !== expectedReason) {
          throw new PaymentRefundError(
            'IDEMPOTENCY_CONFLICT',
            'Idempotency-Key уже использован с другой суммой или причиной возврата',
          );
        }
      }
      const updated = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      return { payment: updated, refund: duplicate, alreadyProcessed: true };
    }

    // Preserve exact retries of previously committed refunds. Any new key
    // for a Marketplace order still fails closed until platform adjudication
    // supplies concrete returned-line and supplier allocations.
    if (payment.refType === 'order' || payment.refType === 'shop_order') {
      throw new PaymentRefundError(
        'NOT_REFUNDABLE',
        'Возврат Marketplace-заказа требует утверждённого построчного решения платформы',
      );
    }

    const refunded = previous.reduce((sum, row) => sum + row.amount, 0n);
    const remaining = payment.amount - refunded;
    if (remaining <= 0n) throw new PaymentRefundError('ALREADY_REFUNDED', 'Платёж уже возвращён полностью');

    const requested = amountMinor ?? remaining;
    if (requested <= 0n || requested > remaining) {
      throw new PaymentRefundError('INVALID_AMOUNT', 'Сумма возврата превышает невозвращённый остаток');
    }

    // Academy purchases are one indivisible course entitlement. Resolve the
    // exact enrollment linked by the server-owned payment snapshot before
    // touching any Finance Core wallet; partial refunds need an explicit
    // academic/commercial policy and are therefore rejected here.
    let academyEnrollment: { id: string; userId: string; courseId: string; paidAmountMinor: bigint | null; accessStatus: string; completed: boolean } | null = null;
    if (payment.refType === 'enrollment') {
      const paymentMeta = payment.meta && typeof payment.meta === 'object' && !Array.isArray(payment.meta)
        ? payment.meta as Record<string, unknown>
        : {};
      const payerId = typeof paymentMeta.userId === 'string' ? paymentMeta.userId : '';
      if (payment.domain !== 'school' || !payment.refId || !payerId) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Платёж курса не содержит канонической связи с учащимся и курсом');
      }
      academyEnrollment = await tx.schoolEnrollment.findFirst({
        where: { paymentId: payment.id, userId: payerId, courseId: payment.refId },
        select: { id: true, userId: true, courseId: true, paidAmountMinor: true, accessStatus: true, completed: true },
      });
      if (!academyEnrollment || academyEnrollment.paidAmountMinor !== payment.amount) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Зачисление не связано с исходным платёжным снимком курса');
      }
      if (academyEnrollment.completed) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Возврат завершённого курса требует отдельной академической и сертификатной процедуры');
      }
      if (requested !== remaining) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Для покупки курса поддерживается только полный возврат; частичный возврат без изменения учебного права не разрешён');
      }
    }

    // Academy cashback is earned against the exact enrollment. Reverse it in
    // this same transaction as the course refund so the refund, entitlement
    // revocation and loyalty-wallet clawback cannot diverge.
    const academyCashbackRows = academyEnrollment && requested === remaining
      ? await tx.dentCashLedger.findMany({
          where: {
            userId: academyEnrollment.userId,
            refType: 'enrollment',
            refId: academyEnrollment.id,
            type: 'earn',
            status: { in: ['pending', 'available', 'spent'] },
          },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const academyCashbackWallets = new Map<string, { userWalletId: string; funderWalletId: string; currency: string }>();
    for (const cashback of academyCashbackRows) {
      if (cashback.status !== 'available') continue;
      const funderType = cashback.sellerType;
      if (funderType !== 'ACADEMY' && funderType !== 'LECTURER' && funderType !== 'PLATFORM') {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Источник начисления Academy DentCash не распознан; требуется финансовая сверка');
      }
      const funderId = cashback.sellerId || (funderType === 'PLATFORM' ? 'system' : '');
      if (!funderId) throw new PaymentRefundError('NOT_REFUNDABLE', 'Для источника Academy DentCash не указан владелец кошелька');
      const currency = String(cashback.currency || payment.currency || 'KZT');
      const [userWallet, funderWallet] = await Promise.all([
        tx.wallet.findUnique({
          where: { ownerType_ownerId_currency: { ownerType: 'USER', ownerId: cashback.userId, currency } },
          select: { id: true },
        }),
        tx.wallet.findUnique({
          where: { ownerType_ownerId_currency: { ownerType: funderType, ownerId: funderId, currency } },
          select: { id: true },
        }),
      ]);
      if (!userWallet || !funderWallet || userWallet.id === funderWallet.id) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Кошельки начисления Academy DentCash не совпадают с исходной операцией');
      }
      academyCashbackWallets.set(cashback.id, {
        userWalletId: userWallet.id,
        funderWalletId: funderWallet.id,
        currency,
      });
    }

    const originals = payment.refType === 'enrollment' && academyEnrollment
      ? await tx.transaction.findMany({
          where: { type: 'sale', refType: 'enrollment', refId: academyEnrollment.id },
          include: { ledgerEntries: true },
          orderBy: { createdAt: 'asc' },
        })
      : payment.refType === 'order' && payment.refId
      ? await tx.transaction.findMany({
          where: { type: 'sale', refType: 'order', refId: payment.refId },
          include: { ledgerEntries: true },
          orderBy: { createdAt: 'asc' },
        })
      : payment.refType === 'dental_lab_order' && payment.refId
        ? await tx.transaction.findMany({
            where: { type: 'partner_economics', refType: 'DENTAL_LAB', refId: payment.refId },
            include: { ledgerEntries: true },
            orderBy: { createdAt: 'asc' },
          })
        : payment.refType === 'medical_lab_order' && payment.refId
          ? await tx.transaction.findMany({
              // Medical analysis settlement is recognized only in Finance Core
              // after the confirmed payment. Refund the exact immutable ledger
              // operation for this medical-lab order, not its mutable test list.
              where: { type: 'partner_economics', refType: 'MEDICAL_ANALYSIS', refId: payment.refId },
              include: { ledgerEntries: true },
              orderBy: { createdAt: 'asc' },
            })
          : payment.refType === 'diagnostic_booking' && payment.refId
            ? await tx.transaction.findMany({
                // Direct diagnostic bookings settle only against the immutable
                // booking-price snapshot and the DIAGNOSTIC_3D partner ledger.
                where: { type: 'partner_economics', refType: 'DIAGNOSTIC_3D', refId: payment.refId },
                include: { ledgerEntries: true },
                orderBy: { createdAt: 'asc' },
              })
            : payment.refType === 'sale'
          ? await tx.transaction.findMany({
              where: { type: 'sale', refType: 'payment', refId: payment.id },
              include: { ledgerEntries: true },
              orderBy: { createdAt: 'asc' },
            })
          : [];

    const financialTotal = originals.reduce((sum, row) => sum + row.amount, 0n);
    const financialRemaining = financialTotal - refunded;
    if (academyEnrollment && financialTotal !== payment.amount) {
      throw new PaymentRefundError('NOT_REFUNDABLE', 'Двойная запись курса не совпадает с исходной суммой оплаты; требуется финансовая сверка');
    }
    if (!originals.length || financialTotal <= 0n) {
      throw new PaymentRefundError(
        'NOT_REFUNDABLE',
        'Для этого платежа нет связанной двойной записи Finance Core; автоматический возврат не выполняется',
      );
    }
    if (requested > financialRemaining) {
      throw new PaymentRefundError(
        'NOT_REFUNDABLE',
        'Сумма возврата превышает сумму, отражённую в Finance Core',
      );
    }

    // An order can have more than one supplier sale transaction. Allocate the
    // requested refund across all of them in creation order, then reverse every
    // affected ledger entry. This prevents a multi-supplier order from refunding
    // only the first seller/platform split.
    let left = requested;
    const rawRefundEntries: Array<{ walletId: string; direction: string; amount: bigint }> = [];
    for (const original of originals) {
      if (left <= 0n) break;
      const allocation = left < original.amount ? left : original.amount;
      if (allocation <= 0n) continue;
      const entries = original.ledgerEntries;
      if (!entries.length) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'У исходной операции отсутствуют ledger entries');
      }

      const mapped = entries.map((entry) => ({
        walletId: entry.walletId,
        direction: entry.direction === 'debit' ? 'credit' : 'debit',
        amount: (entry.amount * allocation) / original.amount,
      }));
      for (const direction of ['debit', 'credit'] as const) {
        const directionEntries = mapped.filter((entry) => entry.direction === direction);
        const directionTotal = directionEntries.reduce((sum, entry) => sum + entry.amount, 0n);
        const adjustment = allocation - directionTotal;
        const lastPositive = [...mapped].reverse().findIndex((entry) => entry.direction === direction && entry.amount > 0n);
        if (lastPositive < 0 || adjustment < 0n) {
          throw new PaymentRefundError('INVALID_AMOUNT', 'Сумма возврата не может быть пропорционально отражена в исходном ledger');
        }
        mapped[mapped.length - 1 - lastPositive].amount += adjustment;
      }
      rawRefundEntries.push(...mapped.filter((entry) => entry.amount > 0n));
      left -= allocation;
    }

    if (left !== 0n) {
      throw new PaymentRefundError('NOT_REFUNDABLE', 'Не удалось распределить возврат по финансовым операциям');
    }

    const combined = new Map<string, { walletId: string; direction: string; amount: bigint }>();
    for (const entry of rawRefundEntries) {
      const key = entry.walletId + ':' + entry.direction;
      const existing = combined.get(key);
      if (existing) existing.amount += entry.amount;
      else combined.set(key, { ...entry });
    }
    const refundEntries = [...combined.values()];
    const reversedTotal = refundEntries.reduce((sum, entry) => sum + entry.amount, 0n);
    const debitTotal = refundEntries.filter((entry) => entry.direction === 'debit').reduce((sum, entry) => sum + entry.amount, 0n);
    const creditTotal = refundEntries.filter((entry) => entry.direction === 'credit').reduce((sum, entry) => sum + entry.amount, 0n);
    if (debitTotal !== requested || creditTotal !== requested || debitTotal !== creditTotal) {
      throw new PaymentRefundError('INVALID_AMOUNT', 'Возврат не сохраняет баланс двойной записи');
    }

    // Refunds and payouts share a wallet-level lock. This prevents a refund
    // from consuming funds already reserved for an approved payout, and keeps
    // two refunds for different payments from spending the same partner balance.
    const cashbackWalletIds = [...academyCashbackWallets.values()].flatMap((wallets) => [wallets.userWalletId, wallets.funderWalletId]);
    const walletIds = [...new Set([...refundEntries.map((entry) => entry.walletId), ...cashbackWalletIds])].sort();
    for (const walletId of walletIds) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'wallet-funds:' + walletId}))`;
    }

    // Preflight every debit before changing any wallet. The wallet locks
    // keep the balance and payout holds stable across this check and the writes.
    for (const entry of refundEntries.filter((item) => item.direction === 'debit')) {
      const wallet = await tx.wallet.findUnique({
        where: { id: entry.walletId },
        select: { balance: true },
      });
      if (!wallet) throw new PaymentRefundError('NOT_REFUNDABLE', 'Кошелёк исходной операции не найден');

      const pendingPayouts = await tx.payout.findMany({
        where: { walletId: entry.walletId, status: { in: ['requested', 'approved'] } },
        select: { amount: true },
      });
      const held = pendingPayouts.reduce((sum, payout) => sum + payout.amount, 0n);
      const available = wallet.balance - held;
      if (available < entry.amount) {
        throw new PaymentRefundError(
          'INSUFFICIENT_FUNDS',
          'Возврат остановлен: средства партнёра зарезервированы или уже выплачены. Требуется финансовая сверка.',
        );
      }
    }

    // Apply wallet deltas inside this transaction before writing the refund
    // record. The conditional debit is a final DB-level invariant in case a
    // writer outside the shared lock protocol changes the wallet concurrently.
    for (const entry of refundEntries) {
      if (entry.direction === 'credit') {
        await tx.wallet.update({
          where: { id: entry.walletId },
          data: { balance: { increment: entry.amount } },
        });
        continue;
      }
      const debit = await tx.wallet.updateMany({
        where: { id: entry.walletId, balance: { gte: entry.amount } },
        data: { balance: { decrement: entry.amount } },
      });
      if (debit.count !== 1) {
        throw new PaymentRefundError(
          'INSUFFICIENT_FUNDS',
          'Баланс кошелька изменился во время возврата. Повторите сверку финансовой операции.',
        );
      }
    }

    const refund = await tx.transaction.create({
      data: {
        type: 'refund',
        status: 'completed',
        amount: requested,
        currency: payment.currency,
        refType: 'payment',
        refId: payment.id,
        meta: {
          refundKey: idempotencyKey,
          originalTransactionIds: originals.map((row) => row.id),
          reason: reason || null,
          partial: requested < remaining,
          refundedBefore: refunded.toString(),
          refundedAfter: (refunded + requested).toString(),
        } as Prisma.InputJsonValue,
        ledgerEntries: { create: refundEntries },
      },
    });

    const totalRefunded = refunded + requested;
    const nextStatus = totalRefunded === payment.amount ? 'refunded' : 'paid';
    if (academyEnrollment && totalRefunded === payment.amount) {
      const revoked = await tx.schoolEnrollment.updateMany({
        where: {
          id: academyEnrollment.id,
          paymentId: payment.id,
          accessStatus: { in: ['active', 'suspended', 'expired'] },
        },
        data: { accessStatus: 'refunded' },
      });
      if (revoked.count !== 1) {
        throw new PaymentRefundError('NOT_REFUNDABLE', 'Статус учебного доступа изменился; обновите зачисление перед возвратом');
      }

      for (const cashback of academyCashbackRows) {
        const claimed = await tx.dentCashLedger.updateMany({
          where: { id: cashback.id, status: cashback.status },
          data: { status: 'reversed' },
        });
        if (claimed.count !== 1) {
          throw new PaymentRefundError('NOT_REFUNDABLE', 'Начисление Academy DentCash одновременно изменяется; повторите возврат');
        }

        let clawedBack = 0n;
        if (cashback.status === 'available') {
          const wallets = academyCashbackWallets.get(cashback.id);
          if (!wallets) throw new PaymentRefundError('NOT_REFUNDABLE', 'Не найдена связь кошельков Academy DentCash');
          const userWallet = await tx.wallet.findUnique({ where: { id: wallets.userWalletId }, select: { balance: true } });
          if (!userWallet) throw new PaymentRefundError('NOT_REFUNDABLE', 'Кошелёк учащегося для возврата DentCash не найден');
          const available = userWallet.balance > 0n ? userWallet.balance : 0n;
          const requestedClawback = cashback.amountMinor < available ? cashback.amountMinor : available;
          if (requestedClawback > 0n) {
            const debited = await tx.wallet.updateMany({
              where: { id: wallets.userWalletId, balance: { gte: requestedClawback } },
              data: { balance: { decrement: requestedClawback } },
            });
            if (debited.count === 1) {
              clawedBack = requestedClawback;
              await tx.wallet.update({
                where: { id: wallets.funderWalletId },
                data: { balance: { increment: clawedBack } },
              });
              await tx.transaction.create({
                data: {
                  type: 'dentcash_clawback',
                  status: 'completed',
                  amount: clawedBack,
                  currency: wallets.currency,
                  refType: 'enrollment',
                  refId: academyEnrollment.id,
                  meta: { reason: 'academy_payment_refund', paymentId: payment.id, sourceLedgerId: cashback.id },
                  ledgerEntries: { create: [
                    { walletId: wallets.userWalletId, direction: 'debit', amount: clawedBack },
                    { walletId: wallets.funderWalletId, direction: 'credit', amount: clawedBack },
                  ] },
                },
              });
            }
          }
        }

        const outstanding = cashback.amountMinor - clawedBack;
        if (outstanding > 0n && cashback.status !== 'pending') {
          await tx.dentCashLedger.create({
            data: {
              userId: cashback.userId,
              type: 'clawback',
              status: 'pending',
              amountMinor: outstanding,
              currency: cashback.currency || payment.currency || 'KZT',
              refType: 'enrollment',
              refId: academyEnrollment.id,
              meta: { reason: 'academy_payment_refund', paymentId: payment.id, sourceLedgerId: cashback.id },
            },
          });
        }
        await tx.dentCashLedger.create({
          data: {
            userId: cashback.userId,
            type: 'clawback',
            status: 'reversed',
            amountMinor: cashback.amountMinor,
            currency: cashback.currency || payment.currency || 'KZT',
            refType: 'enrollment',
            refId: academyEnrollment.id,
            meta: { reason: 'academy_payment_refund', paymentId: payment.id, sourceLedgerId: cashback.id },
          },
        });
      }
    }
    if (payment.refType === 'dental_lab_order') {
      const paymentMeta = payment.meta && typeof payment.meta === 'object' && !Array.isArray(payment.meta)
        ? payment.meta as Record<string, unknown>
        : {};
      const invoiceId = typeof paymentMeta.invoiceId === 'string' ? paymentMeta.invoiceId : '';
      if (invoiceId) {
        const invoice = await tx.dentalLabInvoice.findUnique({ where: { id: invoiceId } });
        if (!invoice || invoice.paymentId !== payment.id || invoice.amountMinor !== payment.amount) {
          throw new PaymentRefundError('NOT_REFUNDABLE', 'Счёт зуботехнической лаборатории не связан с исходным платежом');
        }
        const refundedMinor = invoice.refundedMinor + requested;
        if (refundedMinor > invoice.amountMinor) {
          throw new PaymentRefundError('INVALID_AMOUNT', 'Возврат превышает остаток счёта зуботехнической лаборатории');
        }
        await tx.dentalLabInvoice.update({
          where: { id: invoice.id },
          data: {
            refundedMinor,
            status: refundedMinor === invoice.amountMinor ? 'refunded' : 'partially_refunded',
          },
        });
      }
    }

    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: { status: nextStatus },
    });

    return { payment: updated, refund, alreadyProcessed: false };
  };

  if ('$transaction' in db) return db.$transaction(run);
  return run(db);
}
