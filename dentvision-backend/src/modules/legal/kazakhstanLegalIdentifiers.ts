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
/**
 * Verify the Kazakhstan IBAN check digits using ISO 7064 MOD 97-10.
 * Process one expanded character at a time so large values never lose
 * integer precision in JavaScript.
 */
export function hasValidKazakhstanIbanChecksum(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;

  for (const character of rearranged) {
    const expanded = character >= 'A' && character <= 'Z'
      ? String(character.charCodeAt(0) - 55)
      : character;
    for (const digit of expanded) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }

  return remainder === 1;
}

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
      error: 'IBAN должен соответствовать структуре Казахстана и контрольным цифрам MOD 97-10.',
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
