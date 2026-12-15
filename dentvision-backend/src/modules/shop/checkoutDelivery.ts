export type CheckoutDeliveryMethod = 'courier' | 'self' | 'post';

export interface CheckoutDeliveryLine {
  productId: string;
  supplierId: string | null;
  priceTenge: number;
  quantity: number;
}

export interface CheckoutDeliveryZone {
  id: string;
  supplierId: string;
  name: string;
  cities: unknown;
  cost: number;
  freeFrom: number | null;
  estimatedDays: number | null;
  isActive?: boolean;
}

export interface CheckoutSupplierDeliverySnapshot {
  supplierId: string;
  zoneId: string | null;
  zoneName: string | null;
  city: string | null;
  itemSubtotalKzt: number;
  configuredCostKzt: number;
  quotedCostKzt: number;
  freeFromKzt: number | null;
  estimatedDays: number | null;
  method: CheckoutDeliveryMethod;
}

export interface CheckoutDeliverySnapshot {
  policyVersion: 'marketplace-delivery-quote-v1';
  chargeStatus: 'PREVIEW_ONLY';
  currency: 'KZT';
  method: CheckoutDeliveryMethod;
  city: string | null;
  quotedTotalCostKzt: number;
  suppliers: CheckoutSupplierDeliverySnapshot[];
  platform: {
    itemSubtotalKzt: number;
    configuredCostKzt: number;
    quotedCostKzt: number;
    freeFromKzt: number;
    method: CheckoutDeliveryMethod;
  } | null;
}

export type CheckoutDeliveryErrorCode =
  | 'INVALID_DELIVERY_METHOD'
  | 'INVALID_DELIVERY_ZONE_SELECTION'
  | 'DELIVERY_CITY_REQUIRED'
  | 'DELIVERY_ADDRESS_REQUIRED'
  | 'DELIVERY_ZONE_REQUIRED'
  | 'DELIVERY_ZONE_INVALID'
  | 'DELIVERY_CITY_NOT_COVERED'
  | 'DELIVERY_AMOUNT_INVALID';

export type CheckoutDeliveryQuote =
  | { ok: true; quotedDeliveryCostKzt: number; snapshot: CheckoutDeliverySnapshot }
  | { ok: false; code: CheckoutDeliveryErrorCode; httpStatus: 400 | 409; error: string };

const PLATFORM_DEFAULT_DELIVERY_COST_KZT = 2_500;
const PLATFORM_DEFAULT_FREE_FROM_KZT = 50_000;

function fail(
  code: CheckoutDeliveryErrorCode,
  httpStatus: 400 | 409,
  error: string,
): CheckoutDeliveryQuote {
  return { ok: false, code, httpStatus, error };
}

function normalizeCity(value: string): string {
  return value.trim().toLocaleLowerCase('ru-RU');
}

function addSafeAmount(left: number, right: number): number | null {
  const result = left + right;
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}

export function parseCheckoutDeliveryZoneSelection(
  raw: unknown,
): Record<string, string> | null {
  if (raw === null || raw === undefined) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;

  const result: Record<string, string> = Object.create(null);
  for (const [supplierId, zoneId] of Object.entries(raw as Record<string, unknown>)) {
    const key = supplierId.trim();
    if (
      !key
      || key.length > 128
      || typeof zoneId !== 'string'
      || !zoneId.trim()
      || zoneId.trim().length > 128
    ) return null;
    result[key] = zoneId.trim();
  }
  return result;
}

/**
 * Produces a server-validated, non-binding delivery quote from each supplier's
 * active zones. It validates ownership, city coverage and free-delivery thresholds.
 * The quote is persisted for fulfilment coordination, but is not included in the
 * checkout payable amount until seller funding, payout and refund reconciliation
 * are implemented end-to-end.
 */
