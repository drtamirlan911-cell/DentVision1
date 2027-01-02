import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supplierMemberFindUnique, supplierFindUnique, organizationFindUnique, organizationFindFirst, resolveOverrides } = vi.hoisted(() => ({
  supplierMemberFindUnique: vi.fn(),
  supplierFindUnique: vi.fn(),
  organizationFindUnique: vi.fn(),
  organizationFindFirst: vi.fn(),
  resolveOverrides: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    supplierMember: { findUnique: supplierMemberFindUnique },
    supplier: { findUnique: supplierFindUnique },
    organization: { findUnique: organizationFindUnique, findFirst: organizationFindFirst },
  },
}));
vi.mock('../../lib/resolvePermissions.js', () => ({
  resolveUserPermissionOverrides: resolveOverrides,
}));

import { requireSupplierWorkspacePermission } from './supplierPermission.middleware.js';

const supplierUser = {
  id: 'user-1',
  supplierId: 'supplier-1',
  organizationId: 'supplier-org-1',
};

function response() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as any;
}

async function invoke(user: Record<string, unknown> = supplierUser, required: 'shop.read' | 'shop.write' = 'shop.write') {
  const res = response();
  const next = vi.fn();
  await requireSupplierWorkspacePermission(required)({ user } as any, res, next);
  return { res, next };
}

beforeEach(() => {
  supplierMemberFindUnique.mockReset().mockResolvedValue({ role: 'manager' });
  supplierFindUnique.mockReset().mockResolvedValue({ isActive: true, status: 'verified' });
  organizationFindFirst.mockReset().mockResolvedValue(null);
  organizationFindUnique.mockReset().mockResolvedValue({
    id: 'supplier-org-1',
    type: 'SUPPLIER_COMPANY',
    originalType: 'Supplier',
    originalId: 'supplier-1',
    archivedAt: null,
  });
  resolveOverrides.mockReset().mockResolvedValue({ allowed: [], denied: [] });
});

