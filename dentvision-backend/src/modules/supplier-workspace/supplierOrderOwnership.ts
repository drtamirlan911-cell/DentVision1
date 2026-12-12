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
    if (legacySupplierId && supplierId === legacySupplierId) return true;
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
