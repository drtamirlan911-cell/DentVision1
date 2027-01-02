import { describe, expect, it } from 'vitest';
import { PARTNER_PAYMENT_SOURCES, resolvePartnerPaymentSourceIdentity } from './partnerPaymentSource.js';

describe('partner economics payment-source identity', () => {
  it('keeps standard order payments on their existing vertical identity', () => {
    expect(resolvePartnerPaymentSourceIdentity('DIAGNOSTIC_3D')).toEqual({ domain: 'diagnostics', sellerType: 'DIAGNOSTIC_CENTER', refType: 'diagnostic_booking' });
    expect(resolvePartnerPaymentSourceIdentity('MEDICAL_ANALYSIS')).toEqual({ domain: 'medical_lab', sellerType: 'LABORATORY', refType: 'medical_lab_order' });
    expect(resolvePartnerPaymentSourceIdentity('DENTAL_LAB')).toEqual({ domain: 'dental_lab', sellerType: 'LABORATORY', refType: 'dental_lab_order' });
  });
  it('validates partner-referral cash receipts for diagnostic and medical-lab referrals only', () => {
    expect(resolvePartnerPaymentSourceIdentity('DIAGNOSTIC_3D', PARTNER_PAYMENT_SOURCES.REFERRAL_CASH)).toEqual({ domain: 'diagnostics', sellerType: 'PARTNER', refType: 'partner_referral_cash' });
    expect(resolvePartnerPaymentSourceIdentity('MEDICAL_ANALYSIS', PARTNER_PAYMENT_SOURCES.REFERRAL_CASH)).toEqual({ domain: 'diagnostics', sellerType: 'PARTNER', refType: 'partner_referral_cash' });
    expect(resolvePartnerPaymentSourceIdentity('DENTAL_LAB', PARTNER_PAYMENT_SOURCES.REFERRAL_CASH)).toBeNull();
  });
});