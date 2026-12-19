import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const routes = read('dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts');
const shop = read('dentvision-backend/src/modules/shop/shop.routes.ts');
const dashboard = read('dentvision-backend/src/modules/supplier-workspace/supplierDashboard.ts');
const schema = read('dentvision-backend/prisma/schema.prisma');
const migration = read('dentvision-backend/prisma/migrations/20261121210000_supplier_dispute_response/migration.sql');
const ui = read('src/pages/supplier/SupplierWorkspace.tsx');
const api = read('src/utils/api.ts');
const returnRouteStart = routes.indexOf("supplierWorkspaceRouter.post('/returns/:id/respond'");
const returnRouteEnd = routes.indexOf("supplierWorkspaceRouter.patch('/orders/:id/status'", returnRouteStart);
const returnRoute = routes.slice(returnRouteStart, returnRouteEnd === -1 ? undefined : returnRouteEnd);
const ownershipHelperStart = routes.indexOf('async function supplierOwnsOrderLine(');
const ownershipHelperEnd = routes.indexOf('// Supplier answers are evidence', ownershipHelperStart);
const ownershipHelper = routes.slice(ownershipHelperStart, ownershipHelperEnd);
describe('supplier return response boundary', () => {
  it('stores one supplier-scoped response linked to dispute and order', () => {
    expect(schema).toContain('model SupplierDisputeResponse');
    expect(schema).toContain('@@unique([disputeId, supplierId])');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "supplier_dispute_responses"');
    expect(migration).toContain('"disputeId"');
  });
  it('requires the active supplier write role and verifies ownership of an order line', () => {
    expect(returnRouteStart).toBeGreaterThanOrEqual(0);
    expect(returnRoute).toContain("supplierWorkspaceRouter.post('/returns/:id/respond', requireSupplierOrdersManage");
    expect(ownershipHelper).toContain('async function supplierOwnsOrderLine(supplierId: string, disputeId: string, orderId: string, client: any = prisma)');
    expect(ownershipHelper).toContain('OR: [{ supplierId }, { supplierId: null }]');
    expect(ownershipHelper).toContain('order.supplierId');
    expect(ownershipHelper).toContain('productOwners.get(productId)');
    expect(shop).toContain('order.supplierId');
    expect(shop).toContain('legacyProductOwners');
    expect(ownershipHelper).toContain('expectedSupplierId === supplierId');
    expect(returnRoute).toContain('supplierOwnsOrderLine(supplierId, disputeId, dispute.refId, tx)');
    expect(returnRoute).not.toContain('orderHasSupplierLine(');
    expect(returnRoute).toContain("!['order', 'shop_order'].includes(dispute.refType.trim().toLowerCase())");
    expect(returnRoute).toContain('ACKNOWLEDGE_RETURN_REQUEST');
    expect(returnRoute).toContain('CONTEST_RETURN_REQUEST');
  });
  it('does not let the supplier close a platform dispute or trigger a refund', () => {
    expect(returnRoute).not.toContain('reverseCashback');
    expect(returnRoute).not.toContain('dispute.update');
    expect(returnRoute).not.toContain('dispute.updateMany');
    expect(returnRoute).toContain('writeAuditLog');
    expect(returnRoute).toContain('idempotent: true');
    expect(returnRoute).toContain('FOR UPDATE');
    expect(returnRoute).toContain('}, tx);');
  });
  it('returns only disputes attached to supplier-owned orders/products and scopes responses to this supplier', () => {
    expect(dashboard).toContain('supplierId: null, order: { is: { supplierId } }');
    expect(dashboard).toContain('supplierResponses: {\n        where: { supplierId }');
    expect(dashboard).toContain('returnItems: {\n        where: {\n          OR: [');
    expect(dashboard).toContain('supplierResponses');
    expect(dashboard).toContain('order: { is: { supplierId } }');
  });
  it('wires an audited response composer into the supplier workspace', () => {
    expect(api).toContain('respondToReturn');
    expect(ui).toContain('handleSupplierDisputeResponse');
    expect(ui).toContain('supplierWs.respondToReturn');
    expect(ui).toContain('не списывает средства');
  });
});
