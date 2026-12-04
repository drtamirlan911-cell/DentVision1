import { describe, expect, it } from 'vitest';
import {
  findShopCategoryGroup,
  groupShopCategories,
  matchesShopCategory,
  normalizeShopCategoryLabel,
} from './shopCategories.js';

describe('Shop category aliases', () => {
  it('normalizes visible labels consistently without merging distinct categories', () => {
    expect(normalizeShopCategoryLabel('  КОМПОЗИТЫ  ')).toBe('композиты');
    const groups = groupShopCategories([
      { id: 'new-id', name: 'Композиты', slug: 'композиты' },
      { id: 'legacy-id', name: 'Композиты', slug: 'composites' },
      { id: 'endo-id', name: 'Эндодонтия', slug: 'эндодонтия' },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].primary.id).toBe('new-id');
    expect(groups[0].aliases.map((category) => category.id)).toEqual(['new-id', 'legacy-id']);
    expect(groups[1].primary.name).toBe('Эндодонтия');
  });

  it('keeps every legacy ID, slug and name searchable through the grouped category', () => {
    const group = groupShopCategories([
      { id: 'new-id', name: 'Композиты', slug: 'композиты' },
      { id: 'legacy-id', name: 'Композиты', slug: 'composites' },
    ])[0];
    expect(matchesShopCategory({ category_id: 'new-id' }, group)).toBe(true);
    expect(matchesShopCategory({ category_id: 'legacy-id' }, group)).toBe(true);
    expect(matchesShopCategory({ category_slug: 'composites' }, group)).toBe(true);
    expect(matchesShopCategory({ category: 'Композиты' }, group)).toBe(true);
    expect(matchesShopCategory({ category_id: 'unrelated-id', category: 'Цементы' }, group)).toBe(false);
  });

  it('ignores blank category labels instead of creating empty tiles', () => {
    expect(groupShopCategories([{ id: 'empty', name: '  ' }])).toEqual([]);
  });
  it('resolves a legacy category URL slug through a secondary alias row', () => {
    const groups = groupShopCategories([
      { id: 'canonical-id', name: 'Композиты', slug: 'composites-new' },
      { id: 'legacy-id', name: 'Композиты', slug: 'composites' },
    ]);
    expect(findShopCategoryGroup(groups, 'composites')).toBe(groups[0]);
    expect(findShopCategoryGroup(groups, 'legacy-id')).toBe(groups[0]);
    expect(findShopCategoryGroup(groups, 'unknown')).toBeNull();
  });

});
