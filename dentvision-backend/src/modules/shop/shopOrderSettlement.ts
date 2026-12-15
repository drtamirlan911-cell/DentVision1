import { parseTengeToMinor } from '../../lib/money.js';

export interface ShopSettlementLine {
  supplier_id?: unknown;
  supplierId?: unknown;
  price?: unknown;
  quantity?: unknown;
  qty?: unknown;
}

export interface ShopSettlementAllocation {
  sellerType: 'SUPPLIER' | 'PLATFORM';
  sellerId: string;
  amountMinor: bigint;
}

/**
 * Build exact, auditable seller allocations from the immutable merchandise
 * lines stored on a new checkout order. Platform-owned merchandise is never
 * swept into the last supplier's residual share. Delivery quotes are excluded
 * from this calculation while their charge status is PREVIEW_ONLY.
 */
export function resolveShopOrderSettlementAllocations(
  rawItems: unknown,
  expectedAmountMinor: bigint,
): ShopSettlementAllocation[] | null {
  if (!Array.isArray(rawItems) || expectedAmountMinor < 0n) return null;

  const bySupplier = new Map<string, bigint>();
  let platformAmount = 0n;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const line = raw as ShopSettlementLine;
    const priceRaw = line.price;
    const quantityRaw = line.quantity ?? line.qty ?? 1;
    const quantity = Number(quantityRaw);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) return null;

    let unitPriceMinor: bigint;
    try {
      if (typeof priceRaw !== 'number' && typeof priceRaw !== 'string') return null;
      unitPriceMinor = parseTengeToMinor(priceRaw);
    } catch {
      return null;
    }
    if (unitPriceMinor < 0n) return null;
    const lineAmount = unitPriceMinor * BigInt(quantity);
    const rawSupplierId = line.supplier_id ?? line.supplierId;
    const supplierId = rawSupplierId == null ? '' : String(rawSupplierId).trim();
    if (supplierId) {
      if (supplierId.length > 128) return null;
      bySupplier.set(supplierId, (bySupplier.get(supplierId) || 0n) + lineAmount);
    } else {
      platformAmount += lineAmount;
    }
  }

  const merchandiseTotal = [...bySupplier.values()].reduce((sum, amount) => sum + amount, platformAmount);
  if (merchandiseTotal !== expectedAmountMinor) return null;

  const allocations: ShopSettlementAllocation[] = [...bySupplier.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .filter(([, amountMinor]) => amountMinor > 0n)
    .map(([sellerId, amountMinor]) => ({ sellerType: 'SUPPLIER', sellerId, amountMinor }));

  if (platformAmount > 0n) {
    allocations.push({ sellerType: 'PLATFORM', sellerId: 'system', amountMinor: platformAmount });
  }

  return allocations;
}
