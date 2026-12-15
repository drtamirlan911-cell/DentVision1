import prisma from '../../lib/prisma.js';
import { getOrCreateWallet } from '../finance/finance.service.js';
import { balancedTransfer, getOrCreateUserDentWallet } from './wallet.service.js';
import { refundDentCashSpend } from './spend.service.js';

/**
 * Reverse earn (+ spend) for a ref (order/payment).
 * - pending earn: mark reversed (no wallet move — pending never debited funder)
 * - available earn: debit USER → credit funder
 * - spent earn: clawback note
 * - spend: refund PLATFORM → USER
 *
 * When callerId is provided, every affected ledger row must belong to that user.
 * Authorization is completed BEFORE refundDentCashSpend or any wallet mutation.
 */
export async function reverseCashback(opts: {
  refType: string;
  refId: string;
  reason?: string;
  /** When set, only reverse earn rows funded by this seller (spend still refunded). */
  sellerId?: string | null;
  /** Authenticated user requesting the refund — enforces ownership. */
  callerId?: string | null;
}) {
  const spends = await prisma.dentCashLedger.findMany({
    where: {
      refType: opts.refType,
      refId: opts.refId,
      type: 'spend',
      status: 'spent',
    },
  });

  const earns = await prisma.dentCashLedger.findMany({
    where: {
      refType: opts.refType,
      refId: opts.refId,
      type: 'earn',
      status: { in: ['pending', 'available', 'spent'] },
      ...(opts.sellerId ? { sellerId: opts.sellerId } : {}),
    },
  });

  // Authorization must precede the spend refund and all other mutations.
  if (opts.callerId) {
    const unauthorizedSpend = spends.some((row) => row.userId !== opts.callerId);
    const unauthorizedEarn = earns.some((row) => row.userId !== opts.callerId);
    if (unauthorizedSpend || unauthorizedEarn) {
      throw new Error(`Refund denied: caller ${opts.callerId} does not own all ledger rows for ${opts.refType}:${opts.refId}`);
    }
  }

  // Spend refunds claim each ledger row, transfer the amount, and write the
  // spend_refund ledger entry in one transaction. Committed rows disappear
  // from the "spent" query; failed transactions leave them retryable.
  const spendRefund = await refundDentCashSpend({
    refType: opts.refType,
    refId: opts.refId,
    reason: opts.reason || 'refund',
  });

  if (!earns.length) return { reversed: 0n, spendRefunded: spendRefund.refunded };

  let reversed = 0n;
  for (const row of earns) {
    // Claim, wallet movement, outstanding-clawback marker, and reversal marker
    // are a single atomic unit. A failure after the claim rolls it back too.
    const rowReversed = await prisma.$transaction(async (tx) => {
      const claimed = await tx.dentCashLedger.updateMany({
        where: { id: row.id, status: row.status },
        data: { status: 'reversed' },
      });
      if (claimed.count !== 1) return 0n;

      if (row.status === 'available') {
        const funderType = (row.sellerType || 'PLATFORM') as any;
        const funderId = row.sellerId || 'system';
        const currency = 'KZT';
        const [userWallet, funderWallet] = await Promise.all([
          getOrCreateUserDentWallet(row.userId, currency, tx),
          getOrCreateWallet(funderType, funderId, currency, tx),
        ]);
        const currentUserWallet = await tx.wallet.findUnique({
          where: { id: userWallet.id },
          select: { balance: true },
        });
        const availableBalance = currentUserWallet?.balance ?? 0n;
        const proposedClawback = availableBalance > row.amountMinor ? row.amountMinor : availableBalance;
        let clawedBack = 0n;

        if (proposedClawback > 0n) {
          const transfer = await balancedTransfer({
            type: 'dentcash_clawback',
            amountMinor: proposedClawback,
            fromWalletId: userWallet.id,
            toWalletId: funderWallet.id,
            refType: opts.refType,
            refId: opts.refId,
            meta: { reason: opts.reason || 'refund' },
            guardFromBalance: true,
            tx,
          });
          // A concurrent spend may change the balance after the read. If the
          // guarded transfer then declines, keep the full amount outstanding.
          if (transfer) clawedBack = proposedClawback;
        }

        if (row.amountMinor > clawedBack) {
          const pendingReason = proposedClawback > 0n && clawedBack === 0n
            ? 'balance_changed_during_clawback'
            : 'insufficient_balance';
          await tx.dentCashLedger.create({
            data: {
              userId: row.userId,
              type: 'clawback',
              status: 'pending',
              amountMinor: row.amountMinor - clawedBack,
              refType: opts.refType,
              refId: opts.refId,
              meta: { reason: pendingReason },
            },
          });
        }
      } else if (row.status === 'spent') {
        await tx.dentCashLedger.create({
          data: {
            userId: row.userId,
            type: 'clawback',
            status: 'pending',
            amountMinor: row.amountMinor,
            refType: opts.refType,
            refId: opts.refId,
            meta: { reason: opts.reason || 'refund_after_spend' },
          },
        });
      }
      // Pending earns need no wallet movement; their obligation is still
      // reversed and recorded under the same transaction as the claim.
      await tx.dentCashLedger.create({
        data: {
          userId: row.userId,
          type: 'clawback',
          status: 'reversed',
          amountMinor: row.amountMinor,
          refType: opts.refType,
          refId: opts.refId,
          meta: { reason: opts.reason || 'refund' },
        },
      });
      return row.amountMinor;
    });
    reversed += rowReversed;
  }

  return { reversed, spendRefunded: spendRefund.refunded };
}
