import { describe, expect, it } from 'vitest';
import { canUseLegacyAiFallback } from './legacyAiFallbackPolicy.js';

describe('legacy AI fallback policy', () => {
  it('keeps the guest product concierge fallback available', () => {
    expect(canUseLegacyAiFallback({ isGuest: true, verifiedClinicWideAccess: false })).toBe(true);
  });

  it('allows only a DB-verified clinic-wide owner or admin without an active branch', () => {
    expect(canUseLegacyAiFallback({ isGuest: false, verifiedClinicWideAccess: true })).toBe(true);
  });

  it.each([
    'branch-scoped owner',
    'branch-scoped admin',
    'doctor',
    'assistant',
    'manager',
    'receptionist',
    'cashier',
    'medical-lab operator',
    'supplier',
    'lecturer',
    'platform support',
  ])('fails closed for %s when clinic-wide access is not verified', () => {
    expect(canUseLegacyAiFallback({ isGuest: false, verifiedClinicWideAccess: false })).toBe(false);
  });
});
