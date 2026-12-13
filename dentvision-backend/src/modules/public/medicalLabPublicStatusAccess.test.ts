import { describe, expect, it } from 'vitest';
import {
  createMedicalLabPublicStatusCredential,
  verifyMedicalLabPublicStatusCredential,
} from './medicalLabPublicStatusAccess.js';

describe('medical-lab public result access credential', () => {
  it('issues a high-entropy customer credential and persists only its hash', () => {
    const credential = createMedicalLabPublicStatusCredential();
    expect(credential.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(credential.accessTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(credential.accessTokenHash).not.toContain(credential.accessToken);
    expect(verifyMedicalLabPublicStatusCredential(credential.accessToken, credential.accessTokenHash)).toBe(true);
  });

  it('rejects wrong, malformed, missing and tampered credentials', () => {
    const credential = createMedicalLabPublicStatusCredential();
    expect(verifyMedicalLabPublicStatusCredential('wrong-token', credential.accessTokenHash)).toBe(false);
    expect(verifyMedicalLabPublicStatusCredential('', credential.accessTokenHash)).toBe(false);
    expect(verifyMedicalLabPublicStatusCredential(null, credential.accessTokenHash)).toBe(false);
    expect(verifyMedicalLabPublicStatusCredential(credential.accessToken, 'not-a-hash')).toBe(false);
    expect(verifyMedicalLabPublicStatusCredential(credential.accessToken, '0'.repeat(64))).toBe(false);
  });

  it('issues independent credentials for different customers', () => {
    const first = createMedicalLabPublicStatusCredential();
    const second = createMedicalLabPublicStatusCredential();
    expect(first.accessToken).not.toBe(second.accessToken);
    expect(first.accessTokenHash).not.toBe(second.accessTokenHash);
    expect(verifyMedicalLabPublicStatusCredential(first.accessToken, second.accessTokenHash)).toBe(false);
  });
});
