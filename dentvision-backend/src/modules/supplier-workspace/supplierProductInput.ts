export type SupplierProductWriteData = {
  name?: string;
  price?: number;
  stock?: number;
  brand?: string | null;
  category?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  manufacturer?: string | null;
  country?: string | null;
  compatibility?: string | null;
  ownBrand?: boolean;
};

export type SupplierProductCreateData = SupplierProductWriteData & {
  name: string;
  price: number;
  stock: number;
};

export type SupplierProductParseResult<T extends SupplierProductWriteData = SupplierProductWriteData> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
const MAX_PRISMA_INT = 2_147_483_647;
const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PRODUCT_IMAGE_URL_LENGTH = 2_000;
const DATA_URL_PREFIX_LENGTH = 'data:image/jpeg;base64,'.length;
const MAX_PRODUCT_IMAGE_DATA_URL_LENGTH =
  DATA_URL_PREFIX_LENGTH + 4 * Math.ceil(MAX_PRODUCT_IMAGE_BYTES / 3) + 16;
const PRODUCT_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parsePositivePrice(value: unknown): number | null {
  if (typeof value === 'string') {
    const normalized = value.trim();
    if (!/^\d+$/.test(normalized)) return null;
    value = Number(normalized);
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return null;
  if (value <= 0 || value > MAX_PRISMA_INT) return null;
  return value;
}

function parseStock(value: unknown): number | null {
  if (typeof value === 'string') {
    const normalized = value.trim();
    if (!/^\d+$/.test(normalized)) return null;
    value = Number(normalized);
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return null;
  if (value < 0 || value > MAX_PRISMA_INT) return null;
  return value;
}

function readOptionalText(
  input: Record<string, unknown>,
  key: string,
  maxLength: number,
): { ok: true; value: string | null } | { ok: false } | { ok: true; omitted: true } {
  if (!Object.prototype.hasOwnProperty.call(input, key)) return { ok: true, omitted: true };
  const raw = input[key];
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false };
  const normalized = raw.trim();
  if (normalized.length > maxLength || hasControlCharacters(normalized)) return { ok: false };
  return { ok: true, value: normalized || null };
}

type OptionalImageResult =
  | { ok: true; value: string | null }
  | { ok: false }
  | { ok: true; omitted: true };

function hasImageSignature(mime: string, bytes: Buffer): boolean {
  if (mime === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/png') {
    return bytes.length >= 8
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  if (mime === 'image/webp') {
    return bytes.length >= 12
      && bytes.toString('ascii', 0, 4) === 'RIFF'
      && bytes.toString('ascii', 8, 12) === 'WEBP';
  }
  if (mime === 'image/gif') {
    const signature = bytes.toString('ascii', 0, 6);
    return bytes.length >= 6 && (signature === 'GIF87a' || signature === 'GIF89a');
  }
  return false;
}

/**
 * The supplier UI currently uploads product photos as Data URLs (maximum file
 * size 5 MiB). Accept only raster formats from the image picker; reject SVG,
 * javascript/http URLs and malformed/oversized payloads before persistence.
 */
function readProductImageUrl(
  input: Record<string, unknown>,
): OptionalImageResult {
  if (!Object.prototype.hasOwnProperty.call(input, 'imageUrl')) return { ok: true, omitted: true };
  const raw = input.imageUrl;
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false };
  const value = raw.trim();
  if (!value) return { ok: true, value: null };
  if (hasControlCharacters(value) || value.length > MAX_PRODUCT_IMAGE_DATA_URL_LENGTH) {
    return { ok: false };
  }

  if (value.startsWith('data:')) {
    const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
    if (!match) return { ok: false };
    const mime = match[1].toLowerCase();
    const payload = match[2];
    if (!PRODUCT_IMAGE_MIME_TYPES.has(mime) || payload.length % 4 !== 0) return { ok: false };

    const bytes = Buffer.from(payload, 'base64');
    if (
      bytes.length === 0
      || bytes.length > MAX_PRODUCT_IMAGE_BYTES
      || bytes.toString('base64') !== payload
      || !hasImageSignature(mime, bytes)
    ) {
      return { ok: false };
    }
    return { ok: true, value };
  }

  if (value.length > MAX_PRODUCT_IMAGE_URL_LENGTH) return { ok: false };
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    const pathname = value.split(/[?#]/, 1)[0];
    if (
      !pathname.includes('/../')
      && ['/uploads/', '/storage/', '/api/storage/'].some((prefix) => pathname.startsWith(prefix))
    ) {
      return { ok: true, value };
    }
    return { ok: false };
  }

  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return { ok: false };
    return { ok: true, value: url.toString() };
  } catch {
    return { ok: false };
  }
}

/**

 * Validate the supplier-writable product fields. Price and stock are bounded
 * to Prisma Int values; price must be positive so a supplier cannot reduce
 * the checkout total with a negative catalogue price.
 */
export function parseSupplierProductInput(value: unknown, mode: 'create'): SupplierProductParseResult<SupplierProductCreateData>;
export function parseSupplierProductInput(value: unknown, mode: 'update'): SupplierProductParseResult<SupplierProductWriteData>;
export function parseSupplierProductInput(
  value: unknown,
  mode: 'create' | 'update',
): SupplierProductParseResult<SupplierProductCreateData | SupplierProductWriteData> {
  if (!isRecord(value)) return { ok: false, error: 'Переданы некорректные данные товара' };

  const data: SupplierProductWriteData = {};
  let writableFields = 0;

  if (mode === 'create' || Object.prototype.hasOwnProperty.call(value, 'name')) {
    if (typeof value.name !== 'string') return { ok: false, error: 'Укажите наименование товара' };
    const name = value.name.trim();
    if (!name || name.length > 200 || hasControlCharacters(name)) return { ok: false, error: 'Наименование должно содержать от 1 до 200 символов и не содержать управляющих символов' };
    data.name = name;
    writableFields++;
  }

  if (mode === 'create' || Object.prototype.hasOwnProperty.call(value, 'price')) {
    const price = parsePositivePrice(value.price);
    if (price === null) return { ok: false, error: 'Цена должна быть положительным целым числом в допустимом диапазоне' };
    data.price = price;
    writableFields++;
  }

  if (Object.prototype.hasOwnProperty.call(value, 'stock')) {
    const stock = parseStock(value.stock);
    if (stock === null) return { ok: false, error: 'Остаток должен быть целым неотрицательным числом' };
    data.stock = stock;
    writableFields++;
  } else if (mode === 'create') {
    data.stock = 0;
  }

  const textFields = [
    ['brand', 200],
    ['category', 100],
    ['description', 5000],
    ['manufacturer', 200],
    ['country', 100],
    ['compatibility', 500],
  ] as const;

  for (const [key, maxLength] of textFields) {
    const parsed = readOptionalText(value, key, maxLength);
    if (!parsed.ok) return { ok: false, error: `Поле ${key} имеет некорректный формат или превышает лимит длины` };
    if ('value' in parsed) {
      data[key] = parsed.value;
      writableFields++;
    }
  }

  const imageUrl = readProductImageUrl(value);
  if (!imageUrl.ok) {
    return { ok: false, error: 'Фото должно быть JPG, PNG, WEBP или GIF до 5 МБ либо безопасной HTTPS-ссылкой' };
  }
  if ('value' in imageUrl) {
    data.imageUrl = imageUrl.value;
    writableFields++;
  }

  if (Object.prototype.hasOwnProperty.call(value, 'ownBrand')) {
    if (typeof value.ownBrand !== 'boolean') return { ok: false, error: 'Признак собственного бренда должен быть логическим значением' };
    data.ownBrand = value.ownBrand;
    writableFields++;
  }

  if (mode === 'update' && writableFields === 0) {
    return { ok: false, error: 'Укажите хотя бы одно поле для изменения' };
  }

  if (mode === 'create') {
    // The create branch requires name/price above and always materializes stock.
    return { ok: true, data: data as SupplierProductCreateData };
  }
  return { ok: true, data };
}
