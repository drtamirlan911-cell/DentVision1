import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { publicDeliveryFields, publicRatingFields } from './shopPublicFacts.js';

describe('truthful Marketplace public facts', () => {
  it('keeps an absent product or supplier rating unknown', () => {
    expect(publicRatingFields({ rating: null, reviewCount: 0 })).toEqual({
      rating: null,
      review_count: 0,
    });
    expect(publicRatingFields({})).toEqual({
      rating: null,
      review_count: 0,
    });
  });

  it('preserves recorded ratings and review counts', () => {
    expect(publicRatingFields({ rating: 4.7, reviewCount: 23 })).toEqual({
      rating: 4.7,
      review_count: 23,
    });
  });

  it('does not turn an unconfigured delivery zone into free delivery', () => {
    expect(publicDeliveryFields(null)).toEqual({
      deliveryCost: null,
      freeFrom: null,
      estimatedDays: null,
      zoneName: null,
    });
  });

  it('preserves a real configured zero-cost delivery zone', () => {
    expect(publicDeliveryFields({
      cost: 0,
      freeFrom: null,
      estimatedDays: 2,
      name: 'Алматы',
    })).toEqual({
      deliveryCost: 0,
      freeFrom: null,
      estimatedDays: 2,
      zoneName: 'Алматы',
    });
  });
});

describe('Marketplace delivery preview city matching', () => {
  const shopRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/shop/shop.routes.ts'), 'utf8');
  const previewRoute = shopRoutes.slice(
    shopRoutes.indexOf("shopRouter.get('/delivery-preview'"),
    shopRoutes.indexOf("shopRouter.get('/products/:id/offers'"),
  );

  it('requires an explicitly selected city and active supplier zones', () => {
    expect(previewRoute).toContain('supplierIds.length && city');
    expect(previewRoute).toContain("isActive: true");
    expect(previewRoute).toContain("coveredCity.trim().toLocaleLowerCase('ru-RU') === city.toLocaleLowerCase('ru-RU')");
  });

  it('does not select the cheapest zone across unrelated cities', () => {
    expect(previewRoute).toContain('const matchingZones = zones.filter');
    expect(previewRoute).toContain('for (const zone of matchingZones)');
    expect(previewRoute).not.toContain('for (const z of zones)');
  });
});
