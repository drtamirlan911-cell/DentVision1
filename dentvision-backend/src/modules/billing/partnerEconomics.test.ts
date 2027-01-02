import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PARTNER_ECONOMICS_POLICY_EFFECTIVE_DATE, PARTNER_ECONOMICS_POLICY_VERSION, STANDARD_SUPPLIER_TAKE_RATE_BPS, STANDARD_SUPPLIER_TAKE_RATE_PERCENT, calculatePartnerBranchSubscriptionQuote, calculatePartnerTransactionFee, resolveAcademyRevenueSplit } from './partnerEconomics.js';

const startupSource = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/index.ts'), 'utf8');
const legalServiceSource = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/legal/legal.service.ts'), 'utf8');

describe('canonical partner economics v1.3', () => {
  it('uses one 8% standard supplier rate in checkout, legal onboarding and legacy backfill', () => {
    expect(STANDARD_SUPPLIER_TAKE_RATE_BPS).toBe(800);
    expect(STANDARD_SUPPLIER_TAKE_RATE_PERCENT).toBe(8);
    expect(calculatePartnerTransactionFee({
      domain: 'MARKETPLACE_SALE',
      grossAmountKzt: 10_000,
      supplierTier: 'STANDARD',
    }).commissionKzt).toBe(800);

    expect(legalServiceSource).toContain("commission: data.commission ?? (['SUPPLIER', 'RESELLER'].includes(partnerType) ? STANDARD_SUPPLIER_TAKE_RATE_PERCENT : null)");
    expect(legalServiceSource).toContain("type: partnerType,");
    expect(startupSource).toContain('commission: STANDARD_SUPPLIER_TAKE_RATE_PERCENT');
    expect(startupSource).toContain('commissionRate: STANDARD_SUPPLIER_TAKE_RATE_BPS');
    // Existing legal agreements are not repriced by a later startup.
    expect(startupSource).toContain('if (existing) continue;');
  });
  it.each([[5_000, 500], [10_000, 700], [50_000, 3_000]])('calculates diagnostic fee', (gross, expected) => {
    expect(calculatePartnerTransactionFee({ domain: 'DIAGNOSTIC_STUDY', grossAmountKzt: gross }).commissionKzt).toBe(expected);
  });

  it.each([[1_000, 150], [5_000, 300], [50_000, 2_500]])('calculates medical laboratory fee', (gross, expected) => {
    expect(calculatePartnerTransactionFee({ domain: 'MEDICAL_ANALYSIS', grossAmountKzt: gross }).commissionKzt).toBe(expected);
  });

  it.each([[1_000_000, 1_000], [1_000_001, 800], [5_000_000, 800], [5_000_001, 700], [15_000_001, 600], [30_000_001, 500]])('resolves dental-lab tier from organization GMV', (gmv, expectedBps) => {
    expect(calculatePartnerTransactionFee({
      domain: 'DENTAL_LAB_CASE', grossAmountKzt: 20_000, monthlyOrganizationGmvKzt: gmv,
    }).rateBps).toBe(expectedBps);
  });

  it('uses exact floor arithmetic for marketplace commission like the finance ledger', () => {
    const snapshot = calculatePartnerTransactionFee({
      domain: 'MARKETPLACE_SALE', grossAmountKzt: 1_007, supplierTier: 'STANDARD',
    });
    // 1,007 × 8% = 80.56 KZT; commission is floored to 80, never rounded up to 81.
    expect(snapshot.commissionKzt).toBe(80);
    expect(snapshot.partnerNetBeforeExternalDeductionsKzt).toBe(927);
  });

  it('does not invent a strategic supplier rate', () => {
    expect(() => calculatePartnerTransactionFee({
      domain: 'MARKETPLACE_SALE', grossAmountKzt: 10_000, supplierTier: 'STRATEGIC',
    })).toThrow(/explicitly approved/);
  });

  it('calculates academy splits by acquisition source', () => {
    expect(resolveAcademyRevenueSplit('LECTURER_OWN_AUDIENCE')).toEqual({
      policyVersion: '1.3', dentVisionBps: 1_000, lecturerBps: 9_000,
    });
    expect(resolveAcademyRevenueSplit('DENTVISION_ACQUISITION').dentVisionBps).toBe(2_500);
    expect(resolveAcademyRevenueSplit('DENTVISION_FULL_SERVICE').dentVisionBps).toBe(3_000);
  });

  it('rejects invalid gross amounts', () => {
    expect(() => calculatePartnerTransactionFee({ domain: 'DIAGNOSTIC_STUDY', grossAmountKzt: 0 }))
      .toThrow(/positive safe integer/);
  });

  it('shows effective rate when minimum fee applies', () => {
    const snapshot = calculatePartnerTransactionFee({ domain: 'MEDICAL_ANALYSIS', grossAmountKzt: 1_000 });
    expect(snapshot.commissionKzt).toBe(150);
    expect(snapshot.effectiveRateBps).toBe(1_500);
    expect(snapshot.partnerNetBeforeExternalDeductionsKzt).toBe(850);
  });

  it('caps minimum fees at gross across diagnostic, medical-lab and dental-lab sales', () => {
    const snapshots = [
      calculatePartnerTransactionFee({ domain: 'DIAGNOSTIC_STUDY', grossAmountKzt: 100 }),
      calculatePartnerTransactionFee({ domain: 'MEDICAL_ANALYSIS', grossAmountKzt: 100 }),
      calculatePartnerTransactionFee({ domain: 'DENTAL_LAB_CASE', grossAmountKzt: 100, monthlyOrganizationGmvKzt: 0 }),
    ];

    for (const snapshot of snapshots) {
      expect(snapshot.commissionKzt).toBe(100);
      expect(snapshot.partnerNetBeforeExternalDeductionsKzt).toBe(0);
      expect(snapshot.commissionKzt).toBeLessThanOrEqual(snapshot.grossAmountKzt);
    }
  });
});


