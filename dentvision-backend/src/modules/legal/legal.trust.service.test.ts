import { describe, expect, it } from 'vitest';
import { hasVerifiedKazakhstanEds } from './legal.trust.service.js';

describe('hasVerifiedKazakhstanEds', () => {
  const evidence = {
    ecpStatus: 'signed',
    ecpProvider: 'NCALayer',
    ecpCertSerial: 'cert-serial-123',
    ecpSignature: 'base64-eds-signature',
    ecpSignedAt: '2026-12-27T12:00:00.000Z',
  };

  it('accepts complete evidence from a configured Kazakhstan EDS provider', () => {
    expect(hasVerifiedKazakhstanEds(evidence)).toBe(true);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'eGov' })).toBe(true);
  });

  it('rejects DentVision click-wrap, missing certificate evidence, or incomplete timestamps', () => {
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'DentVision Electronic Acceptance' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'Signature Gateway' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpCertSerial: null })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignature: '' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignedAt: 'not-a-date' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpStatus: 'accepted' })).toBe(false);
  });
});
