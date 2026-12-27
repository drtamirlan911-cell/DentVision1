import { describe, expect, it } from 'vitest';
import { normalizeKazakhstanLegalIdentifiers } from './kazakhstanLegalIdentifiers.js';

describe('normalizeKazakhstanLegalIdentifiers', () => {
  it('normalizes valid BIN, Kazakhstan IBAN and contact email', () => {
    expect(normalizeKazakhstanLegalIdentifiers({
      bin: '123 456 789 012',
      iban: 'kz12 3456 7890 1234 5678',
      email: ' LEGAL@EXAMPLE.KZ ',
    })).toEqual({
      ok: true,
      bin: '123456789012',
      iban: 'KZ123456789012345678',
      email: 'legal@example.kz',
    });
  });

  it('rejects malformed BIN and IIN values', () => {
    for (const bin of ['', '12345678901', '1234567890123', '12345678901A']) {
      const result = normalizeKazakhstanLegalIdentifiers({ bin, iban: 'KZ123456789012345678' });
      expect(result).toMatchObject({ ok: false, code: 'LEGAL_BIN_INVALID' });
    }
  });

  it('rejects non-Kazakhstan or malformed IBAN values', () => {
    for (const iban of ['', 'KZ123', 'US123456789012345678', 'KZ12345678901234567A']) {
      const result = normalizeKazakhstanLegalIdentifiers({ bin: '123456789012', iban });
      expect(result).toMatchObject({ ok: false, code: 'LEGAL_IBAN_INVALID' });
    }
  });

  it('rejects malformed optional email without converting an empty email into an error', () => {
    expect(normalizeKazakhstanLegalIdentifiers({
      bin: '123456789012', iban: 'KZ123456789012345678', email: 'not-an-email',
    })).toMatchObject({ ok: false, code: 'LEGAL_EMAIL_INVALID' });
    expect(normalizeKazakhstanLegalIdentifiers({
      bin: '123456789012', iban: 'KZ123456789012345678', email: '',
    })).toMatchObject({ ok: true, email: '' });
  });
});
