import { describe, expect, it } from 'vitest';
import { areSupplierDocumentsVerified } from './supplierDocumentVerification.js';

describe('supplier document verification gate', () => {
  it('does not verify a company with no documents', () => {
    expect(areSupplierDocumentsVerified([])).toBe(false);
  });

  it('does not verify a company while any submitted document is unverified', () => {
    expect(areSupplierDocumentsVerified([{ verified: true }, { verified: false }])).toBe(false);
    expect(areSupplierDocumentsVerified([{ verified: false }])).toBe(false);
  });

  it('allows verification only after every submitted document is confirmed', () => {
    expect(areSupplierDocumentsVerified([{ verified: true }])).toBe(true);
    expect(areSupplierDocumentsVerified([{ verified: true }, { verified: true }])).toBe(true);
  });
});
