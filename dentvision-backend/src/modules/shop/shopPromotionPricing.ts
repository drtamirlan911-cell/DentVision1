export interface ShopPromotionProduct {
  id: string;
  supplierId?: string | null;
  categoryId?: string | null;
  category?: string | null;
  price: number;
}

export interface ShopPromotionRecord {
  id: string;
  title?: string | null;
  type?: string | null;
  supplierId?: string | null;
  productIds?: unknown;
  categoryIds?: unknown;
  discountPercent?: number | null;
  discountAmount?: number | null;
  minOrderAmount?: number | null;
  usageLimit?: number | null;
  isActive?: boolean;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
}

export interface AppliedShopPromotion {
  promotionId: string;
  title: string;
  originalPrice: number;
  price: number;
  discountPerUnit: number;
}

function safeDate(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isFinite(time) ? time : Number.NaN;
}

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Select one currently active product discount. Discounts never stack.
 * Finite-use campaigns fail closed until the platform has an atomic quota
 * reservation/release lifecycle, so their limits cannot be oversold.
 */
export function resolveShopPromotionPrice(
  product: ShopPromotionProduct,
  promotions: readonly ShopPromotionRecord[],
  orderSubtotal: number,
  now: Date = new Date(),
): AppliedShopPromotion | null {
  if (!Number.isSafeInteger(product.price) || product.price <= 0) return null;
  if (!Number.isSafeInteger(orderSubtotal) || orderSubtotal < 0) return null;
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return null;

  let best: AppliedShopPromotion | null = null;

  for (const promotion of promotions) {
    if (promotion.isActive !== true) continue;
    if (promotion.type && !['discount', 'flash_sale'].includes(promotion.type)) continue;
    if (promotion.usageLimit != null) continue;

    const startsAt = safeDate(promotion.startDate);
    const endsAt = safeDate(promotion.endDate);
    if (Number.isNaN(startsAt) || Number.isNaN(endsAt)) continue;
    if (startsAt != null && startsAt > nowMs) continue;
    if (endsAt != null && endsAt < nowMs) continue;

    const minimum = promotion.minOrderAmount == null ? 0 : Number(promotion.minOrderAmount);
    if (!Number.isSafeInteger(minimum) || minimum < 0 || orderSubtotal < minimum) continue;

    const supplierId = String(promotion.supplierId || '').trim();
    if (supplierId && supplierId !== String(product.supplierId || '').trim()) continue;

    const productIds = stringIds(promotion.productIds);
    const categoryIds = stringIds(promotion.categoryIds);
    const categoryId = String(product.categoryId || product.category || '').trim();
    const hasProductTarget = productIds.length > 0;
    const hasCategoryTarget = categoryIds.length > 0;
    if (!hasProductTarget && !hasCategoryTarget && !supplierId) continue;
    if (hasProductTarget && !productIds.includes(product.id)
      && !(hasCategoryTarget && categoryIds.includes(categoryId))) continue;
    if (!hasProductTarget && hasCategoryTarget && !categoryIds.includes(categoryId)) continue;

    let requestedDiscount = 0;
    if (promotion.discountPercent != null) {
      const percent = Number(promotion.discountPercent);
      if (Number.isSafeInteger(percent) && percent > 0 && percent <= 100) {
        requestedDiscount = Math.max(requestedDiscount, Math.floor(product.price * percent / 100));
      }
    }
    if (promotion.discountAmount != null) {
      const amount = Number(promotion.discountAmount);
      if (Number.isSafeInteger(amount) && amount > 0) {
        requestedDiscount = Math.max(requestedDiscount, amount);
      }
    }

    const discountPerUnit = Math.min(product.price - 1, requestedDiscount);
    if (discountPerUnit <= 0) continue;
    if (best && discountPerUnit <= best.discountPerUnit) continue;

    best = {
      promotionId: promotion.id,
      title: String(promotion.title || 'Акция'),
      originalPrice: product.price,
      price: product.price - discountPerUnit,
      discountPerUnit,
    };
  }

  return best;
}
