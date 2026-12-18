import { describe, expect, it } from 'vitest';
import { areSupplierDocumentsVerified } from './supplierDocumentVerification.js';

type TestDocument = { verified: boolean; type: string; url: string };

const validDocument = (overrides: Partial<TestDocument> = {}): TestDocument => ({
  verified: true,
  type: 'registration_certificate',
  url: 'https://files.example.kz/company/registration.pdf',
  ...overrides,
});

describe('supplier document verification gate', () => {
  it('does not verify a company with no documents', () => {
    expect(areSupplierDocumentsVerified([])).toBe(false);
  });

  it('does not verify a company while any submitted document is unverified', () => {
    expect(areSupplierDocumentsVerified([validDocument(), validDocument({ verified: false })])).toBe(false);
    expect(areSupplierDocumentsVerified([validDocument({ verified: false })])).toBe(false);
  });

  it('does not verify legacy documents with unsupported types or unsafe links', () => {
    expect(areSupplierDocumentsVerified([validDocument({ type: 'legacy_unknown' })])).toBe(false);
    expect(areSupplierDocumentsVerified([validDocument({ url: 'http://files.example.kz/document.pdf' })])).toBe(false);
    expect(areSupplierDocumentsVerified([validDocument({ url: 'https://localhost/document.pdf' })])).toBe(false);
  });

  it('allows verification only after every submitted document is confirmed and valid', () => {
    expect(areSupplierDocumentsVerified([validDocument()])).toBe(true);
    expect(areSupplierDocumentsVerified([validDocument(), validDocument({ type: 'license', url: 'https://files.example.kz/license.pdf' })])).toBe(true);
  });
});
