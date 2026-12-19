export type DiagnosticRegistrationType = 'center' | 'laboratory';

export interface DiagnosticRegistrationRequestInput {
  type: DiagnosticRegistrationType;
  name: string;
  city?: string;
  address?: string;
  phone?: string;
  email?: string;
  comment?: string;
}

function boundedText(value: unknown, maxLength: number): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) return undefined;
  return normalized.length <= maxLength ? normalized : null;
}

/** Strict public allow-list for partner onboarding; it never accepts ownership or status fields. */
export function parseDiagnosticRegistrationRequest(value: unknown): DiagnosticRegistrationRequestInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const raw = value as Record<string, unknown>;
  const allowedKeys = new Set(['type', 'name', 'city', 'address', 'phone', 'email', 'comment']);
  if (Object.keys(raw).some((key) => !allowedKeys.has(key))) return null;

  const type = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  if (type !== 'center' && type !== 'laboratory') return null;

  const name = boundedText(raw.name, 160);
  if (!name || name.length < 2) return null;

  const city = boundedText(raw.city, 100);
  const address = boundedText(raw.address, 240);
  const phone = boundedText(raw.phone, 32);
  const emailValue = boundedText(raw.email, 254);
  const comment = boundedText(raw.comment, 2000);
  if (city === null || address === null || phone === null || emailValue === null || comment === null) return null;

  if (phone && !/^\+?[\d\s().-]+$/.test(phone)) return null;
  const phoneDigits = phone ? phone.replace(/\D/g, '') : '';
  if (phone && (phoneDigits.length < 10 || phoneDigits.length > 15)) return null;

  const email = emailValue?.toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (!phone && !email) return null;

  return {
    type,
    name,
    ...(city ? { city } : {}),
    ...(address ? { address } : {}),
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(comment ? { comment } : {}),
  };
}
