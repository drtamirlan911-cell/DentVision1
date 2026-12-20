export const SUPPLIER_REGISTRATION_KINDS = [
  'MANUFACTURER',
  'DISTRIBUTOR',
  'SUPPLIER',
  'BRAND_REPRESENTATIVE',
] as const;

export type SupplierRegistrationKind = typeof SUPPLIER_REGISTRATION_KINDS[number];

export type SupplierRegistrationInput = {
  name: string;
  kind: SupplierRegistrationKind;
  bin?: string;
  legalAddress?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
};

export type SupplierRegistrationParseResult =
  | { ok: true; data: SupplierRegistrationInput }
  | { ok: false; error: string };

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function optionalText(value: unknown, maxLength: number, field: string): string | undefined {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'string') throw new Error(`${field}: строковое значение недопустимо`);
  const normalized = value.trim();
  if (!normalized) return undefined;
  if (normalized.length > maxLength || hasControlCharacters(normalized)) {
    throw new Error(`${field}: превышена допустимая длина или формат поля`);
  }
  return normalized;
}

/** Validate a public self-service supplier registration before provisioning records. */
export function parseSupplierRegistrationInput(input: unknown): SupplierRegistrationParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Передайте данные компании' };
  }

  const value = input as Record<string, unknown>;
  try {
    const name = optionalText(value.name, 160, 'Название компании');
    if (!name || name.length < 2) {
      return { ok: false, error: 'Название компании должно содержать от 2 до 160 символов' };
    }

    const rawKind = value.kind == null || value.kind === ''
      ? 'SUPPLIER'
      : String(value.kind).trim().toUpperCase();
    if (!SUPPLIER_REGISTRATION_KINDS.includes(rawKind as SupplierRegistrationKind)) {
      return { ok: false, error: 'Выберите допустимый тип компании' };
    }

    const rawBin = optionalText(value.bin, 32, 'БИН');
    const bin = rawBin ? rawBin.replace(/[\s-]/g, '') : undefined;
    if (bin && !/^\d{12}$/.test(bin)) {
      return { ok: false, error: 'БИН должен содержать 12 цифр' };
    }

    const legalAddress = optionalText(value.legalAddress, 240, 'Юридический адрес');
    const contactPerson = optionalText(value.contactPerson, 120, 'Контактное лицо');

    const rawPhone = optionalText(value.phone, 32, 'Телефон');
    const phone = rawPhone?.replace(/[\s()-]/g, '');
    if (phone && (!/^\+?\d{7,15}$/.test(phone) || phone.replace(/\D/g, '').length < 7)) {
      return { ok: false, error: 'Укажите корректный телефон с кодом страны' };
    }

    const rawEmail = optionalText(value.email, 254, 'Email');
    const email = rawEmail?.toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return { ok: false, error: 'Укажите корректный email' };
    }

    return {
      ok: true,
      data: {
        name,
        kind: rawKind as SupplierRegistrationKind,
        ...(bin && { bin }),
        ...(legalAddress && { legalAddress }),
        ...(contactPerson && { contactPerson }),
        ...(phone && { phone }),
        ...(email && { email }),
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Некорректные данные компании' };
  }
}
