export type SupplierPromotionTargetRecord = {
  id: string;
  productIds: unknown;
  categoryIds: unknown;
};

export type SupplierPromotionReplacementPlan = {
  deactivateIds: string[];
  productIdUpdates: Array<{ id: string; productIds: string[] }>;
  preservedCategoryPromotionIds: string[];
};

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Replacing an offer for one product must not retire another product's deal.
 * Category and supplier-wide campaigns are broader scopes and remain intact.
 */
export function planSupplierPromotionReplacement(
  promotions: readonly SupplierPromotionTargetRecord[],
  productId: string,
): SupplierPromotionReplacementPlan {
  const targetId = productId.trim();
  const deactivateIds: string[] = [];
  const productIdUpdates: Array<{ id: string; productIds: string[] }> = [];
  const preservedCategoryPromotionIds: string[] = [];

  if (!targetId) return { deactivateIds, productIdUpdates, preservedCategoryPromotionIds };

  for (const promotion of promotions) {
    const productIds = stringIds(promotion.productIds);
    const categoryIds = stringIds(promotion.categoryIds);
    if (!productIds.includes(targetId)) continue;

    // Explicit category coverage is intentionally broader than a single SKU.
    if (categoryIds.length > 0) {
      preservedCategoryPromotionIds.push(promotion.id);
      continue;
    }

    const remainingProductIds = productIds.filter((id) => id !== targetId);
    if (remainingProductIds.length > 0) {
      productIdUpdates.push({ id: promotion.id, productIds: remainingProductIds });
    } else {
      deactivateIds.push(promotion.id);
    }
  }

  return { deactivateIds, productIdUpdates, preservedCategoryPromotionIds };
}
