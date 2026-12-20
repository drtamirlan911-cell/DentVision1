import { isIP } from 'node:net';

const SUPPLIER_DOCUMENT_TYPES = new Set([
  'registration_certificate',
  'tax_certificate',
  'bank_details',
  'license',
  'contract',
  'other',
]);

export type SupplierDocumentInput = {
  type: string;
  url: string;
};

export type SupplierDocumentParseResult =
  | { ok: true; data: SupplierDocumentInput }
  | { ok: false; error: string };

/** Parse a supplier document registry entry without fetching the submitted URL. */
export function parseSupplierDocumentInput(input: unknown): SupplierDocumentParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Передайте тип документа и HTTPS-ссылку' };
  }

  const value = input as Record<string, unknown>;
  const type = String(value.type || '').trim();
  const rawUrl = String(value.url || '').trim();

  if (!SUPPLIER_DOCUMENT_TYPES.has(type)) {
    return { ok: false, error: 'Выберите допустимый тип документа' };
  }
  if (rawUrl.length < 12 || rawUrl.length > 2048) {
    return { ok: false, error: 'Ссылка должна содержать от 12 до 2048 символов' };
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
      return { ok: false, error: 'Документ должен открываться по безопасной HTTPS-ссылке без логина и пароля в адресе' };
    }
    if (parsed.pathname === '/' || parsed.pathname.length < 2) {
      return { ok: false, error: 'Ссылка должна вести на конкретный документ, а не на главную страницу сервиса' };
    }
    const hostname = parsed.hostname.toLowerCase();
    const normalizedHostname = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
    if (
      hostname === 'localhost'
      || hostname.endsWith('.localhost')
      || hostname.endsWith('.local')
      || hostname.endsWith('.internal')
      || hostname.endsWith('.lan')
      || isIP(normalizedHostname) !== 0
    ) {
      return { ok: false, error: 'Локальные адреса не принимаются' };
    }
    return { ok: true, data: { type, url: parsed.toString() } };
  } catch {
    return { ok: false, error: 'Укажите корректную HTTPS-ссылку на документ' };
  }
}
