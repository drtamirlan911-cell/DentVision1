import { describe, expect, it } from 'vitest';
import { resolveShopPromotionPrice } from './shopPromotionPricing.js';

const product = { id: 'p-1', supplierId: 'supplier-a', categoryId: 'adhesives', price: 10000 };
const now = new Date('2026-12-15T07:00:00.000Z');

describe('ShopPromotion pricing', () => {
  it('applies a supplier-owned product discount to the catalogue price', () => {
    expect(resolveShopPromotionPrice(product, [{
      id: 'promo-1', title: 'Зимняя скидка', type: 'discount', supplierId: 'supplier-a',
      productIds: ['p-1'], discountPercent: 15, isActive: true,
    }], 10000, now)).toEqual({
      promotionId: 'promo-1', title: 'Зимняя скидка',
      originalPrice: 10000, price: 8500, discountPerUnit: 1500,
    });
  });

  it('requires supplier and product/category scope to match', () => {
    expect(resolveShopPromotionPrice(product, [{
      id: 'wrong-seller', supplierId: 'supplier-b', productIds: ['p-1'],
      discountPercent: 20, isActive: true,
    }], 10000, now)).toBeNull();
    expect(resolveShopPromotionPrice(product, [{
      id: 'wrong-product', supplierId: 'supplier-a', productIds: ['p-2'],
      discountPercent: 20, isActive: true,
    }], 10000, now)).toBeNull();
    expect(resolveShopPromotionPrice(product, [{
      id: 'category', supplierId: 'supplier-a', categoryIds: ['adhesives'],
      discountAmount: 500, isActive: true,
    }], 10000, now)?.price).toBe(9500);
  });

  it('honours schedule and minimum amount against the pre-discount subtotal', () => {
    const base = { id: 'promo', supplierId: 'supplier-a', productIds: ['p-1'], discountPercent: 10, isActive: true };
    expect(resolveShopPromotionPrice(product, [{ ...base, startDate: '2026-12-16T00:00:00.000Z' }], 10000, now)).toBeNull();
    expect(resolveShopPromotionPrice(product, [{ ...base, endDate: '2026-12-14T23:59:59.000Z' }], 10000, now)).toBeNull();
    expect(resolveShopPromotionPrice(product, [{ ...base, minOrderAmount: 12000 }], 10000, now)).toBeNull();
    expect(resolveShopPromotionPrice(product, [{ ...base, minOrderAmount: 9000 }], 10000, now)?.price).toBe(9000);
  });

  it('selects the single best discount and does not stack promotions', () => {
    const selected = resolveShopPromotionPrice(product, [
      { id: 'ten', productIds: ['p-1'], discountPercent: 10, isActive: true },
      { id: 'amount', productIds: ['p-1'], discountAmount: 1800, isActive: true },
      { id: 'twenty', productIds: ['p-1'], discountPercent: 20, isActive: true },
    ], 10000, now);
    expect(selected?.promotionId).toBe('twenty');
    expect(selected?.price).toBe(8000);
  });

  it('fails closed for inactive, unsupported, finite-use and untargeted campaigns', () => {
    expect(resolveShopPromotionPrice(product, [
      { id: 'inactive', productIds: ['p-1'], discountPercent: 10, isActive: false },
      { id: 'bundle', productIds: ['p-1'], discountPercent: 10, type: 'bundle', isActive: true },
      { id: 'limited', productIds: ['p-1'], discountPercent: 10, usageLimit: 20, isActive: true },
      { id: 'global', discountPercent: 10, isActive: true },
    ], 10000, now)).toBeNull();
  });

  it('caps a discount at one tenge and ignores malformed values', () => {
    expect(resolveShopPromotionPrice({ ...product, price: 100 }, [
      { id: 'large', productIds: ['p-1'], discountAmount: 1000, isActive: true },
    ], 100, now)?.price).toBe(1);
    expect(resolveShopPromotionPrice(product, [
      { id: 'bad', productIds: ['p-1'], discountPercent: 1.5, discountAmount: -10, isActive: true },
    ], 10000, now)).toBeNull();
  });
});
