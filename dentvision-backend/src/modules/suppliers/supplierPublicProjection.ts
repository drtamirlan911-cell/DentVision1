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
