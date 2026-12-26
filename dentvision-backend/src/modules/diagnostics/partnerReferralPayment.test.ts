import { describe, expect, it } from 'vitest';
import { resolvePartnerReferralPaymentCost } from './partnerReferralPayment.js';

describe('partner referral agreed-price payment resolver', () => {
  it('uses the stored tiyn snapshot when a cashier omits the amount', () => {
    expect(resolvePartnerReferralPaymentCost({ priceMinorSnapshot: 123456n, existingCost: '9000.00', allowZero: false })).toEqual({ ok: true, amountMinor: 123456n, costTenge: '1234.56' });
  });
  it('rejects a cashier amount that differs from the bilateral snapshot', () => {
    expect(resolvePartnerReferralPaymentCost({ requestedCost: '1200', priceMinorSnapshot: 123456n, allowZero: false })).toMatchObject({ ok: false, code: 'PARTNER_AGREED_PRICE_MISMATCH' });
  });
  it('accepts the exact agreed amount and keeps legacy unsnapshotted pricing editable', () => {
    expect(resolvePartnerReferralPaymentCost({ requestedCost: '1234.56', priceMinorSnapshot: 123456n, allowZero: false })).toMatchObject({ ok: true, amountMinor: 123456n });
    expect(resolvePartnerReferralPaymentCost({ requestedCost: '500.25', existingCost: '100', allowZero: false })).toMatchObject({ ok: true, costTenge: '500.25' });
  });
  it('allows a zero-price agreement only in flows that explicitly allow zero', () => {
    expect(resolvePartnerReferralPaymentCost({ priceMinorSnapshot: 0n, allowZero: true })).toMatchObject({ ok: true, amountMinor: 0n, costTenge: '0.00' });
    expect(resolvePartnerReferralPaymentCost({ priceMinorSnapshot: 0n, allowZero: false })).toMatchObject({ ok: false, code: 'INVALID_AMOUNT' });
  });
});