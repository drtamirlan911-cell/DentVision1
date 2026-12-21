import { randomUUID } from 'node:crypto';

import prisma from '../../lib/prisma.js';
import { recordPartnerEconomics } from './partner-economics.service.js';
import {
  assertPartnerFinancePeriodOpen,
  closePartnerFinancePeriod,
  partnerFinanceSnapshotHash,
  reconcilePartnerFinance,
  recordPartnerRefund,
} from './partner-finance-ledger.service.js';
import { PayoutError, requestPayout, transitionPayout } from './payout.service.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`RB-035 integration assertion failed: ${message}`);
}

async function expectCode(promise: Promise<unknown>, expectedCode: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
    assert(code === expectedCode, `expected ${expectedCode}, received ${String(code)}`);
    return;
  }
  throw new Error(`RB-035 integration assertion failed: expected rejection ${expectedCode}`);
}

async function run(): Promise<void> {
  assert(process.env.RB035_FINANCE_INTEGRATION === 'true', 'integration flag must be explicitly enabled');
  assert(process.env.GITHUB_ACTIONS === 'true', 'this destructive-fixture test is CI-only');
  const databaseUrl = process.env.DATABASE_URL;
  assert(Boolean(databaseUrl), 'DATABASE_URL must be configured for isolated CI PostgreSQL');
  const host = new URL(databaseUrl!).hostname;
  assert(host === 'localhost' || host === '127.0.0.1', 'database host must be the disposable local CI PostgreSQL service');

  const runId = randomUUID();
  const partnerId = `rb035-${runId}`;
  const rollbackPartnerId = `rb035-rollback-${runId}`;
  const refundPartnerId = `rb035-refund-${runId}`;
  const payoutPartnerId = `rb035-payout-${runId}`;
  const vertical = 'MEDICAL_ANALYSIS' as const;

  // A failure after claiming a real gateway payment and writing the partner
  // ledger must roll back both the payment status and all financial postings.
  const rollbackOperationId = `rollback-${runId}`;
  const rollbackPayment = await prisma.payment.create({
    data: {
      provider: 'kaspi_qr',
      externalId: `RB035-ROLLBACK-${runId}`,
      amount: 100_000n,
      status: 'pending',
      refType: 'medical_lab_order',
      refId: rollbackOperationId,
      domain: 'medical_lab',
      sellerType: 'LABORATORY',
      sellerId: rollbackPartnerId,
      meta: { acceptance: 'RB-035 rollback fixture' },
    },
  });
  const rollbackInput = {
    vertical, partnerId: rollbackPartnerId, grossMinor: 100_000n,
    operationId: rollbackOperationId, paymentId: rollbackPayment.id, monthlyGmvMinor: 100_000n,
  };
  let rollbackObserved = false;
  try {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.payment.updateMany({
        where: { id: rollbackPayment.id, status: 'pending' },
        data: { status: 'paid' },
      });
      assert(claimed.count === 1, 'rollback payment must be claimed exactly once before partner posting');
      await recordPartnerEconomics(rollbackInput, tx);
      throw new Error('RB035_INTENTIONAL_ROLLBACK');
    });
  } catch (error) {
    rollbackObserved = error instanceof Error && error.message === 'RB035_INTENTIONAL_ROLLBACK';
  }
  assert(rollbackObserved, 'intentional transaction failure must propagate');
  assert(await prisma.transaction.count({
    where: { type: 'partner_economics', refType: vertical, refId: rollbackOperationId },
  }) === 0, 'economic transaction must roll back after an outer failure');
  assert(await prisma.wallet.count({
    where: { ownerType: 'PARTNER', ownerId: rollbackPartnerId, currency: 'KZT' },
  }) === 0, 'partner wallet initialization must roll back with the transaction');
  const rolledBackPayment = await prisma.payment.findUnique({ where: { id: rollbackPayment.id } });
  assert(rolledBackPayment?.status === 'pending', 'payment claim must roll back together with the partner journal');
  const recovered = await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { id: rollbackPayment.id, status: 'pending' },
      data: { status: 'paid' },
    });
    assert(claimed.count === 1, 'payment must be claimable again after the failed transaction');
    return recordPartnerEconomics(rollbackInput, tx);
  });
  const recoveredRetry = await recordPartnerEconomics(rollbackInput);
  assert(recovered.id === recoveredRetry.id, 'retry after a rolled-back posting must recover exactly one committed operation');
  assert(await prisma.transaction.count({
    where: { type: 'partner_economics', refType: vertical, refId: rollbackOperationId },
  }) === 1, 'recovery retry must post one ledger transaction after rollback');

  // Concurrent retries of one settled operation must post exactly once.
  const operationId = `parallel-${runId}`;
  const payment = await prisma.payment.create({
    data: {
      provider: 'kaspi_qr',
      externalId: `RB035-${runId}`,
      amount: 500_000n,
      currency: 'KZT',
      status: 'pending',
      refType: 'medical_lab_order',
      refId: operationId,
      domain: 'medical_lab',
      sellerType: 'LABORATORY',
      sellerId: partnerId,
      meta: { acceptance: 'RB-035 disposable PostgreSQL CI fixture' },
    },
  });
  const economicsInput = {
    vertical, partnerId, grossMinor: 500_000n,
    operationId, paymentId: payment.id, monthlyGmvMinor: 500_000n,
  };
  // Two independent webhook transactions race to claim one pending receipt.
  // Exactly one compare-and-set may win and only its transaction may post the
  // partner economics journal.
  const paymentCallbacks = await Promise.all([1, 2].map(() => prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: 'pending' },
      data: { status: 'paid' },
    });
    if (claimed.count === 0) return null;
    assert(claimed.count === 1, 'payment callback compare-and-set must claim at most one row');
    return recordPartnerEconomics(economicsInput, tx);
  })));
  const acceptedCallbacks = paymentCallbacks.filter((item): item is NonNullable<typeof item> => item !== null);
  assert(acceptedCallbacks.length === 1, 'only one concurrent payment webhook may claim the receipt');
  const initialSettlement = acceptedCallbacks[0];
  assert(initialSettlement, 'the winning payment callback must return the posted settlement');
  const duplicateClaim = await prisma.$transaction((tx) => tx.payment.updateMany({
    where: { id: payment.id, status: 'pending' },
    data: { status: 'paid' },
  }));
  assert(duplicateClaim.count === 0, 'a later duplicate payment callback must not claim an already-paid payment');
  const economicsResults = await Promise.all(Array.from({ length: 12 }, () => recordPartnerEconomics(economicsInput)));
  const economicsIds = new Set([initialSettlement.id, ...economicsResults.map((row) => row.id)]);
  assert(economicsIds.size === 1, 'parallel identical settlement retries must return one transaction id');
  const economicsRows = await prisma.transaction.findMany({
    where: { type: 'partner_economics', refType: vertical, refId: operationId },
    include: { ledgerEntries: true },
  });
  assert(economicsRows.length === 1, 'parallel settlement retries must persist exactly one transaction');
  assert(economicsRows[0].ledgerEntries.length === 3, 'partner settlement must persist exactly three double-entry rows');
  const saleDebit = economicsRows[0].ledgerEntries
    .filter((entry) => entry.direction === 'debit')
    .reduce((sum, entry) => sum + entry.amount, 0n);
  const saleCredit = economicsRows[0].ledgerEntries
    .filter((entry) => entry.direction === 'credit')
    .reduce((sum, entry) => sum + entry.amount, 0n);
  assert(saleDebit === 500_000n && saleCredit === 500_000n, 'parallel settlement must remain balanced');
  const currentMonthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const nextMonthStart = new Date(Date.UTC(currentMonthStart.getUTCFullYear(), currentMonthStart.getUTCMonth() + 1, 1));
  const incomingPaymentReconciliation = await reconcilePartnerFinance({
    vertical,
    partnerId,
    from: currentMonthStart,
    to: nextMonthStart,
  });
  assert(incomingPaymentReconciliation.checkedPayments === 1, 'paid gateway receipt must be tied to the partner ledger entry');
  assert(incomingPaymentReconciliation.discrepancyCount === 0, 'paid gateway receipt, amount, owner, domain and order reference must reconcile');
  await expectCode(
    recordPartnerEconomics({ ...economicsInput, grossMinor: 500_001n }),
    'IDEMPOTENCY_CONFLICT',
  );

  // Verify both other partner verticals use their own gateway receipt identity
  // and commission policy, rather than accepting a payment from another domain.
  const verticalFixtures = [
    {
      vertical: 'DIAGNOSTIC_3D' as const,
      partnerId: `rb035-center-${runId}`,
      operationId: `center-booking-${runId}`,
      domain: 'diagnostics',
      sellerType: 'DIAGNOSTIC_CENTER',
      refType: 'diagnostic_booking',
      expectedCommissionMinor: 70_000n,
      expectedPartnerMinor: 930_000n,
    },
    {
      vertical: 'DENTAL_LAB' as const,
      partnerId: `rb035-dental-lab-${runId}`,
      operationId: `dental-case-${runId}`,
      domain: 'dental_lab',
      sellerType: 'LABORATORY',
      refType: 'dental_lab_order',
      expectedCommissionMinor: 80_000n,
      expectedPartnerMinor: 920_000n,
    },
  ];
  for (const fixture of verticalFixtures) {
    const sourcePayment = await prisma.payment.create({
      data: {
        provider: 'kaspi_qr',
        externalId: `RB035-${fixture.vertical}-${runId}`,
        amount: 1_000_000n,
        currency: 'KZT',
        status: 'pending',
        refType: fixture.refType,
        refId: fixture.operationId,
        domain: fixture.domain,
        sellerType: fixture.sellerType,
        sellerId: fixture.partnerId,
        meta: { acceptance: 'RB-035 per-vertical source payment fixture' },
      },
    });
    const operationInput = {
      vertical: fixture.vertical,
      partnerId: fixture.partnerId,
      grossMinor: 1_000_000n,
      operationId: fixture.operationId,
      paymentId: sourcePayment.id,
      monthlyGmvMinor: 1_000_000n,
    };
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.payment.updateMany({
        where: { id: sourcePayment.id, status: 'pending' },
        data: { status: 'paid' },
      });
      assert(claimed.count === 1, `${fixture.vertical} receipt must be claimed exactly once`);
      await recordPartnerEconomics(operationInput, tx);
    });
    const [retryA, retryB] = await Promise.all([
      recordPartnerEconomics(operationInput),
      recordPartnerEconomics(operationInput),
    ]);
    assert(retryA.id === retryB.id, `${fixture.vertical} parallel retries must resolve to one ledger transaction`);
    const verticalReconciliation = await reconcilePartnerFinance({
      vertical: fixture.vertical,
      partnerId: fixture.partnerId,
      from: currentMonthStart,
      to: nextMonthStart,
    });
    assert(verticalReconciliation.checkedPayments === 1 && verticalReconciliation.discrepancyCount === 0,
      `${fixture.vertical} receipt and partner ledger must reconcile`);
    const verticalTransaction = await prisma.transaction.findUnique({
      where: { id: retryA.id },
      include: { ledgerEntries: { include: { wallet: true } } },
    });
    const policySnapshot = verticalTransaction?.meta && typeof verticalTransaction.meta === 'object'
      ? verticalTransaction.meta as { commissionMinor?: unknown; partnerRevenueMinor?: unknown; rule?: { percentBps?: unknown } }
      : null;
    const policyCommission = BigInt(String(policySnapshot?.commissionMinor ?? '-1'));
    const policyPartnerNet = BigInt(String(policySnapshot?.partnerRevenueMinor ?? '-1'));
    const platformCredit = verticalTransaction?.ledgerEntries.filter((entry) => entry.direction === 'credit'
      && entry.wallet.ownerType === 'PLATFORM').reduce((sum, entry) => sum + entry.amount, 0n) ?? -1n;
    const partnerCredit = verticalTransaction?.ledgerEntries.filter((entry) => entry.direction === 'credit'
      && entry.wallet.ownerType === 'PARTNER' && entry.wallet.ownerId === fixture.partnerId)
      .reduce((sum, entry) => sum + entry.amount, 0n) ?? -1n;
    assert(policyCommission >= 0n && policyPartnerNet >= 0n
      && policyCommission + policyPartnerNet === 1_000_000n,
      `${fixture.vertical} persisted commission policy snapshot must split the full gross amount`);
    assert(platformCredit === policyCommission,
      `${fixture.vertical} platform ledger credit must equal the immutable policy commission snapshot`);
    assert(partnerCredit === policyPartnerNet,
      `${fixture.vertical} partner wallet credit must equal the immutable policy net snapshot`);
    assert(Number.isInteger(Number(policySnapshot?.rule?.percentBps))
      && Number(policySnapshot?.rule?.percentBps) >= 0,
      `${fixture.vertical} commission rate must be recorded with the settled operation`);
  }

  // Distinct refund keys must still serialize cumulative allocation against
  // the same original operation; the combined amount may never exceed gross.
  const refundSourceOperationId = `refund-source-${runId}`;
  const refundSourcePayment = await prisma.payment.create({
    data: {
      provider: 'kaspi_qr',
      externalId: `RB035-REFUND-SOURCE-${runId}`,
      amount: 100_000n,
      status: 'pending',
      refType: 'medical_lab_order',
      refId: refundSourceOperationId,
      domain: 'medical_lab',
      sellerType: 'LABORATORY',
      sellerId: refundPartnerId,
      meta: { acceptance: 'RB-035 refund source fixture' },
    },
  });
  const refundSourceClaim = await prisma.payment.updateMany({
    where: { id: refundSourcePayment.id, status: 'pending' },
    data: { status: 'paid' },
  });
  assert(refundSourceClaim.count === 1, 'refund source payment must be confirmed before partner posting');
  await recordPartnerEconomics({
    vertical, partnerId: refundPartnerId, grossMinor: 100_000n,
    operationId: refundSourceOperationId, paymentId: refundSourcePayment.id, monthlyGmvMinor: 100_000n,
  });
  const refundInputs = [1, 2].map((index) => ({
    vertical,
    partnerId: refundPartnerId,
    operationId: refundSourceOperationId,
    amountMinor: 60_001n,
    reason: 'Проверка конкурентного возврата',
    externalReference: `RB035-REFUND-${runId}-${index}`,
    idempotencyKey: `rb035-refund-key-${runId}-${index}`,
    actorUserId: 'rb035-ci',
  }));
  const refundRace = await Promise.allSettled(refundInputs.map((input) => recordPartnerRefund(input)));
  assert(refundRace.filter((item) => item.status === 'fulfilled').length === 1, 'only one of two over-refunding parallel requests may commit');
  const failedRefund = refundRace.find((item) => item.status === 'rejected') as PromiseRejectedResult | undefined;
  assert(failedRefund && (failedRefund.reason as { code?: string }).code === 'REFUND_LIMIT', 'losing concurrent refund must fail with REFUND_LIMIT');
  const retryRefundInput = {
    ...refundInputs[0],
    amountMinor: 1_000n,
    externalReference: `RB035-REFUND-RETRY-${runId}`,
    idempotencyKey: `rb035-refund-retry-${runId}`,
  };
  const refundRetries = await Promise.all([
    recordPartnerRefund(retryRefundInput),
    recordPartnerRefund(retryRefundInput),
  ]);
  assert(refundRetries[0].id === refundRetries[1].id, 'same refund idempotency key must return one persisted refund');
  const refundRows = await prisma.transaction.findMany({
    where: { type: 'partner_refund', refType: vertical, refId: refundSourceOperationId },
  });
  const totalRefundMinor = refundRows.reduce((sum, row) => sum + row.amount, 0n);
  assert(refundRows.length === 2 && totalRefundMinor === 61_001n, 'refund retries must not duplicate money movement');
  const refundReconciliation = await reconcilePartnerFinance({
    vertical,
    partnerId: refundPartnerId,
    from: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)),
    to: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)),
  });
  assert(refundReconciliation.checkedPayments === 1 && refundReconciliation.discrepancyCount === 0,
    'partial refunds must reconcile against the original paid receipt and correctly routed reversal entries');

  // Payout availability must be funded by an actual settled gateway receipt,
  // not by an artificial positive wallet balance. This keeps the test on the
  // same money path used by partner production payouts.
  const payoutFundingOperationId = `payout-funding-${runId}`;
  const payoutFundingPayment = await prisma.payment.create({
    data: {
      provider: 'kaspi_qr',
      externalId: `RB035-PAYOUT-FUNDING-${runId}`,
      amount: 500_000n,
      currency: 'KZT',
      status: 'pending',
      refType: 'medical_lab_order',
      refId: payoutFundingOperationId,
      domain: 'medical_lab',
      sellerType: 'LABORATORY',
      sellerId: payoutPartnerId,
      meta: { acceptance: 'RB-035 disposable PostgreSQL CI payout funding' },
    },
  });
  const payoutFundingClaim = await prisma.payment.updateMany({
    where: { id: payoutFundingPayment.id, status: 'pending' },
    data: { status: 'paid' },
  });
  assert(payoutFundingClaim.count === 1, 'payout-funding gateway receipt must be claimed as paid once');
  await recordPartnerEconomics({
    vertical,
    partnerId: payoutPartnerId,
    grossMinor: 500_000n,
    operationId: payoutFundingOperationId,
    paymentId: payoutFundingPayment.id,
    monthlyGmvMinor: 500_000n,
  });
  const payoutWallet = await prisma.wallet.findUnique({
    where: { ownerType_ownerId_currency: { ownerType: 'PARTNER', ownerId: payoutPartnerId, currency: 'KZT' } },
  });
  assert(payoutWallet?.balance === 470_000n, 'payout wallet must be funded by the partner share of the confirmed receipt');

  // Payout creation is idempotent by request key and concurrent holds cannot
  // claim more than the wallet contains.
  const requestKey = `rb035-payout-${runId}`;
  const payoutInput = {
    ownerType: 'PARTNER' as const,
    ownerId: payoutPartnerId,
    amountMinor: 60_000n,
    currency: 'KZT',
    idempotencyKey: requestKey,
  };
  const [payoutFirst, payoutRetry] = await Promise.all([
    requestPayout(payoutInput),
    requestPayout(payoutInput),
  ]);
  assert(payoutFirst.id === payoutRetry.id, 'parallel identical payout requests must return one payout id');
  assert(await prisma.payout.count({ where: { requestKey } }) === 1, 'one payout request key must persist one payout row');
  await expectCode(
    requestPayout({ ...payoutInput, amountMinor: 31_000n }),
    'IDEMPOTENCY_CONFLICT',
  );

  const additionalRequests = await Promise.allSettled([1, 2].map((index) => requestPayout({
    ownerType: 'PARTNER',
    ownerId: payoutPartnerId,
    amountMinor: 250_000n,
    currency: 'KZT',
    idempotencyKey: `rb035-payout-extra-${runId}-${index}`,
  })));
  assert(additionalRequests.filter((item) => item.status === 'fulfilled').length === 1, 'concurrent payout holds must not exceed the available balance');
  const rejectedRequest = additionalRequests.find((item) => item.status === 'rejected') as PromiseRejectedResult | undefined;
  assert(rejectedRequest && rejectedRequest.reason instanceof PayoutError
    && rejectedRequest.reason.code === 'INSUFFICIENT_FUNDS', 'the over-reserving payout request must fail with INSUFFICIENT_FUNDS');
  const reservedPayoutRequest = additionalRequests.find((item) => item.status === 'fulfilled') as { status: 'fulfilled'; value: { id: string } } | undefined;
  assert(reservedPayoutRequest, 'one additional payout reservation must exist for the period close fixture');

  await transitionPayout(payoutFirst.id, 'approved');
  let auditFailureObserved = false;
  try {
    await transitionPayout(payoutFirst.id, 'paid', {
      onTransition: async () => { throw new Error('RB035_INTENTIONAL_AUDIT_FAILURE'); },
    });
  } catch (error) {
    auditFailureObserved = error instanceof Error && error.message === 'RB035_INTENTIONAL_AUDIT_FAILURE';
  }
  assert(auditFailureObserved, 'audit callback failure must propagate unchanged and abort the payout transaction');
  const afterAuditFailure = await prisma.payout.findUnique({ where: { id: payoutFirst.id } });
  const walletAfterAuditFailure = await prisma.wallet.findUnique({ where: { id: payoutWallet.id } });
  assert(afterAuditFailure?.status === 'approved', 'audit failure must roll back the payout status');
  assert(walletAfterAuditFailure?.balance === 470_000n, 'audit failure must roll back the wallet debit');
  assert(await prisma.transaction.count({ where: { type: 'payout', refType: 'payout', refId: payoutFirst.id } }) === 0,
    'audit failure must roll back the payout ledger transaction');

  const payoutTransitions = await Promise.allSettled([
    transitionPayout(payoutFirst.id, 'paid'),
    transitionPayout(payoutFirst.id, 'paid'),
  ]);
  assert(payoutTransitions.filter((item) => item.status === 'fulfilled').length === 1, 'parallel payout completion must post exactly once');
  assert(await prisma.payout.count({
    where: { id: payoutFirst.id, status: 'paid' },
  }) === 1, 'one final payout state must be paid');
  assert(await prisma.transaction.count({
    where: { type: 'payout', refType: 'payout', refId: payoutFirst.id },
  }) === 1, 'parallel payout completion must create exactly one ledger transaction');
  const walletAfterPaid = await prisma.wallet.findUnique({ where: { id: payoutWallet.id } });
  assert(walletAfterPaid?.balance === 410_000n, 'successful payout must debit the partner wallet exactly once, leaving the unpaid reservation intact');
  const nextMonthPayoutRequest = await requestPayout({
    ownerType: 'PARTNER',
    ownerId: payoutPartnerId,
    amountMinor: 10_000n,
    currency: 'KZT',
    idempotencyKey: `rb035-next-month-payout-${runId}`,
  });

  // Close the same partner ledger that received a gateway payment and paid
  // out a real balance. Backdate only these disposable CI fixtures into the
  // last completed month so the full receipt→commission→payout chain can be
  // sealed and verified in one accounting snapshot.
  const now = new Date();
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const periodStart = new Date(Date.UTC(periodEnd.getUTCFullYear(), periodEnd.getUTCMonth() - 1, 1));
  assert(nextMonthPayoutRequest.createdAt >= periodEnd, 'new payout request must be dated after the prior month boundary');
  const closeTimestamp = new Date(periodStart.getTime() + 12 * 60 * 60 * 1000);
  const fundingLedger = await prisma.transaction.findFirst({
    where: { type: 'partner_economics', refType: vertical, refId: payoutFundingOperationId },
    select: { id: true },
  });
  const payoutLedger = await prisma.transaction.findFirst({
    where: { type: 'payout', refType: 'payout', refId: payoutFirst.id },
    select: { id: true },
  });
  assert(fundingLedger && payoutLedger, 'month close fixture must contain both the receipt allocation and payout ledger entries');
  await prisma.transaction.update({ where: { id: fundingLedger.id }, data: { createdAt: closeTimestamp } });
  await prisma.payment.update({ where: { id: payoutFundingPayment.id }, data: { createdAt: closeTimestamp } });
  await prisma.transaction.update({ where: { id: payoutLedger.id }, data: { createdAt: closeTimestamp } });
  await prisma.payout.update({ where: { id: payoutFirst.id }, data: { createdAt: closeTimestamp, updatedAt: closeTimestamp } });
  // The still-open reservation was originally created in the current month;
  // move this disposable CI fixture to the previous month-end boundary so the
  // close snapshot proves it includes reservations that existed at period end.
  await prisma.payout.update({
    where: { id: reservedPayoutRequest.value.id },
    data: { createdAt: closeTimestamp, updatedAt: closeTimestamp },
  });

  const closeInput = {
    vertical,
    partnerId: payoutPartnerId,
    periodStart,
    periodEnd,
    actorUserId: 'rb035-ci',
  };
  const firstClose = await closePartnerFinancePeriod(closeInput);
  const closeRetry = await closePartnerFinancePeriod(closeInput);
  assert(firstClose.id === closeRetry.id, 'repeated month close must return the same immutable snapshot');
  assert(partnerFinanceSnapshotHash(firstClose.snapshot) === firstClose.snapshotHash, 'period close snapshot hash must validate');
  const snapshot = firstClose.snapshot as unknown as {
    totals?: {
      grossMinor?: string;
      commissionNetMinor?: string;
      partnerNetAfterRefundMinor?: string;
      payoutMinor?: string;
      reservedPayoutMinor?: string;
      reservedPayoutCount?: number;
      partnerCashMovementMinor?: string;
      partnerAvailableAfterReservationsMinor?: string;
    };
    reconciliation?: { checkedPayments?: number; checkedPayouts?: number; discrepancyCount?: number };
  };
  assert(snapshot.totals?.grossMinor === '500000', 'closed month must include the original confirmed receipt');
  assert(snapshot.totals?.commissionNetMinor === '30000', 'closed month must include the platform commission');
  assert(snapshot.totals?.partnerNetAfterRefundMinor === '470000', 'closed month must include the partner share');
  assert(snapshot.totals?.payoutMinor === '60000', 'closed month must include the completed partner payout');
  assert(snapshot.totals?.reservedPayoutMinor === '250000', 'closed month must preserve the outstanding payout reservation at period end');
  assert(firstClose.reservedPayoutCount === 1, 'a payout request created after period end must not enter the prior month reserve');
  assert(snapshot.totals?.partnerCashMovementMinor === '410000', 'closed month must calculate the remaining partner cash movement');
  assert(snapshot.totals?.partnerAvailableAfterReservationsMinor === '160000', 'closed month must calculate freely available cash after payout reserves');
  assert(snapshot.reconciliation?.checkedPayments === 1
    && snapshot.reconciliation.checkedPayouts === 2
    && snapshot.reconciliation.discrepancyCount === 0, 'month close must reconcile the confirmed receipt and paid payout');
  await expectCode(
    assertPartnerFinancePeriodOpen({
      vertical, partnerId: payoutPartnerId,
      at: new Date(periodStart.getTime() + 1_000),
    }),
    'PERIOD_CLOSED',
  );

  console.log('RB-035 PostgreSQL acceptance passed: gateway receipt, partner allocation, rollback/retry recovery, refunds, payout holds/idempotency, audit rollback, parallel payout execution and reconciled immutable month close.');
}

run().catch((error) => {
  console.error('RB-035 PostgreSQL acceptance failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
