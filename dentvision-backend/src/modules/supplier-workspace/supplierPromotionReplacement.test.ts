import { describe, expect, it } from 'vitest';
import { planSupplierPromotionReplacement } from './supplierPromotionReplacement.js';

describe('supplier promotion target replacement', () => {
  it('deactivates a product-only campaign when its sole product is replaced', () => {
    expect(planSupplierPromotionReplacement([
      { id: 'single', productIds: ['product-a'], categoryIds: [] },
    ], 'product-a')).toEqual({
      deactivateIds: ['single'],
      productIdUpdates: [],
      preservedCategoryPromotionIds: [],
    });
  });

  it('removes only the selected product from a shared campaign', () => {
    expect(planSupplierPromotionReplacement([
      { id: 'shared', productIds: ['product-a', 'product-b', 'product-c'], categoryIds: [] },
    ], 'product-b')).toEqual({
      deactivateIds: [],
      productIdUpdates: [{ id: 'shared', productIds: ['product-a', 'product-c'] }],
      preservedCategoryPromotionIds: [],
    });
  });

  it('does not disable a category campaign when one of its explicit products is replaced', () => {
    expect(planSupplierPromotionReplacement([
      { id: 'category', productIds: ['product-a', 'product-b'], categoryIds: ['adhesives'] },
    ], 'product-a')).toEqual({
      deactivateIds: [],
      productIdUpdates: [],
      preservedCategoryPromotionIds: ['category'],
    });
  });

  it('does not touch supplier-wide or unrelated campaigns', () => {
    expect(planSupplierPromotionReplacement([
      { id: 'supplier-wide', productIds: [], categoryIds: [] },
      { id: 'unrelated', productIds: ['product-c'], categoryIds: [] },
      { id: 'malformed', productIds: null, categoryIds: null },
    ], 'product-a')).toEqual({
      deactivateIds: [],
      productIdUpdates: [],
      preservedCategoryPromotionIds: [],
    });
  });

  it('fails closed for an empty product identifier and normalizes duplicate/whitespace targets', () => {
    expect(planSupplierPromotionReplacement([
      { id: 'duplicate', productIds: [' product-a ', 'product-a', 'product-b'], categoryIds: [] },
    ], '')).toEqual({
      deactivateIds: [],
      productIdUpdates: [],
      preservedCategoryPromotionIds: [],
    });
    expect(planSupplierPromotionReplacement([
      { id: 'duplicate', productIds: [' product-a ', 'product-a', 'product-b'], categoryIds: [] },
    ], 'product-a')).toEqual({
      deactivateIds: [],
      productIdUpdates: [{ id: 'duplicate', productIds: ['product-b'] }],
      preservedCategoryPromotionIds: [],
    });
  });
});
