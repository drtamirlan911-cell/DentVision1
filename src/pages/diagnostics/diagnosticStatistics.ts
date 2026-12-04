export interface PartnerSettlementSummaryRow {
  commissionMinor: string | number | bigint;
  referralCount: number;
  status: 'open' | 'invoiced' | 'paid' | 'void' | string;
}

/** Aggregate finance-only metrics without loading referral or patient records. */
export function summarizePartnerSettlements(items: readonly PartnerSettlementSummaryRow[]) {
  let totalMinor = 0n;
  let paidMinor = 0n;
  let outstandingMinor = 0n;
  let referralCount = 0;
  let activeSettlementCount = 0;

  for (const item of items) {
    if (item.status === 'void') continue;

    let amount = 0n;
    try {
      amount = BigInt(String(item.commissionMinor ?? '0'));
    } catch {
      amount = 0n;
    }
    if (amount < 0n) amount = 0n;

    totalMinor += amount;
    activeSettlementCount += 1;
    referralCount += Number.isFinite(Number(item.referralCount))
      ? Math.max(0, Math.trunc(Number(item.referralCount)))
      : 0;

    if (item.status === 'paid') paidMinor += amount;
    else if (item.status === 'open' || item.status === 'invoiced') outstandingMinor += amount;
  }

  return { totalMinor, paidMinor, outstandingMinor, referralCount, activeSettlementCount };
}

export function formatMinorCurrency(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, '0');
  return `${value < 0n ? '−' : ''}${whole.toLocaleString('ru-RU')},${fraction} ₸`;
}

export type DiagnosticStatisticsMode = 'operations' | 'partner-finance' | 'denied';

/** Resolve the statistics data class from active workspace permissions. */
export function resolveDiagnosticStatisticsMode(
  scope: 'CENTER' | 'LAB' | null,
  isClinic: boolean,
  permissions: readonly string[],
): DiagnosticStatisticsMode {
  const granted = new Set(permissions);
  if (scope === 'CENTER' && (granted.has('diagnostics.read') || granted.has('diagnostics.manage'))) {
    return 'operations';
  }
  if (scope === 'LAB' && (granted.has('lab.read') || granted.has('lab.manage'))) {
    return 'operations';
  }
  if ((scope === 'CENTER' || scope === 'LAB') && granted.has('billing.read') && granted.has('analytics.read')) {
    return 'partner-finance';
  }
  if (isClinic && (granted.has('diagnostics.read') || granted.has('diagnostics.manage'))) {
    return 'operations';
  }
  return 'denied';
}
