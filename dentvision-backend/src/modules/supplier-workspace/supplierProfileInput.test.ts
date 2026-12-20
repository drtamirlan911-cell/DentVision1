import { describe, expect, it } from 'vitest';
import { parseSupplierProfilePatch } from './supplierProfileInput.js';

describe('supplier profile patch validation', () => {
  it('normalizes company identity and contact fields', () => {
    expect(parseSupplierProfilePatch({
      name: '  Dental Supply LLP  ',
      bin: '123 456 789 012',
      phone: '+7 (700) 123-45-67',
      email: ' SALES@EXAMPLE.KZ ',
      city: ' Алматы ',
      legalAddress: 'Almaty, Abay 1',
    })).toEqual({
      ok: true,
      data: {
        name: 'Dental Supply LLP',
        bin: '123456789012',
        phone: '+77001234567',
        email: 'sales@example.kz',
        city: 'Алматы',
        legalAddress: 'Almaty, Abay 1',
      },
    });
  });

  it('allows a contact-only partial update and explicit null to clear optional fields', () => {
    expect(parseSupplierProfilePatch({ phone: '+77001234567' })).toEqual({
      ok: true,
      data: { phone: '+77001234567' },
    });
    expect(parseSupplierProfilePatch({ city: null, email: '' })).toEqual({
      ok: true,
      data: { city: null, email: null },
    });
  });

  it('rejects invalid BIN, phone, email and empty legal name', () => {
    expect(parseSupplierProfilePatch({ bin: '12345' }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ phone: 'call me' }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ email: 'not-email' }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ name: ' ' }).ok).toBe(false);
  });

  it('rejects unknown, system-controlled and empty fields', () => {
    expect(parseSupplierProfilePatch({ status: 'verified' }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ commissionRate: 0 }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ isActive: false }).ok).toBe(false);
    expect(parseSupplierProfilePatch({}).ok).toBe(false);
  });

  it('rejects control characters and oversized input', () => {
    expect(parseSupplierProfilePatch({ name: `Dental${String.fromCharCode(0, 31, 127)}Supply` }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ name: `Dental${String.fromCharCode(10)}Supply` }).ok).toBe(false);
    expect(parseSupplierProfilePatch({ legalAddress: 'x'.repeat(241) }).ok).toBe(false);
    expect(parseSupplierProfilePatch(null).ok).toBe(false);
  });
});
