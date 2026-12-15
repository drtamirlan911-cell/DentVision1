import { describe, expect, it } from 'vitest';
import { createDentalLabQuoteAccessCredential, verifyDentalLabQuoteAccessCredential } from './dentalLabQuoteAccess.js';

describe('external dental-practice quote access', () => {
  it('creates a one-time high-entropy credential and stores a hash only', () => {
    const credential = createDentalLabQuoteAccessCredential();
    expect(credential.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(credential.accessTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyDentalLabQuoteAccessCredential(credential.accessToken, credential.accessTokenHash)).toBe(true);
  });
  it('rejects missing, malformed, wrong and tampered credentials', () => {
    const credential = createDentalLabQuoteAccessCredential();
    expect(verifyDentalLabQuoteAccessCredential('', credential.accessTokenHash)).toBe(false);
    expect(verifyDentalLabQuoteAccessCredential(null, credential.accessTokenHash)).toBe(false);
    expect(verifyDentalLabQuoteAccessCredential('wrong-token', credential.accessTokenHash)).toBe(false);
    expect(verifyDentalLabQuoteAccessCredential(credential.accessToken, '0'.repeat(64))).toBe(false);
  });
});
