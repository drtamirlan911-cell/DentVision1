export interface MedicalLabPaidOrderForCashRegister {
  id: string;
  expectedAmountMinor: bigint | null;
  branchId: string | null;
}

export interface MedicalLabPaidPaymentForCashRegister {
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
  paidOrderCount: number;
  paymentCount: number;
  orphanPaymentCount: number;
  duplicateReferenceCount: number;
  amountMismatchCount: number;
  invalidOrderAmountCount: number;
  byMethod: Record<'cash' | 'card' | 'other', { count: number; amountMinor: string }>;
}

export function reconcileMedicalLabCashRegister(
  orders: MedicalLabPaidOrderForCashRegister[],
  payments: MedicalLabPaidPaymentForCashRegister[],
): MedicalLabCashRegisterReconciliation {
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const paymentsByOrder = new Map<string, MedicalLabPaidPaymentForCashRegister[]>();
  const byMethod: MedicalLabCashRegisterReconciliation['byMethod'] = {
    cash: { count: 0, amountMinor: '0' },
    card: { count: 0, amountMinor: '0' },
    other: { count: 0, amountMinor: '0' },
  };

  let expectedPaidMinor = 0n;
  let recordedPaidMinor = 0n;
  let invalidOrderAmountCount = 0;
  for (const order of orders) {
    if (order.expectedAmountMinor === null || order.expectedAmountMinor < 0n) invalidOrderAmountCount += 1;
    else expectedPaidMinor += order.expectedAmountMinor;
  }

  for (const payment of payments) {
    recordedPaidMinor += payment.amount;
    const method = payment.provider === 'cash' ? 'cash' : payment.provider === 'card' ? 'card' : 'other';
    byMethod[method].count += 1;
    byMethod[method].amountMinor = (BigInt(byMethod[method].amountMinor) + payment.amount).toString();
    if (!payment.refId) continue;
    const rows = paymentsByOrder.get(payment.refId) ?? [];
    rows.push(payment);
    paymentsByOrder.set(payment.refId, rows);
  }

  let amountMismatchCount = 0;
  for (const [orderId, rows] of paymentsByOrder) {
    const order = orderById.get(orderId);
    if (!order) continue;
    if (order.expectedAmountMinor === null || rows.length !== 1 || rows[0].amount !== order.expectedAmountMinor) amountMismatchCount += 1;
  }

  const duplicateReferenceCount = [...paymentsByOrder.values()].filter((rows) => rows.length > 1).length;
  const orphanPaymentCount = payments.filter((payment) => !payment.refId || !orderById.has(payment.refId)).length;

  return {
    expectedPaidMinor: expectedPaidMinor.toString(),
    recordedPaidMinor: recordedPaidMinor.toString(),
    differenceMinor: (expectedPaidMinor - recordedPaidMinor).toString(),
    paidOrderCount: orders.length,
    paymentCount: payments.length,
    orphanPaymentCount,
    duplicateReferenceCount,
    amountMismatchCount,
    invalidOrderAmountCount,
    byMethod,
  };
}
