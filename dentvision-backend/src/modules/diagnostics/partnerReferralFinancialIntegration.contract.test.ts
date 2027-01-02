import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const route = readFileSync(`${ROOT}/dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts`, 'utf8');
const service = readFileSync(`${ROOT}/dentvision-backend/src/modules/diagnostics/diagnostics.service.ts`, 'utf8');
const settlement = readFileSync(`${ROOT}/dentvision-backend/src/modules/diagnostics/settlement.service.ts`, 'utf8');
const economics = readFileSync(`${ROOT}/dentvision-backend/src/modules/finance/partner-economics.service.ts`, 'utf8');
const finance = readFileSync(`${ROOT}/dentvision-backend/src/modules/finance/partner-finance-ledger.service.ts`, 'utf8');
const paymentSource = readFileSync(`${ROOT}/dentvision-backend/src/modules/finance/partnerPaymentSource.ts`, 'utf8');

describe('partner referral financial lifecycle contract', () => {
  it('locks partner referral price in status and cashier transitions', () => {
    expect(service).toContain('resolveAgreedPrice(cost)');
    expect(route).toContain('resolvePartnerReferralPaymentCost');
    expect(route).toContain('PARTNER_AGREED_PRICE_MISMATCH');
    expect(route).toContain('priceMinorSnapshot: referral.partnerPriceMinorSnapshot');
  });

  it('uses the exact historical agreement version and signed commission BPS', () => {
    expect(settlement).toContain('resolveReferralAgreementCommissionBps');
    expect(settlement).toContain('partnerAgreementVersion');
    expect(settlement).toContain('agreementCommissionBps');
    expect(settlement).toContain('db.partnerAgreement.findUnique');
    expect(economics).toContain('hasAgreementCommission');
  });

  it('posts only the actual confirmed partner-referral cashier payment', () => {
    expect(settlement).toContain("refType: 'partner_referral_cash'");
    expect(settlement).toContain('paymentSource: PARTNER_PAYMENT_SOURCES.REFERRAL_CASH');
    expect(settlement).toContain('paymentId: receipt.id');
    expect(economics).toContain('resolvePartnerPaymentSourceIdentity(input.vertical, paymentSource)');
    expect(paymentSource).toContain("sellerType: 'PARTNER', refType: 'partner_referral_cash'");
  });

  it('validates refunds against the source type persisted on the original economics transaction', () => {
    expect(finance).toContain('originalMeta.paymentSource');
    expect(finance).toContain('resolvePartnerPaymentSourceIdentity(input.vertical, sourceKind)');
    expect(finance).toContain('paymentSourceForMeta(sourceMeta)');
  });
});
