export type SupplierOrderLine = {
  product_id?: unknown;
  productId?: unknown;
  supplier_id?: unknown;
  supplierId?: unknown;
};

export type SupplierShipmentState = {
  supplierId?: unknown;
  status?: unknown;
};

/**
 * A marketplace order may contain lines from multiple sellers. The canonical
 * order.supplierId is only a legacy/primary-seller pointer; the line snapshot
 * supplier_id is authoritative for a line. Older snapshots without seller ID
 * fall back to the current product ownership relation.
 */
export function orderHasSupplierLine(
  rawItems: unknown,
  supplierId: string,
  supplierProductIds: ReadonlySet<string>,
  legacySupplierId?: string | null,
): boolean {
  if (!supplierId || !Array.isArray(rawItems)) return false;

  return rawItems.some((rawItem) => {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return false;
    const item = rawItem as SupplierOrderLine;
    const lineSupplierId = String(item.supplier_id ?? item.supplierId ?? '').trim();
    if (lineSupplierId) return lineSupplierId === supplierId;

    const productId = String(item.product_id ?? item.productId ?? '').trim();
    if (!productId) return false;
    // Historical single-seller orders did not snapshot the seller on each
    // line. Their order-level supplier remains authoritative after catalog
    // ownership changes; use live product ownership only when no legacy owner
    // was recorded on the order.
    if (legacySupplierId) return supplierId === legacySupplierId;
    return supplierProductIds.has(productId);
  });
}

/** Resolve the unique seller set persisted on order lines, with a legacy fallback. */
export function getOrderSupplierIds(rawItems: unknown, legacySupplierId?: string | null): string[] {
  const supplierIds = new Set<string>();
  let hasLegacyLine = false;
  if (Array.isArray(rawItems)) {
    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      const item = rawItem as SupplierOrderLine;
      const supplierId = String(item.supplier_id ?? item.supplierId ?? '').trim();
      if (supplierId) {
        supplierIds.add(supplierId);
        continue;
      }
      const productId = String(item.product_id ?? item.productId ?? '').trim();
      if (productId) hasLegacyLine = true;
    }
  }

  // Mixed-version orders may have some persisted seller snapshots and some
  // legacy lines. Keep the primary seller in the expected set for those
  // unassigned legacy lines; the Set deduplicates it when already present.
  if (hasLegacyLine) {
    const fallback = String(legacySupplierId || '').trim();
    if (fallback) supplierIds.add(fallback);
  }

  return [...supplierIds].sort();
}

/**
 * An order is complete only after every seller represented on its persisted
 * order lines has a delivered shipment. A primary Order.supplierId pointer is
 * used only for legacy orders whose line snapshots predate seller ownership.
 */

/**
 * Resolve every seller represented by a whole order. Unlike a shipment owner
 * check, cancellation must prove that the requesting seller is the only seller
 * before it mutates the order-level status or restores inventory.
 *
 * Legacy lines use the historical order supplier when present, otherwise the
 * live product owner map. An incomplete or malformed snapshot fails closed.
 */
export function resolveOrderSupplierIds(
  rawItems: unknown,
  legacySupplierId?: string | null,
  legacyProductOwners: ReadonlyMap<string, string | null> = new Map(),
): string[] | null {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return null;

  const sellers = new Set<string>();
  const legacyOwner = String(legacySupplierId || '').trim();

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return null;
    const item = rawItem as SupplierOrderLine;
    const productId = String(item.product_id ?? item.productId ?? '').trim();
    if (!productId) return null;

    const snapshotSupplierId = String(item.supplier_id ?? item.supplierId ?? '').trim();
    const sellerId = snapshotSupplierId || legacyOwner || String(legacyProductOwners.get(productId) || '').trim();
    if (!sellerId) return null;
    sellers.add(sellerId);
  }

  return [...sellers].sort();
}


/** Suppliers may cancel only before dispatch; a shipment record is durable proof that inventory has left the seller. */
export function canSupplierCancelBeforeDispatch(orderStatus: unknown, hasShipment: boolean): boolean {
  const status = String(orderStatus || '').trim().toLowerCase();
  return ['pending', 'packing'].includes(status) && !hasShipment;
}

export function areAllSupplierShipmentsDelivered(
  rawItems: unknown,
  rawShipments: unknown,
  legacySupplierId?: string | null,
): boolean {
  const expectedSupplierIds = getOrderSupplierIds(rawItems, legacySupplierId);
  if (expectedSupplierIds.length === 0 || !Array.isArray(rawShipments)) return false;

  const deliveredSupplierIds = new Set<string>();
  for (const rawShipment of rawShipments) {
    if (!rawShipment || typeof rawShipment !== 'object' || Array.isArray(rawShipment)) continue;
    const shipment = rawShipment as SupplierShipmentState;
    if (String(shipment.status || '').trim().toLowerCase() !== 'delivered') continue;
    const supplierId = String(shipment.supplierId || '').trim();
    if (supplierId) deliveredSupplierIds.add(supplierId);
  }

  return expectedSupplierIds.every((supplierId) => deliveredSupplierIds.has(supplierId));
}
