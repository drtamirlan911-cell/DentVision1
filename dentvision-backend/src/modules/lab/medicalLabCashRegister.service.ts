export interface MedicalLabSettledOperation {
  id: string;
  paymentId: string | null;
  grossAmountMinor: bigint;
  branchId: string | null;
}

export interface MedicalLabPaidPaymentRow {
  id: string;
  refId: string | null;
  provider: string;
  amount: bigint;
  createdAt: Date;
}

export interface MedicalLabCashRegisterReconciliation {
  expectedPaidMinor: string;
  recordedPaidMinor: string;
  differenceMinor: string;
  settledOperationCount: number;
  paymentCount: number;
  missingPaymentCount: number;
  orphanPaymentCount: number;
  duplicatePaymentLinkCount: number;
  amountMismatchCount: number;
  byMethod: Record<'cash' | 'card' | 'other', { count: number; amountMinor: string }>;
}

/**
 * Partner-economics transactions are the accounting source of truth for
 * settled lab sales. The external Payment row must match its server-recorded
 * paymentId and gross amount; this detects both missing payment rows and
 * paid gateway records that never reached the partner ledger.
 */
export function reconcileMedicalLabCashRegister(
  operations: MedicalLabSettledOperation[],
  payments: MedicalLabPaidPaymentRow[],
): MedicalLabCashRegisterReconciliation {
  const operationsByPaymentId = new Map<string, MedicalLabSettledOperation[]>();
  const byMethod: MedicalLabCashRegisterReconciliation['byMethod'] = {
    cash: { count: 0, amountMinor: '0' },
    card: { count: 0, amountMinor: '0' },
    other: { count: 0, amountMinor: '0' },
  };

  let expectedPaidMinor = 0n;
  let recordedPaidMinor = 0n;
  for (const operation of operations) {
    expectedPaidMinor += operation.grossAmountMinor;
    if (!operation.paymentId) continue;
    const rows = operationsByPaymentId.get(operation.paymentId) ?? [];
    rows.push(operation);
    operationsByPaymentId.set(operation.paymentId, rows);
  }

  const paymentsById = new Map<string, MedicalLabPaidPaymentRow[]>();
  for (const payment of payments) {
    recordedPaidMinor += payment.amount;
    const provider = String(payment.provider || '').toLowerCase();
    const method = provider === 'cash' ? 'cash' : provider === 'card' ? 'card' : 'other';
    byMethod[method].count += 1;
    byMethod[method].amountMinor = (BigInt(byMethod[method].amountMinor) + payment.amount).toString();
    const rows = paymentsById.get(payment.id) ?? [];
    rows.push(payment);
    paymentsById.set(payment.id, rows);
  }

  let missingPaymentCount = 0;
  let amountMismatchCount = 0;
  let duplicatePaymentLinkCount = 0;
  for (const operation of operations) {
    if (!operation.paymentId) {
      missingPaymentCount += 1;
      continue;
    }
    const linkedOperations = operationsByPaymentId.get(operation.paymentId) ?? [];
    const linkedPayments = paymentsById.get(operation.paymentId) ?? [];
    if (linkedOperations.length > 1) duplicatePaymentLinkCount += 1;
    if (linkedPayments.length !== 1) {
      missingPaymentCount += 1;
      continue;
    }
    if (linkedPayments[0].amount !== operation.grossAmountMinor) amountMismatchCount += 1;
  }

  const referencedPaymentIds = new Set(operations.map((operation) => operation.paymentId).filter((id): id is string => Boolean(id)));
  const orphanPaymentCount = payments.filter((payment) => !referencedPaymentIds.has(payment.id)).length;

  return {
    expectedPaidMinor: expectedPaidMinor.toString(),
    recordedPaidMinor: recordedPaidMinor.toString(),
    differenceMinor: (expectedPaidMinor - recordedPaidMinor).toString(),
    settledOperationCount: operations.length,
    paymentCount: payments.length,
    missingPaymentCount,
    orphanPaymentCount,
    duplicatePaymentLinkCount,
    amountMismatchCount,
    byMethod,
  };
}
