import { describe, expect, it } from 'vitest';
import { parseSupplierRegistrationInput } from './supplierRegistration.js';

describe('supplier self-service registration input', () => {
  it('normalizes optional company details and defaults to SUPPLIER', () => {
    expect(parseSupplierRegistrationInput({
      name: '  Dental Supply LLP  ',
      bin: '123 456 789 012',
      phone: '+7 (700) 123-45-67',
      email: ' SALES@EXAMPLE.KZ ',
      legalAddress: 'Almaty, Abay 1',
    })).toEqual({
      ok: true,
      data: {
        name: 'Dental Supply LLP',
        kind: 'SUPPLIER',
        bin: '123456789012',
        phone: '+77001234567',
        email: 'sales@example.kz',
        legalAddress: 'Almaty, Abay 1',
      },
    });
  });

  it('accepts only the supplier kinds defined by the database enum', () => {
    expect(parseSupplierRegistrationInput({ name: 'Dental Lab', kind: 'MANUFACTURER' }).ok).toBe(true);
    expect(parseSupplierRegistrationInput({ name: 'Dental Lab', kind: 'BRAND_REPRESENTATIVE' }).ok).toBe(true);
    expect(parseSupplierRegistrationInput({ name: 'Dental Lab', kind: 'ADMIN' }).ok).toBe(false);
  });

  it('rejects invalid BIN, phone and email instead of storing arbitrary input', () => {
    expect(parseSupplierRegistrationInput({ name: 'Dental Supply', bin: '12345' }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'Dental Supply', phone: 'call me' }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'Dental Supply', email: 'not-an-email' }).ok).toBe(false);
  });

  it('rejects long, empty and control-character names', () => {
    expect(parseSupplierRegistrationInput({ name: '' }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'A' }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'x'.repeat(161) }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'Dental\nSupply' }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: `Dental${String.fromCharCode(0, 31, 127)}Supply` }).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'Dental Supply', email: `sales${String.fromCharCode(0)}@example.kz` }).ok).toBe(false);
  });

  it('requires an object body and bounds contact fields', () => {
    expect(parseSupplierRegistrationInput(null).ok).toBe(false);
    expect(parseSupplierRegistrationInput([]).ok).toBe(false);
    expect(parseSupplierRegistrationInput({ name: 'Dental Supply', contactPerson: 'x'.repeat(121) }).ok).toBe(false);
  });
});
