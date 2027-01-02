import type { Prisma } from '@prisma/client';

/**
 * The authenticated supplier directory is also used by marketplace customers.
 * Keep the projection intentionally public: never return legal identity,
 * bank details, delivery credentials, private documents, or membership data.
 */
export const SUPPLIER_MARKETPLACE_SELECT = {
  id: true,
  name: true,
  kind: true,
  city: true,
  phone: true,
  email: true,
  status: true,
  logo: true,
  description: true,
  returnPolicy: true,
  minOrderPrice: true,
  rating: true,
  reviewCount: true,
  isActive: true,
  createdAt: true,
  _count: { select: { products: true } },
} satisfies Prisma.SupplierSelect;

/**
 * Fields the active supplier owner/manager needs in the company profile.
 * Financial credentials and object-storage URLs are served by separate,
 * narrowly-authorized routes rather than this general profile response.
 */
export const SUPPLIER_SHOP_SELECT = {
  id: true,
  name: true,
  city: true,
  // legalAddress is used only by resolveSupplierCity() on the server and is
  // never copied into the public response.
  legalAddress: true,
  phone: true,
  email: true,
  logo: true,
  description: true,
  returnPolicy: true,
  minOrderPrice: true,
  status: true,
  rating: true,
  reviewCount: true,
  _count: { select: { products: { where: { isActive: true } } } },
  deliveryZones: {
    where: { isActive: true },
    orderBy: [{ cost: 'asc' }, { name: 'asc' }],
    select: { name: true, cities: true, cost: true, freeFrom: true, estimatedDays: true },
  },
} satisfies Prisma.SupplierSelect;

export const SUPPLIER_WORKSPACE_READONLY_PROFILE_SELECT = {
  id: true,
  name: true,
  kind: true,
  city: true,
  phone: true,
  email: true,
  status: true,
  logo: true,
  description: true,
  returnPolicy: true,
  minOrderPrice: true,
  rating: true,
  reviewCount: true,
  orderCount: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { products: true } },
} satisfies Prisma.SupplierSelect;

export const SUPPLIER_WORKSPACE_PROFILE_SELECT = {
  id: true,
  name: true,
  kind: true,
  bin: true,
  legalAddress: true,
  city: true,
  contactPerson: true,
  phone: true,
  email: true,
  status: true,
  logo: true,
  description: true,
  returnPolicy: true,
  minOrderPrice: true,
  rating: true,
  reviewCount: true,
  orderCount: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { products: true } },
} satisfies Prisma.SupplierSelect;


/** Legal identity fields are available only to members with the profile-write capability. */
export function supplierWorkspaceProfileSelect(canManageProfile: boolean) {
  return canManageProfile ? SUPPLIER_WORKSPACE_PROFILE_SELECT : SUPPLIER_WORKSPACE_READONLY_PROFILE_SELECT;
}