describe('partner branch subscription quote v1.3', () => {
  it('uses only the approved monthly branch prices', () => {
    expect(calculatePartnerBranchSubscriptionQuote({
      vertical: 'DIAGNOSTIC_3D', organizationActivated: true, activeBillableBranchCount: 1,
    })).toMatchObject({ unitPriceKzt: 49_900, billableBranchCount: 1, monthlyTotalKzt: 49_900, currency: 'KZT' });

    expect(calculatePartnerBranchSubscriptionQuote({
      vertical: 'MEDICAL_ANALYSIS', organizationActivated: true, activeBillableBranchCount: 1,
    })).toMatchObject({ unitPriceKzt: 19_900, billableBranchCount: 1, monthlyTotalKzt: 19_900, currency: 'KZT' });

    expect(calculatePartnerBranchSubscriptionQuote({
      vertical: 'DENTAL_LAB', organizationActivated: true, activeBillableBranchCount: 1,
    })).toMatchObject({ unitPriceKzt: 29_900, billableBranchCount: 1, monthlyTotalKzt: 29_900, currency: 'KZT' });
  });

  it('applies the one-branch minimum only to an activated organization', () => {
    const activeWithoutRegisteredBranches = calculatePartnerBranchSubscriptionQuote({
      vertical: 'DIAGNOSTIC_3D', organizationActivated: true, activeBillableBranchCount: 0,
    });
    expect(activeWithoutRegisteredBranches.billableBranchCount).toBe(1);
    expect(activeWithoutRegisteredBranches.monthlyTotalKzt).toBe(49_900);

    const inactive = calculatePartnerBranchSubscriptionQuote({
      vertical: 'DIAGNOSTIC_3D', organizationActivated: false, activeBillableBranchCount: 4,
    });
    expect(inactive.billableBranchCount).toBe(0);
    expect(inactive.monthlyTotalKzt).toBe(0);
  });

  it('multiplies by all active billable branches without rounding or overflow', () => {
    const quote = calculatePartnerBranchSubscriptionQuote({
      vertical: 'MEDICAL_ANALYSIS', organizationActivated: true, activeBillableBranchCount: 3,
    });
    expect(quote.billableBranchCount).toBe(3);
    expect(quote.monthlyTotalKzt).toBe(59_700);
    expect(quote.policyVersion).toBe('1.3');
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid active branch count %s',
    (activeBillableBranchCount) => {
      expect(() => calculatePartnerBranchSubscriptionQuote({
        vertical: 'DENTAL_LAB', organizationActivated: true, activeBillableBranchCount,
      })).toThrow(/non-negative safe integer/);
    },
  );

  it('rejects a total outside the safe integer KZT range', () => {
    expect(() => calculatePartnerBranchSubscriptionQuote({
      vertical: 'DIAGNOSTIC_3D',
      organizationActivated: true,
      activeBillableBranchCount: Number.MAX_SAFE_INTEGER,
    })).toThrow(/safe KZT amount range/);
  });
});


describe('partner economics publication metadata', () => {
  it('matches the approved policy release', () => {
    expect(PARTNER_ECONOMICS_POLICY_VERSION).toBe('1.3');
    expect(PARTNER_ECONOMICS_POLICY_EFFECTIVE_DATE).toBe('2026-11-27');
  });
});
