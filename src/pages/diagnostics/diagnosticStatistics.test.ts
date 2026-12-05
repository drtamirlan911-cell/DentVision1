import { describe, expect, it } from 'vitest';
import { formatMinorCurrency, resolveDiagnosticStatisticsMode, summarizePartnerSettlements } from './diagnosticStatistics';

describe('summarizePartnerSettlements', () => {
  it('separates paid and outstanding commissions and ignores void settlements', () => {
    const summary = summarizePartnerSettlements([
      { commissionMinor: '125050', referralCount: 3, status: 'paid' },
      { commissionMinor: '42000', referralCount: 2, status: 'open' },
      { commissionMinor: '8000', referralCount: 1, status: 'invoiced' },
      { commissionMinor: '99000', referralCount: 7, status: 'void' },
    ]);

    expect(summary).toEqual({
      totalMinor: 175050n,
      paidMinor: 125050n,
      outstandingMinor: 50000n,
      referralCount: 6,
      activeSettlementCount: 3,
    });
  });

  it('treats malformed or negative amount data as zero', () => {
    const summary = summarizePartnerSettlements([
      { commissionMinor: 'invalid', referralCount: Number.NaN, status: 'open' },
      { commissionMinor: '-500', referralCount: -2, status: 'paid' },
    ]);

    expect(summary.totalMinor).toBe(0n);
    expect(summary.paidMinor).toBe(0n);
    expect(summary.outstandingMinor).toBe(0n);
    expect(summary.referralCount).toBe(0);
  });

  it('formats minor currency units without floating-point rounding', () => {
    expect(formatMinorCurrency(123456789012345n)).toBe('1 234 567 890 123,45 ₸');
    expect(formatMinorCurrency(-99n)).toBe('−0,99 ₸');
  });
});

describe('resolveDiagnosticStatisticsMode', () => {
  it('allows operational clinic statistics only with diagnostics read or manage', () => {
    expect(resolveDiagnosticStatisticsMode(null, true, ['analytics.read'])).toBe('denied');
    expect(resolveDiagnosticStatisticsMode(null, true, ['analytics.read', 'diagnostics.read'])).toBe('operations');
    expect(resolveDiagnosticStatisticsMode(null, true, ['diagnostics.manage'])).toBe('operations');
  });

  it('allows partner clinical statistics only with the matching operational permission', () => {
    expect(resolveDiagnosticStatisticsMode('CENTER', false, ['analytics.read'])).toBe('denied');
    expect(resolveDiagnosticStatisticsMode('CENTER', false, ['diagnostics.manage'])).toBe('operations');
    expect(resolveDiagnosticStatisticsMode('LAB', false, ['lab.manage'])).toBe('operations');
  });

  it('allows partner finance statistics only when both billing and analytics are granted', () => {
    expect(resolveDiagnosticStatisticsMode('CENTER', false, ['billing.read'])).toBe('denied');
    expect(resolveDiagnosticStatisticsMode('CENTER', false, ['analytics.read'])).toBe('denied');
    expect(resolveDiagnosticStatisticsMode('CENTER', false, ['billing.read', 'analytics.read'])).toBe('partner-finance');
    expect(resolveDiagnosticStatisticsMode('LAB', false, ['billing.read', 'analytics.read'])).toBe('partner-finance');
  });
});
