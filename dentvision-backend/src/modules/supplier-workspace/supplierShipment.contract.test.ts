import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const routes = read('dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts');
const dashboard = read('dentvision-backend/src/modules/supplier-workspace/supplierDashboard.ts');
const schema = read('dentvision-backend/prisma/schema.prisma');
const migration = read('dentvision-backend/prisma/migrations/20261121200000_supplier_shipment_delivery_evidence/migration.sql');
const deliveryRouteEnd = routes.indexOf("supplierWorkspaceRouter.post('/returns/:id/respond'");

describe('supplier shipment and proof-of-delivery contract', () => {
  it('stores seller-scoped shipments and durable event history', () => {
    expect(schema).toContain('model SupplierShipment');
    expect(schema).toContain('model SupplierShipmentEvent');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "supplier_shipments"');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS "supplier_shipment_events"');
    expect(migration).toContain('UNIQUE INDEX IF NOT EXISTS "supplier_shipments_supplierId_orderId_key"');
  });

  it('separates buyer-order read access from shipping and delivery mutation', () => {
    expect(routes).toContain("supplierWorkspaceRouter.get('/orders', requireSupplierOrdersRead");
    expect(routes).toContain("supplierWorkspaceRouter.get('/orders/:id/fulfillment', requireSupplierOrdersRead");
    expect(routes).toContain("supplierWorkspaceRouter.post('/orders/:id/shipments', requireSupplierOrdersManage");
    expect(routes).toContain("supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation', requireSupplierOrdersManage");
    expect(routes).toContain("supplierWorkspaceRouter.patch('/orders/:id/status', requireSupplierOrdersManage");
    expect(dashboard).toContain("canSupplierWorkspacePermission(role, 'orders.read', overrides)");
  });

  it('binds the organization claim to the exact live supplier before resolving overrides', () => {
    const contextStart = routes.indexOf('async function requireSupplierContext');
    const contextEnd = routes.indexOf('async function getSupplierScopedPermissionOverrides', contextStart);
    const context = routes.slice(contextStart, contextEnd);
    expect(context).toContain('prisma.organization.findUnique');
    expect(context).toContain("organization.type || '').toUpperCase() !== 'SUPPLIER_COMPANY'");
    expect(context).toContain("organization.originalType || '').toLowerCase() !== 'supplier'");
    expect(context).toContain('String(organization.originalId || \'\') !== supplierId');
    expect(context).toContain("code: 'SUPPLIER_CONTEXT_MISMATCH'");
    expect(context.indexOf('SUPPLIER_CONTEXT_MISMATCH')).toBeLessThan(context.indexOf("req.user!.supplierRole = String(membership.role || '')"));
    expect(contextEnd).toBeGreaterThan(contextStart);
  });

  it('does not permit status-only shipping or delivery', () => {
    expect(routes).toContain('SUPPLIER_SHIPMENT_REQUIRED');
    expect(routes).toContain('SUPPLIER_DELIVERY_PROOF_REQUIRED');
    expect(routes).toContain("supplierWorkspaceRouter.post('/orders/:id/shipments'");
    expect(routes).toContain("supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation'");
    expect(routes).not.toContain("const allowed = ['packing', 'shipped', 'delivered', 'cancelled']");
  });

  it('requires carrier, tracking number, HTTPS proof and recipient before delivery close-out', () => {
    expect(routes).toContain('trackingNumber');
    expect(routes).toContain('isSecureEvidenceUrl(proofUrl)');
    expect(routes).toContain('recipientName.length < 2');
    expect(routes).toContain('proofOfDeliveryUrl: proofUrl');
    expect(routes).toContain("eventType: 'DELIVERED'");
  });

  it('keeps historical order lines visible to their snapshotted seller after catalogue ownership changes', () => {
    expect(dashboard).toContain("const lineSupplierId = String(it.supplier_id ?? it.supplierId ?? '').trim()");
    expect(dashboard).toContain('return lineSupplierId ? lineSupplierId === supplierId : (order.supplierId ? order.supplierId === supplierId : productIds.has(pid))');
  });

  it('authorizes every seller against its own persisted order lines, not the legacy primary seller pointer', () => {
    expect(routes).toContain('orderHasSupplierLine(locked[0].items, supplierId, ownedProductIds, locked[0].supplierId)');
    expect(routes.match(/orderHasSupplierLine\(locked\[0\]\.items, supplierId, ownedProductIds, locked\[0\]\.supplierId\)/g)).toHaveLength(2);
    expect(routes).not.toContain('if (locked[0].supplierId && locked[0].supplierId !== supplierId)');
  });


  it('blocks supplier-wide cancellation for multi-seller and online-paid orders before status or stock mutation', () => {
    const cancellation = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.patch('/orders/:id/status'"),
      routes.indexOf("supplierWorkspaceRouter.post('/promotions'"),
    );
    expect(cancellation).toContain('resolveOrderSupplierIds(current.items, current.supplierId, legacyProductOwners)');
    expect(cancellation).toContain('SUPPLIER_MULTI_SELLER_CANCELLATION_BLOCKED');
    expect(cancellation).toContain('SUPPLIER_CANCEL_REQUIRES_PLATFORM_REFUND');
    expect(cancellation).toContain('SUPPLIER_CANCEL_AFTER_DISPATCH_BLOCKED');
    expect(cancellation).toContain('canSupplierCancelBeforeDispatch(current.status, Boolean(shipment))');

    expect(cancellation).toContain("current.paymentStatus !== 'pending'");
    expect(cancellation).toContain("paymentMethod !== 'cash'");
    expect(cancellation).toContain("status: { in: ['pending', 'paid'] }");
    expect(cancellation).toContain('FOR UPDATE');
    const sellerGuard = cancellation.indexOf('if (!sellerIds || sellerIds.length !== 1 || sellerIds[0] !== supplierId)');
    const paymentGuard = cancellation.indexOf("current.paymentStatus !== 'pending'");
    const paymentIntentCheck = cancellation.lastIndexOf('const paymentIntent = await tx.payment.findFirst({');
    const compareAndSet = cancellation.indexOf('const claimed = await tx.order.updateMany({');
    const stockRestore = cancellation.indexOf('for (const [productId, quantity] of quantities)');
    expect(sellerGuard).toBeGreaterThanOrEqual(0);
    expect(paymentGuard).toBeGreaterThanOrEqual(0);
    expect(paymentIntentCheck).toBeGreaterThan(paymentGuard);
    expect(compareAndSet).toBeGreaterThan(paymentIntentCheck);
    expect(stockRestore).toBeGreaterThan(compareAndSet);
    expect(cancellation).toContain('SUPPLIER_CANCEL_INVENTORY_RECONCILIATION_REQUIRED');
    expect(cancellation).toContain("current.cancelReason !== 'supplier_requested'");
    expect(cancellation).toContain("return { kind: 'refund_retry' as const, order: retryOrder }");
    expect(cancellation).toContain('refundPending: true');
    expect(cancellation).toContain('refundCompletedAt: completedAt');
    expect(cancellation).toContain('SUPPLIER_ORDER_CANCELLATION_REFUND_PENDING');
    expect(cancellation).toContain("reason: 'supplier_cancelled'");
    expect(cancellation).not.toContain(".catch((err) => console.error('[dentcash reverse]'"); 
  });

  it('surfaces pending cancellation refunds and exposes a supplier retry action', () => {
    const dashboardSource = read('dentvision-backend/src/modules/supplier-workspace/supplierDashboard.ts');
    const uiSource = read('src/pages/supplier/SupplierWorkspace.tsx');
    const apiSource = read('src/utils/api.ts');
    expect(dashboardSource).toContain('cancellationRefundPending: order.status === \'cancelled\'');
    expect(dashboardSource).toContain('cancellationMeta.refundPending === true');
    expect(uiSource).toContain('o.cancellationRefundPending');
    expect(uiSource).toContain("handleOrderStatus(o.id, 'cancelled')");
    expect(uiSource).toContain('Повторить возврат DentCash');
    expect(apiSource).toContain('data.refundPending !== undefined');
  });

  it('replaces only the selected product target without retiring a shared campaign', () => {
    const promotionRoute = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.post('/promotions'"),
      routes.indexOf("supplierWorkspaceRouter.get('/cashback-rules'"),
    );
    const promotionLock = promotionRoute.indexOf('pg_advisory_xact_lock(hashtext(');
    const promotionRead = promotionRoute.indexOf('tx.shopPromotion.findMany');
    expect(promotionLock).toBeGreaterThanOrEqual(0);
    expect(promotionLock).toBeLessThan(promotionRead);
    expect(promotionRoute).toContain('planSupplierPromotionReplacement(priorPromotions, product.id)');
    expect(promotionRoute).toContain('select: { id: true, productIds: true, categoryIds: true }');
    expect(promotionRoute).toContain('for (const update of replacementPlan.productIdUpdates)');
    expect(promotionRoute).toContain('data: { productIds: update.productIds }');
    expect(promotionRoute).toContain('replacementPlan.deactivateIds');
    expect(promotionRoute).toContain('replacementPlan.preservedCategoryPromotionIds');
    expect(promotionRoute).not.toContain('priorPromotions.filter((row) => Array.isArray(row.productIds)');
  });

  it('creates a real supplier-scoped ShopPromotion with optional cashback', () => {
    const promotionRoute = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.post('/promotions'"),
      routes.indexOf("supplierWorkspaceRouter.get('/cashback-rules'"),
    );
    expect(promotionRoute).toContain('tx.shopPromotion.create({');
    expect(promotionRoute).toContain("type: 'discount'");
    expect(promotionRoute).toContain('productIds: [product.id]');
    expect(promotionRoute).toContain('supplierId,');
    expect(promotionRoute).toContain('Number.isSafeInteger(discountPercent)');
    expect(promotionRoute).toContain('tx.shopPromotion.findMany({');
    expect(promotionRoute).toContain('tx.shopPromotion.updateMany({');
    expect(promotionRoute).toContain('tx.cashbackRule.updateMany({');
    expect(promotionRoute).toContain("scope: 'PRODUCT'");
    expect(promotionRoute).toContain('scopeKey: product.id');
    expect(promotionRoute).toContain('replacedPromotionIds');
    expect(promotionRoute).not.toContain('[АКЦИЯ]');
  });

  it('preserves an explicit zero cashback rate in the supplier promotion form', () => {
    const uiSource = read('src/pages/supplier/SupplierWorkspace.tsx');
    expect(uiSource).toContain("promoForm.discountPercent.trim() === '' ? 10 : Number(promoForm.discountPercent)");
    expect(uiSource).toContain("promoForm.cashbackPercent.trim() === '' ? 10 : Number(promoForm.cashbackPercent)");
    expect(uiSource).toContain('result?.cashbackRule');
    expect(uiSource).toContain('Скидочная акция создана без дополнительного кэшбэка');
    expect(uiSource).not.toContain('Number(promoForm.cashbackPercent) || 10');
  });

  it('validates supplier product price and stock before persisting catalogue changes', () => {
    const productRoutes = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.post('/products'"),
      routes.indexOf("supplierWorkspaceRouter.delete('/products/:id'"),
    );
    expect(productRoutes).toContain("parseSupplierProductInput(req.body, 'create')");
    expect(productRoutes).toContain("parseSupplierProductInput(req.body, 'update')");
    expect(productRoutes).toContain("code: 'SUPPLIER_PRODUCT_INVALID'");
    expect(productRoutes).not.toContain('price: Number(b.price)');
    expect(productRoutes).not.toContain('stock: Number(b.stock)');
    const validation = read('dentvision-backend/src/modules/supplier-workspace/supplierProductInput.ts');
    expect(validation).toContain('MAX_PRISMA_INT = 2_147_483_647');
    expect(validation).toContain('Number.isSafeInteger');
    expect(validation).toContain('value <= 0');
  });

  it('keeps shipment and delivery audit events in the same transaction as their state changes', () => {
    const shipmentRoute = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.post('/orders/:id/shipments'"),
      routes.indexOf("supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation'"),
    );
    const deliveryRoute = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation'"),
      deliveryRouteEnd,
    );
    expect(shipmentRoute).toContain("action: 'SUPPLIER_SHIPMENT_CREATED'");
    expect(shipmentRoute).toContain('}, tx);');
    expect(deliveryRoute).toContain("action: 'SUPPLIER_DELIVERY_CONFIRMED'");
    expect(deliveryRoute).toContain('}, tx);');
  });

  it('retries post-delivery side effects on the same proof without recreating shipment state', () => {
    const deliveryRoute = routes.slice(
      routes.indexOf("supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation'"),
      routes.indexOf('async function supplierOwnsOrderLine'),
    );
    expect(deliveryRoute).toContain("if (shipment.status === 'delivered')");
    expect(deliveryRoute).toContain("return { kind: 'idempotent' as const, shipment, orderCompleted }");
    expect(deliveryRoute).toContain("(result.kind === 'delivered' || result.kind === 'idempotent') && result.orderCompleted");
    expect(deliveryRoute).toContain("import('../dentcash/cashback.engine.js')");
    expect(deliveryRoute).toContain("import('../inventory/orderRestock.js')");
  });

  it('finalizes a multi-seller order only after every represented supplier shipment is delivered', () => {
    const delivery = routes.slice(routes.indexOf("supplierWorkspaceRouter.post('/orders/:id/delivery-confirmation'"));
    expect(delivery).toContain('areAllSupplierShipmentsDelivered(');
    expect(delivery).toContain('legacyProductIds');
    expect(delivery).toContain('const legacyProductOwners = new Map(');
    expect(delivery.split('legacyProductOwners,').length - 1).toBe(2);
    expect(delivery).toContain('locked[0].items');
    expect(delivery).toContain('orderShipments');
    expect(delivery).toContain("status: { in: ['packing', 'shipped'] }");
    expect(delivery).toContain("status: 'delivered', deliveredAt: new Date()");
    expect(delivery).toContain("(result.kind === 'delivered' || result.kind === 'idempotent') && result.orderCompleted");
    expect(delivery).toContain('releaseOrderCashback(orderId)');
    expect(delivery).toContain('restockFromOrder(orderId)');
    expect(delivery).not.toContain('if (locked[0].supplierId === supplierId)');
  });
});
