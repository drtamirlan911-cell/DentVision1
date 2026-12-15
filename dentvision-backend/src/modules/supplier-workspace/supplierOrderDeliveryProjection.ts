export type SupplierFulfillmentDeliveryMethod = 'courier' | 'post' | 'self' | 'unknown';

export interface SupplierFulfillmentDelivery {
  method: SupplierFulfillmentDeliveryMethod;
  city: string | null;
  address: string | null;
  zoneId: string | null;
  zoneName: string | null;
  estimatedDays: number | null;
  configuredCostKzt: number | null;
  quotedCostKzt: number | null;
  chargeStatus: 'PREVIEW_ONLY' | 'UNKNOWN';
  freeFromKzt: number | null;
  pricingKnown: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text.slice(0, maxLength) : null;
}

function nonNegativeSafeInteger(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function positiveSafeIntegerOrNull(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Project only the delivery terms owned by this supplier.
 * The caller must first prove that the order contains a line for this supplier.
 * Other sellers' delivery amounts and the platform delivery line are never
 * returned to this supplier workspace.
 */
export function projectSupplierFulfillmentDelivery(input: {
  supplierId: string;
  orderMeta: unknown;
}): SupplierFulfillmentDelivery {
  const meta = asRecord(input.orderMeta) || {};
  const snapshot = asRecord(meta.deliveryPricingSnapshot);
  const methodValue = String(snapshot?.method ?? meta.delivery_method ?? '').trim().toLowerCase();
  const method: SupplierFulfillmentDeliveryMethod = methodValue === 'courier' || methodValue === 'post' || methodValue === 'self'
    ? methodValue
    : 'unknown';
  const snapshotCity = cleanText(snapshot?.city ?? meta.delivery_city, 80);
  const address = method === 'self' ? null : cleanText(meta.delivery_address, 500);

  const supplierRows = Array.isArray(snapshot?.suppliers) ? snapshot!.suppliers : [];
  const ownRow = supplierRows
    .map(asRecord)
    .find((row) => row && String(row.supplierId || '') === input.supplierId) || null;

  if (!ownRow) {
    return {
      method,
      city: snapshotCity,
      address,
      zoneId: null,
      zoneName: null,
      estimatedDays: null,
      configuredCostKzt: null,
      quotedCostKzt: null,
      chargeStatus: 'UNKNOWN',
      freeFromKzt: null,
      pricingKnown: false,
    };
  }

  const configuredCostKzt = nonNegativeSafeInteger(ownRow.configuredCostKzt);
  // New quote snapshots use quotedCostKzt. Retain read compatibility for
  // historical candidates but never describe their charge status as settled.
  const quotedCostKzt = nonNegativeSafeInteger(ownRow.quotedCostKzt ?? ownRow.chargedCostKzt);
  const chargeStatus = snapshot?.chargeStatus === 'PREVIEW_ONLY' ? 'PREVIEW_ONLY' : 'UNKNOWN';
  const freeFromKzt = positiveSafeIntegerOrNull(ownRow.freeFromKzt);
  const estimatedDays = positiveSafeIntegerOrNull(ownRow.estimatedDays);
  const ownMethod = String(ownRow.method || method).trim().toLowerCase();
  const resolvedMethod: SupplierFulfillmentDeliveryMethod = ownMethod === 'courier' || ownMethod === 'post' || ownMethod === 'self'
    ? ownMethod
    : method;

  return {
    method: resolvedMethod,
    city: cleanText(ownRow.city ?? snapshotCity, 80),
    address: resolvedMethod === 'self' ? null : address,
    zoneId: cleanText(ownRow.zoneId, 128),
    zoneName: cleanText(ownRow.zoneName, 100),
    estimatedDays,
    configuredCostKzt,
    quotedCostKzt,
    chargeStatus,
    freeFromKzt,
    pricingKnown: configuredCostKzt !== null && quotedCostKzt !== null,
  };
}
