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
  const calculatorRoute = shopRoutes.slice(
    shopRoutes.indexOf("shopRouter.get('/delivery-calc'"),
    shopRoutes.indexOf("shopRouter.get('/delivery-preview'"),
  );

  it('requires a selected city and only queries active supplier zones for the preview', () => {
    expect(previewRoute).toContain('supplierIds.length && city');
    expect(previewRoute).toContain("where: { supplierId: { in: supplierIds as string[] }, isActive: true, supplier: { is: verifiedSupplierRelationWhere() } }");
    expect(previewRoute).toContain('const normalizedCity = city.toLocaleLowerCase');
    expect(previewRoute).toContain('String(zoneCity).trim().toLocaleLowerCase');
    expect(previewRoute).toContain('if (!coversSelectedCity) continue;');
  });

  it('selects the cheapest zone only after the requested city has been matched', () => {
    const cityGuard = previewRoute.indexOf('if (!coversSelectedCity) continue;');
    const cheapestSelection = previewRoute.indexOf('if (!bySupplier[z.supplierId]');
    expect(cityGuard).toBeGreaterThanOrEqual(0);
    expect(cheapestSelection).toBeGreaterThan(cityGuard);
  });

  it('uses the same trimmed case-insensitive city comparison in the selector and calculator', () => {
    const selectorRoute = shopRoutes.slice(
      shopRoutes.indexOf("shopRouter.get('/delivery-zones'"),
      shopRoutes.indexOf("shopRouter.get('/delivery-calc'"),
    );
    expect(selectorRoute).toContain("coveredCity.trim().toLocaleLowerCase('ru-RU') === normalizedCity");
    expect(calculatorRoute).toContain("coveredCity.trim().toLocaleLowerCase('ru-RU') === normalizedCity");
  });
});
