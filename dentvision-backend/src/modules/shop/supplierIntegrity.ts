import type { SupplierStatus } from '@prisma/client';

export const MARKETPLACE_VISIBLE_SUPPLIER_STATUSES = ['verified', 'official_partner'] as const;

/** Only active, platform-verified suppliers may publish or sell Marketplace products. */
export function isSupplierEligibleForPublicCatalog(
  status: SupplierStatus | string | null | undefined,
  isActive: boolean | null | undefined,
): boolean {
  return isActive === true
    && (MARKETPLACE_VISIBLE_SUPPLIER_STATUSES as readonly string[]).includes(String(status || ''));
}

/** Platform-curated rows have no supplierId; all supplier-owned rows need an eligible supplier. */
export function verifiedSupplierRelationWhere() {
  return {
    isActive: true,
    status: { in: [...MARKETPLACE_VISIBLE_SUPPLIER_STATUSES] },
  };
}

export function marketplaceSupplierVisibilityWhere() {
  return {
    OR: [
      { supplierId: null, ownBrand: true },
      { supplier: { is: verifiedSupplierRelationWhere() } },
    ],
  };
}

/** Promotions have a supplier relation but no Product.ownBrand column. */
export function marketplacePromotionVisibilityWhere() {
  return {
    OR: [
      { supplierId: null },
      { supplier: { is: verifiedSupplierRelationWhere() } },
    ],
  };
}

export function isMarketplaceProductVisible(product: {
  supplierId: string | null;
  ownBrand?: boolean | null;
  supplier?: { status?: SupplierStatus | string | null; isActive?: boolean | null } | null;
}): boolean {
  if (!product.supplierId) return product.ownBrand === true;
  return Boolean(product.supplier)
    && isSupplierEligibleForPublicCatalog(product.supplier?.status, product.supplier?.isActive);
}

/** Verified and official suppliers may sell through the Shop. */
export function isSupplierEligibleForCheckout(
  status: SupplierStatus | string | null | undefined,
  isActive = true,
): boolean {
  return isSupplierEligibleForPublicCatalog(status, isActive);
}

/** A missing supplier is valid only for explicitly platform-owned checkout items. */
export function assertCheckoutSupplierEligibility(
  supplierStatus: SupplierStatus | string | null | undefined,
  supplierId: string | null | undefined,
  allowPlatformOwned = false,
  supplierIsActive = true,
): void {
  if (!supplierId && allowPlatformOwned) return;
  if (!supplierId) throw new Error('CHECKOUT_SUPPLIER_REQUIRED');
  if (!isSupplierEligibleForCheckout(supplierStatus, supplierIsActive)) {
    throw new Error('CHECKOUT_SUPPLIER_NOT_ELIGIBLE');
  }
}


export interface AdminProductOwnershipInput {
  supplierId?: string | null;
  ownBrand?: boolean | null;
  existingSupplierId?: string | null;
  existingOwnBrand?: boolean | null;
  mode: 'create' | 'update';
}

/**
 * Superadmin catalogue writes distinguish platform-owned goods from seller
 * offers. A blank supplier on create is platform-owned by default; detaching
 * a supplier on update also makes the row platform-owned unless explicitly
 * overridden. Assigning a supplier clears the platform-owned marker.
 */
export function resolveAdminProductOwnership(input: AdminProductOwnershipInput): {
  supplierId: string | null;
  ownBrand: boolean;
} {
  const hasSupplierUpdate = Object.prototype.hasOwnProperty.call(input, 'supplierId');
  const supplierId = input.mode === 'create' || hasSupplierUpdate
    ? String(input.supplierId || '').trim() || null
    : String(input.existingSupplierId || '').trim() || null;

  if (input.ownBrand !== undefined && input.ownBrand !== null) {
    return { supplierId, ownBrand: input.ownBrand === true };
  }
  if (input.mode === 'create') {
    return { supplierId, ownBrand: supplierId === null };
  }
  if (hasSupplierUpdate) {
    return { supplierId, ownBrand: supplierId === null };
  }
  return { supplierId, ownBrand: input.existingOwnBrand === true };
}
