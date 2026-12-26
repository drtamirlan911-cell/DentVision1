import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'),
  'utf8',
);

describe('supplier team member removal contract', () => {
  it('allows the owner to remove any non-owner membership, not only managers', () => {
    const start = routes.indexOf("supplierWorkspaceRouter.delete('/team/:memberId'");
    const end = routes.indexOf("\n});", start) + 4;
    const route = routes.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('requireSupplierTeamManage');
    expect(routes).toContain("const requireSupplierTeamManage = requireSupplierPermission('staff.manage'");
    expect(route).toContain("where: { id: memberId, supplierId }");
    expect(route).toContain("if (target.role === 'owner')");
    expect(route).toContain('role: target.role');
    expect(route).not.toContain("role: 'manager'");
  });

  it('re-checks the observed role and tenant identity atomically before revoking scoped access', () => {
    const start = routes.indexOf("supplierWorkspaceRouter.delete('/team/:memberId'");
    const end = routes.indexOf("\n});", start) + 4;
    const route = routes.slice(start, end);
    const transaction = route.slice(route.indexOf('prisma.$transaction'));

    expect(transaction).toContain('id: target.id');
    expect(transaction).toContain('supplierId');
    expect(transaction).toContain('userId: target.userId');
    expect(transaction).toContain('role: target.role');
    expect(transaction).toContain('tx.branchMember.deleteMany');
    expect(transaction).toContain('tx.personRole.deleteMany');
    expect(transaction).toContain('tx.personPermissionOverride.updateMany');
    expect(transaction).toContain("select: { id: true, organizationId: true }");
    expect(transaction).toContain("scopeType: 'organization', scopeId: person.organizationId");
    expect(transaction).not.toContain('scopeId: req.user!.organizationId');
    expect(transaction).toContain('data: { expiresAt: new Date() }');
    expect(transaction).toContain("action: 'supplier.member_removed'");
    expect(transaction).toContain('removedRole: target.role');
  });

  it('keeps the historical Person identity after supplier access is revoked', () => {
    const start = routes.indexOf("supplierWorkspaceRouter.delete('/team/:memberId'");
    const end = routes.indexOf("\n});", start) + 4;
    const route = routes.slice(start, end);
    expect(route).toContain('Keep the Person identity so old orders, invoices and audit references');
    expect(route).not.toContain('tx.person.delete');
  });
});
