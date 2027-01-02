import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SUPPLIER_MARKETPLACE_SELECT,
  SUPPLIER_SHOP_SELECT,
  SUPPLIER_WORKSPACE_PROFILE_SELECT,
  SUPPLIER_WORKSPACE_READONLY_PROFILE_SELECT,
  supplierWorkspaceProfileSelect,
} from './supplierPublicProjection.js';

const suppliersRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/suppliers/suppliers.routes.ts'), 'utf8');
const workspaceRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'), 'utf8');
const shopRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/shop/shop.routes.ts'), 'utf8');

describe('supplier response data projections', () => {
  it('keeps public directory fields limited to marketplace business information', () => {
    const keys = Object.keys(SUPPLIER_MARKETPLACE_SELECT);
    expect(keys).toContain('name');
    expect(keys).toContain('city');
    expect(keys).toContain('phone');
    expect(keys).not.toContain('bin');
    expect(keys).not.toContain('legalAddress');
    expect(keys).not.toContain('contactPerson');
    expect(keys).not.toContain('bankDetails');
    expect(keys).not.toContain('deliveryConfig');
    expect(keys).not.toContain('documents');
    expect(keys).not.toContain('members');
  });

  it('keeps the shop discovery query on a narrow public projection', () => {
    const keys = Object.keys(SUPPLIER_SHOP_SELECT);
    expect(keys).toContain('city');
    expect(keys).toContain('deliveryZones');
    expect(keys).not.toContain('bankDetails');
    expect(keys).not.toContain('documents');
    expect(keys).not.toContain('deliveryConfig');
    expect(keys).not.toContain('commissionRate');
  });

  it('removes legal identity fields from the read-only supplier employee projection', () => {
    const keys = Object.keys(SUPPLIER_WORKSPACE_READONLY_PROFILE_SELECT);
    expect(keys).toContain('name');
    expect(keys).toContain('city');
    expect(keys).toContain('phone');
    expect(keys).not.toContain('bin');
    expect(keys).not.toContain('legalAddress');
    expect(keys).not.toContain('contactPerson');
    expect(supplierWorkspaceProfileSelect(false)).toBe(SUPPLIER_WORKSPACE_READONLY_PROFILE_SELECT);
    expect(supplierWorkspaceProfileSelect(true)).toBe(SUPPLIER_WORKSPACE_PROFILE_SELECT);
  });

  it('keeps the active supplier profile free of banking and delivery credentials', () => {
    const keys = Object.keys(SUPPLIER_WORKSPACE_PROFILE_SELECT);
    expect(keys).toContain('bin');
    expect(keys).toContain('legalAddress');
    expect(keys).not.toContain('bankDetails');
    expect(keys).not.toContain('deliveryConfig');
    expect(keys).not.toContain('documents');
    expect(keys).not.toContain('members');
  });

  it('uses the public projection for authenticated marketplace list and detail routes', () => {
    expect(suppliersRoutes).toContain('select: SUPPLIER_MARKETPLACE_SELECT');
    expect(suppliersRoutes).toContain('isActive: true');
    expect(suppliersRoutes).toContain('SupplierStatus.verified');
    expect(suppliersRoutes).toContain('SupplierStatus.official_partner');
    expect(suppliersRoutes).not.toContain('include: { documents: true');
    expect(suppliersRoutes).not.toContain('_count: { select: { products: true, documents: true } }');
  });

  it('uses a role-specific profile projection and requires catalog read access', () => {
    expect(workspaceRoutes).toContain('supplierWorkspaceProfileSelect(');
    expect(workspaceRoutes).toContain("supplierWorkspaceRouter.get('/me', requireSupplierCatalogRead");
    const meRoute = workspaceRoutes.slice(
      workspaceRoutes.indexOf("supplierWorkspaceRouter.get('/me'"),
      workspaceRoutes.indexOf("supplierWorkspaceRouter.patch('/me'"),
    );
    expect(meRoute).not.toContain('documents');
  });

  it('does not return the raw registered legal address through marketplace supplier discovery', () => {
    const publicSupplierRoute = shopRoutes.slice(
      shopRoutes.indexOf("shopRouter.get('/suppliers'"),
      shopRoutes.indexOf('// ─── PRODUCT PRESETS'),
    );
    expect(publicSupplierRoute).not.toContain('legalAddress: s.legalAddress');
    expect(publicSupplierRoute).toContain('select: SUPPLIER_SHOP_SELECT');
  });
});
