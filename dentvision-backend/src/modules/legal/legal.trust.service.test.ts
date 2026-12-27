import { describe, expect, it } from 'vitest';
import { hashKazakhstanEdsSigningPayload, hasVerifiedKazakhstanEds } from './legal.trust.service.js';

describe('hasVerifiedKazakhstanEds', () => {
  const signedDocument = {
    id: 'legal-document-01',
    documentNumber: 'DV-2026-00001',
    partnerId: 'legal-partner-01',
    templateId: 'legal-template-01',
    version: 3,
    content: 'Exact legal document content, including all clauses and party details.',
  };

  const evidence = {
    ...signedDocument,
    status: 'PUBLISHED',
    ecpStatus: 'signed',
    ecpProvider: 'NCALayer',
    ecpCertSerial: 'cert-serial-123',
    ecpSignature: 'base64-eds-signature',
    ecpSignedAt: '2026-12-27T12:00:00.000Z',
    ecpVerificationStatus: 'VERIFIED',
    ecpVerifiedAt: '2026-12-27T12:00:02.000Z',
    ecpCertificateFingerprint: 'c'.repeat(64),
    ecpSignedPayloadHash: hashKazakhstanEdsSigningPayload(signedDocument),
  };

  it('requires backend-verified signature, certificate and exact signed document payload', () => {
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

  it('rejects a signature replayed against changed content, version or ownership', () => {
    expect(hasVerifiedKazakhstanEds({ ...evidence, content: 'Edited after signature' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, version: evidence.version + 1 })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, partnerId: 'another-partner' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, templateId: 'another-template' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, documentNumber: 'DV-2026-99999' })).toBe(false);
  });

  it('rejects DentVision click-wrap, missing signing identity, or incomplete timestamps', () => {
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'DentVision Electronic Acceptance' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpProvider: 'Signature Gateway' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpCertSerial: null })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignature: '' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpSignedAt: 'not-a-date' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, ecpStatus: 'accepted' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, status: 'DRAFT' })).toBe(false);
    expect(hasVerifiedKazakhstanEds({ ...evidence, content: null })).toBe(false);
  });
});
