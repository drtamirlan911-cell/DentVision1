export type KazakhstanLegalIdentifierErrorCode =
  | 'LEGAL_BIN_INVALID'
  | 'LEGAL_IBAN_INVALID'
  | 'LEGAL_EMAIL_INVALID';

export type KazakhstanLegalIdentifierResult =
  | {
      ok: true;
      bin: string;
      iban: string;
      email: string;
    }
  | {
      ok: false;
      code: KazakhstanLegalIdentifierErrorCode;
      error: string;
    };

/**
 * Normalize and validate the identifiers used in Kazakhstan legal packages.
 * This is format validation only; it does not verify the entity in a registry,
 * IBAN ownership, or the signatory's legal authority.
 */
export function normalizeKazakhstanLegalIdentifiers(input: {
  bin: unknown;
  iban: unknown;
  email?: unknown;
}): KazakhstanLegalIdentifierResult {
  const bin = String(input.bin ?? '').replace(/\s+/g, '');
  const iban = String(input.iban ?? '').replace(/\s+/g, '').toUpperCase();
  const email = String(input.email ?? '').trim().toLowerCase();

  if (!/^\d{12}$/.test(bin)) {
    return {
      ok: false,
      code: 'LEGAL_BIN_INVALID',
      error: 'БИН/ИИН должен содержать ровно 12 цифр.',
    };
  }

  if (!/^KZ\d{2}[0-9A-Z]{3}\d{13}$/.test(iban)) {
    return {
      ok: false,
      code: 'LEGAL_IBAN_INVALID',
      error: 'IBAN должен иметь формат Казахстана: KZ и 18 буквенно-цифровых символов.',
    };
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      code: 'LEGAL_EMAIL_INVALID',
      error: 'Проверьте контактный email.',
    };
  }

  return { ok: true, bin, iban, email };
}
