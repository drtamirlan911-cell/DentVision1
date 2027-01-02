export interface DentalLabDirectOrderPaymentOperation {
  id: string;
  acceptedAmountMinor: bigint;
}

export interface DentalLabDirectOrderPaymentRow {
  id: string;
  refId: string | null;
  provider: string;
  amount: bigint;
  createdAt: Date;
}

export interface DentalLabDirectOrderCashReconciliation {
  expectedPaidMinor: string;
  recordedPaidMinor: string;
  differenceMinor: string;
  paidOrderCount: number;
  paymentCount: number;
  missingPaymentCount: number;
  orphanPaymentCount: number;
  duplicateReferenceCount: number;
  amountMismatchCount: number;
  byMethod: Record<'cash' | 'card' | 'other', { count: number; amountMinor: string }>;
}

export function reconcileDentalLabDirectOrderPayments(
  orders: DentalLabDirectOrderPaymentOperation[],
  payments: DentalLabDirectOrderPaymentRow[],
): DentalLabDirectOrderCashReconciliation {
  const orderIds = new Set(orders.map((order) => order.id));
  const byReference = new Map<string, DentalLabDirectOrderPaymentRow[]>();
  const byMethod: DentalLabDirectOrderCashReconciliation['byMethod'] = {
    cash: { count: 0, amountMinor: '0' },
    card: { count: 0, amountMinor: '0' },
    other: { count: 0, amountMinor: '0' },
  };
  const expected = orders.reduce((sum, order) => sum + order.acceptedAmountMinor, 0n);
  let recorded = 0n;

  for (const payment of payments) {
    recorded += payment.amount;
    const method = payment.provider === 'cash' || payment.provider === 'card' ? payment.provider : 'other';
    byMethod[method].count += 1;
    byMethod[method].amountMinor = (BigInt(byMethod[method].amountMinor) + payment.amount).toString();
    if (payment.refId) {
      const rows = byReference.get(payment.refId) ?? [];
      rows.push(payment);
      byReference.set(payment.refId, rows);
    }
  }

  let missingPaymentCount = 0;
  let amountMismatchCount = 0;
  for (const order of orders) {
    const rows = byReference.get(order.id) ?? [];
    if (!rows.length) missingPaymentCount += 1;
    else if (rows.length !== 1 || rows[0].amount !== order.acceptedAmountMinor) amountMismatchCount += 1;
  }

  const duplicateReferenceCount = [...byReference.values()].filter((rows) => rows.length > 1).length;
  const orphanPaymentCount = payments.filter((payment) => !payment.refId || !orderIds.has(payment.refId)).length;

  return {
    expectedPaidMinor: expected.toString(),
    recordedPaidMinor: recorded.toString(),
    differenceMinor: (expected - recorded).toString(),
    paidOrderCount: orders.length,
    paymentCount: payments.length,
    missingPaymentCount,
    orphanPaymentCount,
    duplicateReferenceCount,
    amountMismatchCount,
    byMethod,
  };
}
