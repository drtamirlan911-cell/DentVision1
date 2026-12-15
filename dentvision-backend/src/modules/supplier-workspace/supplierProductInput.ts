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

const MAX_PRISMA_INT = 2_147_483_647;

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
  if (normalized.length > maxLength) return { ok: false };
  return { ok: true, value: normalized || null };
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
    if (!name || name.length > 200) return { ok: false, error: 'Наименование должно содержать от 1 до 200 символов' };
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
    ['imageUrl', 2000],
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
