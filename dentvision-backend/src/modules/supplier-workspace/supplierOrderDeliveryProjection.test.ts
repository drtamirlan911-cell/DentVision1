import { describe, expect, it } from 'vitest';
import { projectSupplierFulfillmentDelivery } from './supplierOrderDeliveryProjection.js';

const meta = {
  delivery_address: 'Алматы, Абая 10',
  delivery_method: 'courier',
  delivery_city: 'Алматы',
  deliveryPricingSnapshot: {
    policyVersion: 'marketplace-delivery-v1',
    method: 'courier',
    city: 'Алматы',
    totalCostKzt: 2_800,
    suppliers: [
      {
        supplierId: 'supplier-a',
        zoneId: 'zone-a',
        zoneName: 'Север',
        city: 'Алматы',
        itemSubtotalKzt: 20_000,
        configuredCostKzt: 1_200,
        chargedCostKzt: 1_200,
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
        chargedCostKzt: 1_600,
        freeFromKzt: null,
        estimatedDays: 4,
        method: 'courier',
      },
    ],
    platform: { itemSubtotalKzt: 1_000, configuredCostKzt: 2_500, chargedCostKzt: 2_500 },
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
      chargedCostKzt: 1_200,
      freeFromKzt: 30_000,
      pricingKnown: true,
    });
  });

  it('returns another seller only when queried by that exact seller id', () => {
    expect(projectSupplierFulfillmentDelivery({ supplierId: 'supplier-b', orderMeta: meta })).toMatchObject({
      zoneId: 'zone-b',
      zoneName: 'Юг',
      chargedCostKzt: 1_600,
      estimatedDays: 4,
    });
    expect(projectSupplierFulfillmentDelivery({ supplierId: 'supplier-c', orderMeta: meta })).toMatchObject({
      zoneId: null,
      zoneName: null,
      configuredCostKzt: null,
      chargedCostKzt: null,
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
      chargedCostKzt: null,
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
          method: 'self',
          city: null,
          suppliers: [{ supplierId: 'supplier-a', method: 'self', chargedCostKzt: 0, configuredCostKzt: 0 }],
        },
      },
    })).toMatchObject({ method: 'self', address: null, chargedCostKzt: 0, pricingKnown: true });
  });
});