export function resolveCheckoutDeliveryQuote(input: {
  lines: readonly CheckoutDeliveryLine[];
  method: unknown;
  city?: unknown;
  address?: unknown;
  zoneIdsBySupplier: Record<string, string>;
  zones: readonly CheckoutDeliveryZone[];
}): CheckoutDeliveryQuote {
  const method = String(input.method || 'courier').trim().toLowerCase();
  if (method !== 'courier' && method !== 'self' && method !== 'post') {
    return fail('INVALID_DELIVERY_METHOD', 400, 'Выберите корректный способ доставки');
  }

  const supplierSubtotals = new Map<string, number>();
  let platformSubtotal = 0;

  for (const line of input.lines) {
    const quantity = line.quantity;
    const unitPrice = line.priceTenge;
    if (
      !Number.isSafeInteger(quantity) || quantity <= 0
      || !Number.isFinite(unitPrice) || unitPrice < 0
    ) return fail('DELIVERY_AMOUNT_INVALID', 400, 'Не удалось проверить стоимость товаров для доставки');

    const lineTotal = Math.round(unitPrice * quantity);
    if (!Number.isSafeInteger(lineTotal) || lineTotal < 0) {
      return fail('DELIVERY_AMOUNT_INVALID', 400, 'Сумма товаров превышает допустимый диапазон');
    }

    if (line.supplierId) {
      const next = addSafeAmount(supplierSubtotals.get(line.supplierId) || 0, lineTotal);
      if (next === null) return fail('DELIVERY_AMOUNT_INVALID', 400, 'Сумма доставки превышает допустимый диапазон');
      supplierSubtotals.set(line.supplierId, next);
    } else {
      const next = addSafeAmount(platformSubtotal, lineTotal);
      if (next === null) return fail('DELIVERY_AMOUNT_INVALID', 400, 'Сумма доставки превышает допустимый диапазон');
      platformSubtotal = next;
    }
  }

  const supplierIds = [...supplierSubtotals.keys()].sort();
  const suppliedSelectionIds = Object.keys(input.zoneIdsBySupplier).sort();
  if (method !== 'self' && suppliedSelectionIds.some((id) => !supplierSubtotals.has(id))) {
    return fail('INVALID_DELIVERY_ZONE_SELECTION', 400, 'Выбрана зона доставки для поставщика, которого нет в корзине');
  }

  const city = String(input.city || '').trim();
  const address = String(input.address || '').trim();
  if (method !== 'self' && supplierIds.length > 0 && (city.length < 2 || city.length > 80)) {
    return fail('DELIVERY_CITY_REQUIRED', 400, 'Укажите корректный город доставки (от 2 до 80 символов)');
  }
  if (method !== 'self' && (address.length < 5 || address.length > 500)) {
    return fail('DELIVERY_ADDRESS_REQUIRED', 400, 'Укажите полный адрес доставки (не более 500 символов)');
  }

  const suppliers: CheckoutSupplierDeliverySnapshot[] = [];
  let quotedDeliveryCostKzt = 0;

  for (const supplierId of supplierIds) {
    const itemSubtotalKzt = supplierSubtotals.get(supplierId) || 0;
    if (method === 'self') {
      suppliers.push({
        supplierId,
        zoneId: null,
        zoneName: null,
        city: null,
        itemSubtotalKzt,
        configuredCostKzt: 0,
        quotedCostKzt: 0,
        freeFromKzt: null,
        estimatedDays: null,
        method,
      });
      continue;
    }

    const selectedZoneId = input.zoneIdsBySupplier[supplierId];
    if (!selectedZoneId) {
      return fail('DELIVERY_ZONE_REQUIRED', 409, 'Выберите тариф доставки отдельно для каждого поставщика');
    }

    const zone = input.zones.find((candidate) => (
      candidate.id === selectedZoneId
      && candidate.supplierId === supplierId
      && candidate.isActive !== false
    ));
    if (!zone) {
      return fail('DELIVERY_ZONE_INVALID', 409, 'Выбранный тариф недоступен или принадлежит другому поставщику');
    }

    const zoneCities = Array.isArray(zone.cities)
      ? zone.cities.filter((value): value is string => typeof value === 'string')
      : [];
    const normalizedCity = normalizeCity(city);
    const coversCity = zoneCities.some((zoneCity) => normalizeCity(zoneCity) === normalizedCity);
    if (!coversCity) {
      return fail('DELIVERY_CITY_NOT_COVERED', 409, 'Выбранный тариф не обслуживает указанный город. Выберите другую зону или способ доставки.');
    }

    const configuredCostKzt = Number(zone.cost);
    const freeFromKzt = zone.freeFrom == null ? null : Number(zone.freeFrom);
    const estimatedDays = zone.estimatedDays == null ? null : Number(zone.estimatedDays);
    if (
      !Number.isSafeInteger(configuredCostKzt) || configuredCostKzt < 0
      || (freeFromKzt !== null && (!Number.isSafeInteger(freeFromKzt) || freeFromKzt <= 0))
      || (estimatedDays !== null && (!Number.isSafeInteger(estimatedDays) || estimatedDays <= 0))
    ) {
      return fail('DELIVERY_AMOUNT_INVALID', 409, 'У поставщика некорректно настроен тариф доставки');
    }

    const free = freeFromKzt !== null && itemSubtotalKzt >= freeFromKzt;
    const quotedCostKzt = free ? 0 : configuredCostKzt;
    const nextTotal = addSafeAmount(quotedDeliveryCostKzt, quotedCostKzt);
    if (nextTotal === null) return fail('DELIVERY_AMOUNT_INVALID', 400, 'Сумма доставки превышает допустимый диапазон');
    quotedDeliveryCostKzt = nextTotal;

    suppliers.push({
      supplierId,
      zoneId: zone.id,
      zoneName: zone.name,
      city,
      itemSubtotalKzt,
      configuredCostKzt,
      quotedCostKzt,
      freeFromKzt,
      estimatedDays,
      method,
    });
  }

  let platform: CheckoutDeliverySnapshot['platform'] = null;
  if (platformSubtotal > 0) {
    const configuredCostKzt = method === 'self'
      ? 0
      : PLATFORM_DEFAULT_DELIVERY_COST_KZT;
    const quotedCostKzt = method === 'self' || platformSubtotal >= PLATFORM_DEFAULT_FREE_FROM_KZT
      ? 0
      : configuredCostKzt;
    const nextTotal = addSafeAmount(quotedDeliveryCostKzt, quotedCostKzt);
    if (nextTotal === null) return fail('DELIVERY_AMOUNT_INVALID', 400, 'Сумма доставки превышает допустимый диапазон');
    quotedDeliveryCostKzt = nextTotal;
    platform = {
      itemSubtotalKzt: platformSubtotal,
      configuredCostKzt,
      quotedCostKzt,
      freeFromKzt: PLATFORM_DEFAULT_FREE_FROM_KZT,
      method,
    };
  }

  return {
    ok: true,
    quotedDeliveryCostKzt,
    snapshot: {
      policyVersion: 'marketplace-delivery-quote-v1',
      chargeStatus: 'PREVIEW_ONLY',
      currency: 'KZT',
      method,
      city: method === 'self' ? null : city || null,
      quotedTotalCostKzt: quotedDeliveryCostKzt,
      suppliers,
      platform,
    },
  };
}
