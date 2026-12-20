import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'), 'utf8');

describe('supplier legal identity edit authorization', () => {
  it('locks legal identity fields once supplier review has started', () => {
    const route = source.slice(
      source.indexOf("supplierWorkspaceRouter.patch('/me'"),
      source.indexOf("// Supplier legal/compliance documents"),
    );
    expect(route).toContain('FOR UPDATE');
    expect(route).toContain('getChangedSupplierIdentityFields(current, b)');
    expect(route).toContain("current.status !== 'pending'");
    expect(route).toContain("'SUPPLIER_LEGAL_IDENTITY_LOCKED'");
    expect(route).toContain('select: { id: true, status: true, name: true, bin: true, legalAddress: true, contactPerson: true }');
  });

  it('keeps contact and operational updates separate from legal identity checks', () => {
    const route = source.slice(
      source.indexOf("supplierWorkspaceRouter.patch('/me'"),
      source.indexOf("// Supplier legal/compliance documents"),
    );
    expect(route).toContain('b.city !== undefined');
    expect(route).toContain('b.phone !== undefined');
    expect(route).toContain('b.email !== undefined');
    expect(route).toContain('parseSupplierProfilePatch(req.body)');
    expect(route).toContain("type: 'SUPPLIER_COMPANY'");
    expect(route).toContain('originalId: supplierId');
    expect(route).toContain("action: 'supplier.profile_updated'");
    expect(route).toContain('}, tx);');
  });
});
