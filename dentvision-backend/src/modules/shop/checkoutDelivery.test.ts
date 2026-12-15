import { describe, expect, it } from 'vitest';
import {
  parseCheckoutDeliveryZoneSelection,
  resolveCheckoutDeliveryQuote,
  type CheckoutDeliveryLine,
  type CheckoutDeliveryZone,
} from './checkoutDelivery.js';

const lines: CheckoutDeliveryLine[] = [
  { productId: 'a-1', supplierId: 'supplier-a', priceTenge: 10_000, quantity: 2 },
  { productId: 'b-1', supplierId: 'supplier-b', priceTenge: 5_000, quantity: 3 },
];

const zones: CheckoutDeliveryZone[] = [
  { id: 'zone-a', supplierId: 'supplier-a', name: 'Алматы — Север', cities: ['Алматы'], cost: 1_200, freeFrom: 15_000, estimatedDays: 2, isActive: true },
  { id: 'zone-b', supplierId: 'supplier-b', name: 'Алматы — Центр', cities: [' Алматы '], cost: 800, freeFrom: null, estimatedDays: 3, isActive: true },
  { id: 'inactive-zone', supplierId: 'supplier-a', name: 'Старый тариф', cities: ['Алматы'], cost: 0, freeFrom: null, estimatedDays: 1, isActive: false },
];

describe('checkout delivery pricing', () => {
  it('parses only supplier-to-zone selections', () => {
    expect(parseCheckoutDeliveryZoneSelection({ 'supplier-a': 'zone-a' })).toEqual({ 'supplier-a': 'zone-a' });
    expect(parseCheckoutDeliveryZoneSelection(null)).toEqual({});
    expect(parseCheckoutDeliveryZoneSelection(['zone-a'])).toBeNull();
    expect(parseCheckoutDeliveryZoneSelection({ '': 'zone-a' })).toBeNull();
    expect(parseCheckoutDeliveryZoneSelection({ 'supplier-a': '' })).toBeNull();
  });

  it('calculates one verified zone and free threshold per supplier', () => {
    const result = resolveCheckoutDeliveryQuote({
      lines,
      method: 'courier',
      city: 'Алматы',
      address: 'Алматы, Абая 10',
      zoneIdsBySupplier: { 'supplier-a': 'zone-a', 'supplier-b': 'zone-b' },
      zones,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quotedDeliveryCostKzt).toBe(800);
    expect(result.snapshot).toMatchObject({ chargeStatus: 'PREVIEW_ONLY', quotedTotalCostKzt: 800 });
    expect(result.snapshot.suppliers).toEqual([
      {
        supplierId: 'supplier-a',
        zoneId: 'zone-a',
        zoneName: 'Алматы — Север',
        city: 'Алматы',
        itemSubtotalKzt: 20_000,
        configuredCostKzt: 1_200,
        quotedCostKzt: 0,
        freeFromKzt: 15_000,
        estimatedDays: 2,
        method: 'courier',
      },
      {
        supplierId: 'supplier-b',
        zoneId: 'zone-b',
        zoneName: 'Алматы — Центр',
        city: 'Алматы',
        itemSubtotalKzt: 15_000,
        configuredCostKzt: 800,
        quotedCostKzt: 800,
        freeFromKzt: null,
        estimatedDays: 3,
        method: 'courier',
      },
    ]);
  });

  it('rejects a missing supplier tariff instead of silently applying another seller tariff', () => {
    const result = resolveCheckoutDeliveryQuote({
      lines,
      method: 'courier',
      city: 'Алматы',
      address: 'Алматы, Абая 10',
      zoneIdsBySupplier: { 'supplier-a': 'zone-a' },
      zones,
    });
    expect(result).toMatchObject({ ok: false, code: 'DELIVERY_ZONE_REQUIRED', httpStatus: 409 });
  });

  it('rejects a zone owned by a different supplier', () => {
    const result = resolveCheckoutDeliveryQuote({
      lines,
      method: 'courier',
      city: 'Алматы',
      address: 'Алматы, Абая 10',
      zoneIdsBySupplier: { 'supplier-a': 'zone-b', 'supplier-b': 'zone-a' },
      zones,
    });
    expect(result).toMatchObject({ ok: false, code: 'DELIVERY_ZONE_INVALID', httpStatus: 409 });
  });

  it('rejects a zone that does not cover the customer city', () => {
    const result = resolveCheckoutDeliveryQuote({
      lines: [lines[0]],
      method: 'post',
      city: 'Астана',
      address: 'Астана, Мәңгілік Ел 10',
      zoneIdsBySupplier: { 'supplier-a': 'zone-a' },
      zones,
    });
    expect(result).toMatchObject({ ok: false, code: 'DELIVERY_CITY_NOT_COVERED', httpStatus: 409 });
  });

  it('keeps existing platform-owned delivery pricing separate from seller tariffs', () => {
    const result = resolveCheckoutDeliveryQuote({
      lines: [
        { productId: 'supplier-line', supplierId: 'supplier-b', priceTenge: 1_000, quantity: 1 },
        { productId: 'platform-line', supplierId: null, priceTenge: 10_000, quantity: 1 },
      ],
      method: 'courier',
      city: 'Алматы',
      address: 'Алматы, Абая 10',
      zoneIdsBySupplier: { 'supplier-b': 'zone-b' },
      zones,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quotedDeliveryCostKzt).toBe(3_300);
    expect(result.snapshot.platform).toMatchObject({
      itemSubtotalKzt: 10_000,
      configuredCostKzt: 2_500,
      quotedCostKzt: 2_500,
      freeFromKzt: 50_000,
    });
  });

  it('makes pickup free and does not require a city, address or zone', () => {
    const result = resolveCheckoutDeliveryQuote({
      lines,
      method: 'self',
      zoneIdsBySupplier: {},
      zones: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quotedDeliveryCostKzt).toBe(0);
    expect(result.snapshot.suppliers.every((row) => row.quotedCostKzt === 0 && row.zoneId === null)).toBe(true);
  });
});
