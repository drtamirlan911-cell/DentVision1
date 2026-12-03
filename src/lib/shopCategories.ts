export interface ShopCategoryLike {
  id: string;
  name: string;
  slug?: string | null;
  _count?: { products?: number };
}

export interface ShopCategoryGroup<T extends ShopCategoryLike = ShopCategoryLike> {
  primary: T;
  aliases: T[];
}

export interface ShopProductCategoryLike {
  category_id?: unknown;
  category_slug?: unknown;
  category_name?: unknown;
  category?: unknown;
}

export function normalizeShopCategoryLabel(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('ru-RU');
}

/**
 * Group legacy and canonical category rows by their visible label.
 * The first API-sorted record remains the display representative; all aliases
 * are retained so products attached to older IDs/slugs remain discoverable.
 */
export function groupShopCategories<T extends ShopCategoryLike>(
  categories: readonly T[],
): ShopCategoryGroup<T>[] {
  const groups = new Map<string, ShopCategoryGroup<T>>();
  for (const category of categories) {
    const label = normalizeShopCategoryLabel(category.name);
    if (!label) continue;
    const existing = groups.get(label);
    if (existing) existing.aliases.push(category);
    else groups.set(label, { primary: category, aliases: [category] });
  }
  return [...groups.values()];
}

export function matchesShopCategory(
  product: ShopProductCategoryLike,
  group: ShopCategoryGroup,
): boolean {
  const ids = new Set(group.aliases.map((category) => String(category.id)));
  const slugs = new Set(group.aliases.map((category) => String(category.slug || '').toLowerCase()).filter(Boolean));
  const names = new Set(group.aliases.map((category) => normalizeShopCategoryLabel(category.name)));
  const productCategory = product.category && typeof product.category === 'object'
    ? (product.category as { name?: unknown }).name
    : product.category;
  const candidates = [
    product.category_id,
    product.category_slug,
    product.category_name,
    productCategory,
  ].filter((value) => value !== null && value !== undefined && String(value).trim() !== '');
  return candidates.some((candidate) => {
    const value = String(candidate).trim();
    return ids.has(value) || slugs.has(value.toLowerCase()) || names.has(normalizeShopCategoryLabel(value));
  });
}
