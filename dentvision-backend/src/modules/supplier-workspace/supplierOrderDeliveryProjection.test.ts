import { describe, expect, it } from 'vitest';
import { projectSupplierFulfillmentDelivery } from './supplierOrderDeliveryProjection.js';

const meta = {
  delivery_address: 'Алматы, Абая 10',
  delivery_method: 'courier',
  delivery_city: 'Алматы',
  deliveryPricingSnapshot: {
    policyVersion: 'marketplace-delivery-quote-v1',
    chargeStatus: 'PREVIEW_ONLY',
    method: 'courier',
    city: 'Алматы',
    quotedTotalCostKzt: 2_800,
    suppliers: [
      {
        supplierId: 'supplier-a',
        zoneId: 'zone-a',
        zoneName: 'Север',
        city: 'Алматы',
        itemSubtotalKzt: 20_000,
        configuredCostKzt: 1_200,
        quotedCostKzt: 1_200,
        freeFromKzt: 30_000,
        estimatedDays: 2,
        method: 'courier',
      },
      {
        supplierId: 'supplier-b',
        zoneId: 'zone-b',
        zoneName: 'Юг',
        city: 'Алматы',
        itemSubtotalKzt: 15_000,
        configuredCostKzt: 1_600,
        quotedCostKzt: 1_600,
        freeFromKzt: null,
        estimatedDays: 4,
        method: 'courier',
      },
    ],
    platform: { itemSubtotalKzt: 1_000, configuredCostKzt: 2_500, quotedCostKzt: 2_500 },
  },
};

describe('supplier-scoped order delivery projection', () => {
  it('returns only the requesting supplier delivery price, never another seller or platform totals', () => {
    expect(projectSupplierFulfillmentDelivery({ supplierId: 'supplier-a', orderMeta: meta })).toEqual({
      method: 'courier',
      city: 'Алматы',
      address: 'Алматы, Абая 10',
      zoneId: 'zone-a',
      zoneName: 'Север',
      estimatedDays: 2,
      configuredCostKzt: 1_200,
      quotedCostKzt: 1_200,
      chargeStatus: 'PREVIEW_ONLY',
      freeFromKzt: 30_000,
      pricingKnown: true,
    });
  });

  it('returns another seller only when queried by that exact seller id', () => {
    expect(projectSupplierFulfillmentDelivery({ supplierId: 'supplier-b', orderMeta: meta })).toMatchObject({
      zoneId: 'zone-b',
      zoneName: 'Юг',
      quotedCostKzt: 1_600,
      estimatedDays: 4,
    });
    expect(projectSupplierFulfillmentDelivery({ supplierId: 'supplier-c', orderMeta: meta })).toMatchObject({
      zoneId: null,
      zoneName: null,
      configuredCostKzt: null,
      quotedCostKzt: null,
      chargeStatus: 'UNKNOWN',
      pricingKnown: false,
    });
  });

  it('keeps old orders fulfillable without inventing a tariff', () => {
    expect(projectSupplierFulfillmentDelivery({
      supplierId: 'supplier-a',
      orderMeta: { delivery_address: 'Тараз, Толе би 1', delivery_method: 'courier' },
    })).toEqual({
      method: 'courier',
      city: null,
      address: 'Тараз, Толе би 1',
      zoneId: null,
      zoneName: null,
      estimatedDays: null,
      configuredCostKzt: null,
      quotedCostKzt: null,
      chargeStatus: 'UNKNOWN',
      freeFromKzt: null,
      pricingKnown: false,
    });
  });

  it('does not send an address to the supplier for self-pickup', () => {
    expect(projectSupplierFulfillmentDelivery({
      supplierId: 'supplier-a',
      orderMeta: {
        delivery_address: 'Internal pickup note must not leak',
        delivery_method: 'self',
        deliveryPricingSnapshot: {
          policyVersion: 'marketplace-delivery-quote-v1',
          chargeStatus: 'PREVIEW_ONLY',
          method: 'self',
          city: null,
          suppliers: [{ supplierId: 'supplier-a', method: 'self', quotedCostKzt: 0, configuredCostKzt: 0 }],
        },
      },
    })).toMatchObject({ method: 'self', address: null, quotedCostKzt: 0, chargeStatus: 'PREVIEW_ONLY', pricingKnown: true });
  });

  it('reads a historical tariff snapshot without claiming it was charged or settled', () => {
    expect(projectSupplierFulfillmentDelivery({
      supplierId: 'supplier-a',
      orderMeta: {
        delivery_method: 'courier',
        delivery_city: 'Тараз',
        delivery_address: 'Тараз, Толе би 1',
        deliveryPricingSnapshot: {
          policyVersion: 'marketplace-delivery-v1',
          method: 'courier',
          suppliers: [{
            supplierId: 'supplier-a',
            configuredCostKzt: 900,
            chargedCostKzt: 900,
          }],
        },
      },
    })).toMatchObject({
      quotedCostKzt: 900,
      chargeStatus: 'UNKNOWN',
      pricingKnown: true,
    });
  });

});
