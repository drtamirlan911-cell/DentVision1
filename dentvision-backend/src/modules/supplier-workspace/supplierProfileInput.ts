const PROFILE_FIELDS = new Set([
  'name',
  'bin',
  'legalAddress',
  'city',
  'contactPerson',
  'phone',
  'email',
]);

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export type SupplierProfilePatch = {
  name?: string;
  bin?: string | null;
  legalAddress?: string | null;
  city?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type SupplierProfileParseResult =
  | { ok: true; data: SupplierProfilePatch }
  | { ok: false; error: string };

function optionalProfileText(
  value: unknown,
  field: string,
  maxLength: number,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: `${field}: ожидается строка` };
  const normalized = value.trim().normalize('NFC');
  if (!normalized) return { ok: true, value: null };
  if (normalized.length > maxLength || hasControlCharacters(normalized)) {
    return { ok: false, error: `${field}: превышена допустимая длина или содержит недопустимые символы` };
  }
  return { ok: true, value: normalized };
}

/** Strict allow-list parser for the supplier's editable company profile. */
export function parseSupplierProfilePatch(input: unknown): SupplierProfileParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Передайте поля профиля компании' };
  }

  const source = input as Record<string, unknown>;
  const keys = Object.keys(source);
  if (keys.length === 0) return { ok: false, error: 'Укажите хотя бы одно поле профиля' };
  const unknown = keys.find((key) => !PROFILE_FIELDS.has(key));
  if (unknown) return { ok: false, error: `Поле «${unknown}» нельзя изменять через профиль компании` };

  const data: SupplierProfilePatch = {};
  for (const [key, maxLength] of [
    ['name', 160],
    ['bin', 32],
    ['legalAddress', 240],
    ['city', 100],
    ['contactPerson', 120],
    ['phone', 32],
    ['email', 254],
  ] as const) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const parsed = optionalProfileText(source[key], key, maxLength);
    if (parsed.ok === false) return { ok: false, error: parsed.error };

    const value = parsed.value;
    if (key === 'name') {
      if (!value || value.length < 2) {
        return { ok: false, error: 'Название компании должно содержать от 2 до 160 символов' };
      }
      data.name = value;
    } else if (key === 'bin') {
      if (value === null) data.bin = null;
      else {
        const bin = value.replace(/[\\s-]/g, '');
        if (!/^\\d{12}$/.test(bin)) return { ok: false, error: 'БИН должен содержать 12 цифр' };
        data.bin = bin;
      }
    } else if (key === 'legalAddress') data.legalAddress = value;
    else if (key === 'city') data.city = value;
    else if (key === 'contactPerson') data.contactPerson = value;
    else if (key === 'phone') {
      if (value === null) data.phone = null;
      else {
        const phone = value.replace(/[\\s()-]/g, '');
        if (!/^\\+?\\d{7,15}$/.test(phone)) {
          return { ok: false, error: 'Укажите корректный телефон с кодом страны' };
        }
        data.phone = phone;
      }
    } else if (key === 'email') {
      if (value === null) data.email = null;
      else {
        const email = value.toLowerCase();
        if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) {
          return { ok: false, error: 'Укажите корректный email' };
        }
        data.email = email;
      }
    }
  }

  return { ok: true, data };
}