describe('supplier catalogue mutation permission middleware', () => {
  it('allows a manager with the default shop.write baseline in the exact active supplier context', async () => {
    const { res, next } = await invoke();
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
    expect(resolveOverrides).toHaveBeenCalledWith('user-1', 'supplier-org-1');
  });

  it('allows a seller to read the catalogue but keeps management actions denied', async () => {
    supplierMemberFindUnique.mockResolvedValue({ role: 'seller' });
    const read = await invoke(supplierUser, 'shop.read');
    expect(read.next).toHaveBeenCalledOnce();
    expect(read.res.status).not.toHaveBeenCalled();

    const mutation = await invoke(supplierUser, 'shop.write');
    expect(mutation.next).not.toHaveBeenCalled();
    expect(mutation.res.status).toHaveBeenCalledWith(403);
  });

  it('denies a read-only seller before the route can mutate a product', async () => {
    supplierMemberFindUnique.mockResolvedValue({ role: 'seller' });
    const { res, next } = await invoke();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUPPLIER_PERMISSION_REQUIRED' }));
  });

  it('allows a seller only after an explicit scoped ALLOW', async () => {
    supplierMemberFindUnique.mockResolvedValue({ role: 'seller' });
    resolveOverrides.mockResolvedValue({ allowed: ['shop.write'], denied: [] });
    const { res, next } = await invoke();
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('lets an explicit DENY override the manager baseline', async () => {
    resolveOverrides.mockResolvedValue({ allowed: [], denied: ['shop.write'] });
    const { res, next } = await invoke();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('refuses an Organization context that belongs to another supplier', async () => {
    organizationFindUnique.mockResolvedValue({
      id: 'another-org',
      type: 'SUPPLIER_COMPANY',
      originalType: 'Supplier',
      originalId: 'supplier-2',
      archivedAt: null,
    });
    const { res, next } = await invoke();
    expect(next).not.toHaveBeenCalled();
    expect(resolveOverrides).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUPPLIER_CONTEXT_MISMATCH' }));
  });

  it('revalidates membership and supplier availability on every request', async () => {
    supplierMemberFindUnique.mockResolvedValue(null);
    const missingMembership = await invoke();
    expect(missingMembership.next).not.toHaveBeenCalled();
    expect(missingMembership.res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUPPLIER_MEMBERSHIP_REVOKED' }));

    supplierMemberFindUnique.mockResolvedValue({ role: 'manager' });
    supplierFindUnique.mockResolvedValue({ isActive: false, status: 'suspended' });
    const suspended = await invoke();
    expect(suspended.next).not.toHaveBeenCalled();
    expect(suspended.res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUPPLIER_NOT_ACTIVE' }));
  });

  it('recovers the canonical Organization for a legacy supplier token before resolving scoped overrides', async () => {
    organizationFindFirst.mockResolvedValue({
      id: 'supplier-org-1',
      type: 'SUPPLIER_COMPANY',
      originalType: 'Supplier',
      originalId: 'supplier-1',
      archivedAt: null,
    });
    resolveOverrides.mockResolvedValue({ allowed: [], denied: ['shop.write'] });

    const { res, next } = await invoke({ id: 'user-1', supplierId: 'supplier-1' });

    expect(next).not.toHaveBeenCalled();
    expect(organizationFindFirst).toHaveBeenCalledWith({
      where: { type: 'SUPPLIER_COMPANY', originalType: 'Supplier', originalId: 'supplier-1' },
      select: { id: true, type: true, originalType: true, originalId: true, archivedAt: true },
    });
    expect(resolveOverrides).toHaveBeenCalledWith('user-1', 'supplier-org-1');
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('preserves truly legacy supplier records without a canonical Organization', async () => {
    organizationFindFirst.mockResolvedValue(null);
    const { res, next } = await invoke({ id: 'user-1', supplierId: 'supplier-1' });

    expect(next).toHaveBeenCalledOnce();
    expect(organizationFindUnique).not.toHaveBeenCalled();
    expect(resolveOverrides).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('fails closed when scoped permission resolution is unavailable', async () => {
    resolveOverrides.mockRejectedValue(new Error('database unavailable'));
    const { res, next } = await invoke();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SUPPLIER_PERMISSION_UNAVAILABLE' }));
  });
});

describe('supplier catalog route permission contracts', () => {
  it('protects supplier workspace read surfaces and delivery configuration with explicit permissions', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'), 'utf8');

    for (const route of [
      "supplierWorkspaceRouter.get('/dashboard'",
      "supplierWorkspaceRouter.get('/insights'",
      "supplierWorkspaceRouter.get('/products'",
      "supplierWorkspaceRouter.get('/analytics'",
    ]) {
      const start = source.indexOf(route);
      expect(start).toBeGreaterThanOrEqual(0);
      const signature = source.slice(start, source.indexOf('async (req', start));
      expect(signature).toContain('requireSupplierCatalogRead');
    }

    for (const route of [
      "supplierWorkspaceRouter.get('/cashback-rules'",
      "supplierWorkspaceRouter.get('/delivery-zones'",
    ]) {
      const start = source.indexOf(route);
      expect(start).toBeGreaterThanOrEqual(0);
      const signature = source.slice(start, source.indexOf('async (req', start));
      expect(signature).toContain('requireSupplierWrite');
    }
  });

  it('protects quick-add and every supplier product mutation with shop.write', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/shop/shop.routes.ts'), 'utf8');

    for (const route of [
      "shopRouter.post('/product-presets/quick-add'",
      "shopRouter.post('/products'",
      "shopRouter.patch('/products/:id'",
      "shopRouter.delete('/products/:id'",
    ]) {
      const start = source.indexOf(route);
      expect(start).toBeGreaterThanOrEqual(0);
      const signature = source.slice(start, source.indexOf('async (req', start));
      expect(signature).toContain("requireSupplierWorkspacePermission('shop.write')");
    }
  });
});
