import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertCheckoutSupplierEligibility,
  isMarketplaceProductVisible,
  isSupplierEligibleForCheckout,
  isSupplierEligibleForPublicCatalog,
  marketplaceSupplierVisibilityWhere,
  marketplacePromotionVisibilityWhere,
  verifiedSupplierRelationWhere,
  resolveAdminProductOwnership,
} from './supplierIntegrity.js';

const shopRoutes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/shop/shop.routes.ts'),
  'utf8',
);
const productionCatalogBootstrap = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/bootstrap-production-catalog.ts'),
  'utf8',
);

function routeBlock(start: string, end: string): string {
  const startAt = shopRoutes.indexOf(start);
  if (startAt < 0) throw new Error(`Missing route: ${start}`);
  const endAt = shopRoutes.indexOf(end, startAt + start.length);
  if (endAt < 0) throw new Error(`Missing route end: ${end}`);
  return shopRoutes.slice(startAt, endAt);
}

describe('shop supplier catalogue integrity', () => {
  it('publishes supplier-owned products only for active verified or official suppliers', () => {
    expect(isSupplierEligibleForPublicCatalog('verified', true)).toBe(true);
    expect(isSupplierEligibleForPublicCatalog('official_partner', true)).toBe(true);
    expect(isSupplierEligibleForPublicCatalog('pending', true)).toBe(false);
    expect(isSupplierEligibleForPublicCatalog('documents_review', true)).toBe(false);
    expect(isSupplierEligibleForPublicCatalog('suspended', true)).toBe(false);
    expect(isSupplierEligibleForPublicCatalog('verified', false)).toBe(false);
    expect(isSupplierEligibleForPublicCatalog(null, true)).toBe(false);
  });

  it('keeps platform-curated products and hides supplier-owned products with a missing or ineligible supplier', () => {
    expect(isMarketplaceProductVisible({ supplierId: null })).toBe(false);
    expect(isMarketplaceProductVisible({ supplierId: null, ownBrand: true })).toBe(true);
    expect(isMarketplaceProductVisible({ supplierId: 'supplier-1', supplier: null })).toBe(false);
    expect(isMarketplaceProductVisible({ supplierId: 'supplier-1', supplier: { status: 'pending', isActive: true } })).toBe(false);
    expect(isMarketplaceProductVisible({ supplierId: 'supplier-1', supplier: { status: 'verified', isActive: false } })).toBe(false);
    expect(isMarketplaceProductVisible({ supplierId: 'supplier-1', supplier: { status: 'verified', isActive: true } })).toBe(true);
  });

  it('assigns explicit platform ownership to supplierless admin products and preserves ownership on updates', () => {
    expect(resolveAdminProductOwnership({ mode: 'create' })).toEqual({
      supplierId: null,
      ownBrand: true,
    });
    expect(resolveAdminProductOwnership({ mode: 'create', supplierId: ' supplier-1 ' })).toEqual({
      supplierId: 'supplier-1',
      ownBrand: false,
    });
    expect(resolveAdminProductOwnership({ mode: 'create', supplierId: 'supplier-1', ownBrand: true })).toEqual({
      supplierId: 'supplier-1',
      ownBrand: true,
    });
    expect(resolveAdminProductOwnership({
      mode: 'update',
      existingSupplierId: 'supplier-1',
      existingOwnBrand: false,
    })).toEqual({ supplierId: 'supplier-1', ownBrand: false });
    expect(resolveAdminProductOwnership({
      mode: 'update',
      existingSupplierId: 'supplier-1',
      existingOwnBrand: false,
      supplierId: null,
    })).toEqual({ supplierId: null, ownBrand: true });
    expect(resolveAdminProductOwnership({
      mode: 'update',
      existingSupplierId: null,
      existingOwnBrand: true,
      supplierId: 'supplier-2',
    })).toEqual({ supplierId: 'supplier-2', ownBrand: false });
    expect(resolveAdminProductOwnership({
      mode: 'update',
      existingSupplierId: null,
      existingOwnBrand: true,
    })).toEqual({ supplierId: null, ownBrand: true });
    expect(resolveAdminProductOwnership({
      mode: 'update',
      supplierId: null,
      ownBrand: false,
    })).toEqual({ supplierId: null, ownBrand: false });
  });

  it('requires explicit platform ownership for supplierless catalogue items', () => {
    expect(isMarketplaceProductVisible({ supplierId: null, ownBrand: false })).toBe(false);
    expect(isMarketplaceProductVisible({ supplierId: null, ownBrand: true })).toBe(true);
    expect(productionCatalogBootstrap).toContain('ownBrand: true');
  });

  it('builds a fail-closed supplier relation filter without hiding the platform-owned catalogue', () => {
    expect(verifiedSupplierRelationWhere()).toEqual({ isActive: true, status: { in: ['verified', 'official_partner'] } });
    expect(marketplacePromotionVisibilityWhere()).toEqual({
      OR: [
        { supplierId: null },
        { supplier: { is: { isActive: true, status: { in: ['verified', 'official_partner'] } } } },
      ],
    });
    expect(marketplaceSupplierVisibilityWhere()).toEqual({
      OR: [
        { supplierId: null, ownBrand: true },
        { supplier: { is: { isActive: true, status: { in: ['verified', 'official_partner'] } } } },
      ],
    });
  });

  it('keeps checkout stricter than the public catalogue and requires an active supplier', () => {
    expect(isSupplierEligibleForCheckout('verified')).toBe(true);
    expect(isSupplierEligibleForCheckout('official_partner')).toBe(true);
    expect(isSupplierEligibleForCheckout('pending')).toBe(false);
    expect(isSupplierEligibleForCheckout('verified', false)).toBe(false);
    expect(() => assertCheckoutSupplierEligibility('verified', 'supplier-1', false, true)).not.toThrow();
    expect(() => assertCheckoutSupplierEligibility('pending', 'supplier-1')).toThrow('CHECKOUT_SUPPLIER_NOT_ELIGIBLE');
    expect(() => assertCheckoutSupplierEligibility('verified', 'supplier-1', false, false)).toThrow('CHECKOUT_SUPPLIER_NOT_ELIGIBLE');
    expect(() => assertCheckoutSupplierEligibility('verified', null)).toThrow('CHECKOUT_SUPPLIER_REQUIRED');
    expect(() => assertCheckoutSupplierEligibility(null, null, true)).not.toThrow();
    expect(() => assertCheckoutSupplierEligibility(null, null, false)).toThrow('CHECKOUT_SUPPLIER_REQUIRED');
  });

  it('applies the same verification filter to listing, detail, recommendations, category, offers and delivery preview', () => {
    const listing = routeBlock("shopRouter.get('/products',", "shopRouter.get('/products/:id'");
    const detail = routeBlock("shopRouter.get('/products/:id',", "shopRouter.post('/orders'");
    const offers = routeBlock("shopRouter.get('/products/:id/offers',", "shopRouter.post('/products', authenticate");
    const recommendations = routeBlock("shopRouter.get('/recommendations',", "shopRouter.get('/categories/:slug'");
    const category = routeBlock("shopRouter.get('/categories/:slug',", "shopRouter.get('/spec-templates'");
    const productCategories = routeBlock("shopRouter.get('/categories',", "shopRouter.get('/suppliers'");
    const supplierDirectory = routeBlock("shopRouter.get('/suppliers',", "// ─── PRODUCT PRESETS");
    const promotions = routeBlock("shopRouter.get('/promotions',", "shopRouter.get('/recommendations'");
    const deliveryZones = routeBlock("shopRouter.get('/delivery-zones',", "shopRouter.get('/delivery-calc'");
    const deliveryCalc = routeBlock("shopRouter.get('/delivery-calc',", "shopRouter.get('/delivery-preview'");
    const deliveryPreview = routeBlock("shopRouter.get('/delivery-preview',", "shopRouter.get('/products/:id/offers'");
    const reviews = routeBlock("shopRouter.get('/products/:productId/reviews'", "shopRouter.post('/product-presets/seed'");
    const supplierDelete = routeBlock("shopRouter.delete('/suppliers/:id'", "// ─── PRODUCTS ADMIN");

    expect(listing).toContain('marketplaceSupplierVisibilityWhere()');
    expect(detail).toContain('isMarketplaceProductVisible(product)');
    expect(offers.slice(0, 100)).toContain('optionalAuth');
    expect(recommendations.slice(0, 100)).toContain('optionalAuth');
    expect(category.slice(0, 100)).toContain('optionalAuth');
    expect(deliveryPreview.slice(0, 100)).toContain('optionalAuth');
    expect(reviews.slice(0, 100)).toContain('optionalAuth');
    expect(offers).toContain('isMarketplaceProductVisible(product)');
    expect(offers).toContain('canExposeCatalogItem');
    expect(offers).toContain('marketplaceSupplierVisibilityWhere()');
    expect(recommendations).toContain('marketplaceSupplierVisibilityWhere()');
    expect(recommendations).toContain('canExposeCatalogItem');
    expect(category).toContain('marketplaceSupplierVisibilityWhere()');
    expect(category).toContain('canExposeCatalogItem');
    expect(productCategories).toContain('marketplaceSupplierVisibilityWhere()');
    expect(listing).toContain('supplierIdFilter');
    expect(listing).toContain('where.supplierId = supplierIdFilter');
    expect(supplierDirectory).toContain("status: { in: ['verified', 'official_partner'] }");
    expect(supplierDirectory).toContain('searchFilter');
    expect(supplierDirectory).toContain('phone: s.phone || null');
    expect(supplierDirectory).toContain('email: s.email || null');
    expect(supplierDirectory).toContain('product_count: s._count.products');
    expect(supplierDirectory).not.toContain('bin:');
    expect(supplierDirectory).not.toContain('bankDetails');
    expect(promotions).toContain('marketplacePromotionVisibilityWhere()');
    expect(deliveryZones).toContain('verifiedSupplierRelationWhere()');
    expect(deliveryCalc).toContain('verifiedSupplierRelationWhere()');
    expect(deliveryPreview).toContain('marketplaceSupplierVisibilityWhere()');
    expect(deliveryPreview).toContain('canExposeCatalogItem');
    expect(reviews).toContain('isMarketplaceProductVisible(product)');
    expect(reviews).toContain('canExposeCatalogItem');
    expect(supplierDelete).toContain('tx.product.updateMany');
    expect(supplierDelete).toContain('data: { isActive: false }');
    expect(supplierDelete).toContain('tx.shopPromotion.updateMany');
    expect(supplierDelete).toContain('tx.supplier.delete');
    expect(listing).toContain('...(Array.isArray(where.AND) ? where.AND : [])');
  });

  it('includes the supplier active state in the canonical checkout boundary', () => {
    const checkout = shopRoutes.slice(shopRoutes.indexOf("shopRouter.post('/orders'"), shopRoutes.indexOf("shopRouter.get('/orders'"));
    expect(checkout).toContain('isActive: true');
    expect(checkout).toContain('p.supplier?.isActive');
  });
});
