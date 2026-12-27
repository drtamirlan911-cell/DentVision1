import { describe, expect, it } from 'vitest';
import { hasVerifiedKazakhstanEds } from './legal.trust.service.js';

describe('hasVerifiedKazakhstanEds', () => {
  const evidence = {
    status: 'PUBLISHED',
    ecpStatus: 'signed',
    ecpProvider: 'NCALayer',
    ecpCertSerial: 'cert-serial-123',
    ecpSignature: 'base64-eds-signature',
    ecpSignedAt: '2026-12-27T12:00:00.000Z',
    ecpVerificationStatus: 'VERIFIED',
    ecpVerifiedAt: '2026-12-27T12:00:02.000Z',
    ecpCertificateFingerprint: 'c'.repeat(64),
    ecpSignedPayloadHash: 'd'.repeat(64),
  };

  it('requires backend-verified signature, certificate and signed-payload evidence', () => {
    expect(hasVerifiedKazakhstanEds(evidence)).toBe(true);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'eGov' })).toBe(true);
    expect(hasVerifiedKazakhstanEds({
      ecpStatus: evidence.ecpStatus,
      ecpProvider: evidence.ecpProvider,
      ecpCertSerial: evidence.ecpCertSerial,
      ecpSignature: evidence.ecpSignature,
      ecpSignedAt: evidence.ecpSignedAt,
    })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpVerificationStatus: 'PENDING' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpCertificateFingerprint: 'invalid' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignedPayloadHash: null })).toBe(false);
  });

  it('rejects DentVision click-wrap, missing certificate evidence, or incomplete timestamps', () => {
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'DentVision Electronic Acceptance' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'Signature Gateway' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpCertSerial: null })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignature: '' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignedAt: 'not-a-date' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpStatus: 'accepted' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, status: 'DRAFT' })).toBe(false);
  });
});
