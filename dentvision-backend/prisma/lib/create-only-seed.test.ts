import { describe, expect, it, vi } from 'vitest';
import { createOnlySeedRecord, productPresetIdentityWhere } from './create-only-seed.js';

describe('production catalog create-only seed policy', () => {
  it('matches a preset by brand and country in their correct product fields', () => {
    expect(productPresetIdentityWhere({
      name: 'Estelite Sigma Quick',
      brand: 'Tokuyama',
      manufacturer: 'Япония',
    })).toEqual({
      name: 'Estelite Sigma Quick',
      manufacturer: 'Tokuyama',
      country: 'Япония',
      ownBrand: true,
      supplierId: null,
    });
  });

  it('preserves an existing commercial record and never invokes create', async () => {
    const existing = {
      id: 'product-1',
      price: 42000,
      stock: 17,
      description: 'Partner-maintained description',
      isActive: false,
    };
    const create = vi.fn(async () => ({ id: 'replacement' }));

    const result = await createOnlySeedRecord(existing, create);

    expect(result).toEqual({ record: existing, created: false });
    expect(result.record).toBe(existing);
    expect(create).not.toHaveBeenCalled();
    expect(result.record).toMatchObject({
      price: 42000,
      stock: 17,
      description: 'Partner-maintained description',
      isActive: false,
    });
  });

  it('creates a missing reference record exactly once', async () => {
    const create = vi.fn(async () => ({ id: 'new-reference' }));

    const result = await createOnlySeedRecord(null, create);

    expect(result).toEqual({ record: { id: 'new-reference' }, created: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('creates when the lookup is undefined as well as null', async () => {
    const create = vi.fn(async () => 'created');

    const result = await createOnlySeedRecord(undefined, create);

    expect(result).toEqual({ record: 'created', created: true });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
