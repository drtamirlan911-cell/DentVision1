import { describe, expect, it } from 'vitest';
import { normalizeKazakhstanLegalIdentifiers } from './kazakhstanLegalIdentifiers.js';

describe('normalizeKazakhstanLegalIdentifiers', () => {
  it('normalizes valid BIN, Kazakhstan IBAN and contact email', () => {
    expect(normalizeKazakhstanLegalIdentifiers({
      bin: '123 456 789 012',
      iban: 'kz55 1231 2345 6456 7891',
      email: ' LEGAL@EXAMPLE.KZ ',
    })).toEqual({
      ok: true,
      bin: '123456789012',
      iban: 'KZ551231234564567891',
      email: 'legal@example.kz',
    });
  });

  it('rejects malformed BIN and IIN values', () => {
    for (const bin of ['', '12345678901', '1234567890123', '12345678901A']) {
      const result = normalizeKazakhstanLegalIdentifiers({ bin, iban: 'KZ551231234564567891' });
      expect(result).toMatchObject({ ok: false, code: 'LEGAL_BIN_INVALID' });
    }
  });

  it('rejects non-Kazakhstan or malformed IBAN values', () => {
    for (const iban of ['', 'KZ123', 'US551231234564567891', 'KZ12345678901234567A', 'KZ551231234564567892']) {
      const result = normalizeKazakhstanLegalIdentifiers({ bin: '123456789012', iban });
      expect(result).toMatchObject({ ok: false, code: 'LEGAL_IBAN_INVALID' });
    }
  });

  it('rejects malformed optional email without converting an empty email into an error', () => {
    expect(normalizeKazakhstanLegalIdentifiers({
      bin: '123456789012', iban: 'KZ551231234564567891', email: 'not-an-email',
    })).toMatchObject({ ok: false, code: 'LEGAL_EMAIL_INVALID' });
    expect(normalizeKazakhstanLegalIdentifiers({
      bin: '123456789012', iban: 'KZ551231234564567891', email: '',
    })).toMatchObject({ ok: true, email: '' });
  });
});
