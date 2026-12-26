export type ProductPresetIdentity = {
  name: string;
  brand: string;
  manufacturer: string;
};

export function productPresetIdentityWhere(preset: ProductPresetIdentity) {
  return {
    name: preset.name,
    manufacturer: preset.brand,
    country: preset.manufacturer,
    ownBrand: true,
    supplierId: null,
  } as const;
}

/**
 * Seed missing platform reference records without replacing operator or
 * partner edits on records that already exist.
 */
export async function createOnlySeedRecord<T>(
  existing: T | null | undefined,
  create: () => Promise<T>,
): Promise<{ record: T; created: boolean }> {
  if (existing !== null && existing !== undefined) {
    return { record: existing, created: false };
  }
  return { record: await create(), created: true };
}
