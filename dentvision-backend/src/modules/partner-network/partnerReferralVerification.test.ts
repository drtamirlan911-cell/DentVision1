import { describe, expect, it } from 'vitest';
import { canExchangeClinicalReferralData } from './partnerReferralVerification.js';

describe('partner referral organization verification boundary', () => {
  it('keeps legacy organizations without lifecycle markers compatible', () => {
    expect(canExchangeClinicalReferralData(null)).toBe(true);
    expect(canExchangeClinicalReferralData({})).toBe(true);
    expect(canExchangeClinicalReferralData({ legacySetting: true })).toBe(true);
  });

  it('blocks patient referrals while a self-service organization is pending', () => {
    expect(canExchangeClinicalReferralData({
      lifecycle: 'PENDING_VERIFICATION',
      verification: 'PENDING',
      ecosystemVisible: false,
    })).toBe(false);
  });

  it('blocks after owner signature until platform and legal verification is complete', () => {
    expect(canExchangeClinicalReferralData({
      lifecycle: 'SIGNATURE_PENDING',
      verification: 'OWNER_SIGNED',
      ecosystemVisible: false,
    })).toBe(false);
  });

  it('does not trust a single positive flag or a partially updated lifecycle', () => {
    expect(canExchangeClinicalReferralData({ verification: 'APPROVED' })).toBe(false);
    expect(canExchangeClinicalReferralData({ lifecycle: 'ACTIVE_VERIFIED', ecosystemVisible: true })).toBe(false);
    expect(canExchangeClinicalReferralData({
      lifecycle: 'ACTIVE_VERIFIED', verification: 'APPROVED', ecosystemVisible: false,
    })).toBe(false);
  });

  it('allows clinical exchange only after all three approval signals agree', () => {
    expect(canExchangeClinicalReferralData({
      lifecycle: 'ACTIVE_VERIFIED',
      verification: 'APPROVED',
      ecosystemVisible: true,
    })).toBe(true);
  });
});
