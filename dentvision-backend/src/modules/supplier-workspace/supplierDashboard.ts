import prisma from '../../lib/prisma.js';
import { buildSupplierOrderCandidatesQuery } from './supplierOrderLookup.js';
import { getOrCreateWallet } from '../finance/finance.service.js';
import { availableBalanceMinor } from '../finance/payout.service.js';
import { projectSupplierFulfillmentDelivery } from './supplierOrderDeliveryProjection.js';
import type { ScopedPermissionOverrides } from '../../lib/resolvePermissions.js';
import { canSupplierWorkspacePermission } from './supplierAccessPolicy.js';

/**
 * Supplier finance is an owner/manager capability. Operational supplier staff
 * may read their orders, stock, returns and product analytics, but never
 * balances, seller earnings, turnover or payout records.
 */
export function canViewSupplierFinance(
  role?: string | null,
  overrides: ScopedPermissionOverrides = { allowed: [], denied: [] },
): boolean {
  return canSupplierWorkspacePermission(role, 'billing.read', overrides);
}

/** Project the shared dashboard to the finance visibility of the active member. */
export function projectSupplierDashboardForRole<T extends { kpis: object; payouts?: unknown; orders?: unknown; returns?: unknown; demandTop?: unknown; insights?: SupplierInsight[] }>(
  dashboard: T,
  role?: string | null,
  overrides: ScopedPermissionOverrides = { allowed: [], denied: [] },
) {
  const safeDashboard = { ...dashboard } as T & {
    payouts?: unknown;
    orders?: unknown;
    returns?: unknown;
    insights?: SupplierInsight[];
    kpis: Record<string, unknown>;
  };

  if (!canViewSupplierFinance(role, overrides)) {
    const safeKpis = { ...(dashboard.kpis as Record<string, unknown>) };
    for (const key of ['balanceMinor', 'accountingBalanceMinor', 'earnedMinor', 'revenue30', 'currency']) {
      delete safeKpis[key];
    }
    delete safeDashboard.payouts;
    safeDashboard.kpis = safeKpis;
  }

  // Order rows include buyer name, clinic and delivery-address information.
  // Aggregated order counters remain available, but identifiable order and
  // return records require the dedicated orders.read capability.
  if (!canSupplierWorkspacePermission(role, 'orders.read', overrides)) {
    delete safeDashboard.orders;
    delete safeDashboard.returns;
    // This duplicated top-level aggregate is also derived from order activity;
    // filtering only `insights` would leave a second disclosure path.
    delete safeDashboard.demandTop;
  }

  if (Array.isArray(safeDashboard.insights)) {
    safeDashboard.insights = projectSupplierInsightsForRole(safeDashboard.insights, role, overrides);
  }

  return safeDashboard;
}

/** Project standalone analytics with the same deny-by-default finance boundary. */
export function projectSupplierAnalyticsForRole<T extends Record<string, unknown>>(
  analytics: T,
  role?: string | null,
  overrides: ScopedPermissionOverrides = { allowed: [], denied: [] },
) {
  const safeAnalytics = { ...analytics } as T & { insights?: SupplierInsight[] };

  if (!canViewSupplierFinance(role, overrides)) {
    for (const key of ['balanceMinor', 'earnedMinor', 'revenue30', 'currency']) {
      delete safeAnalytics[key];
    }
  }

  // The standalone analytics endpoint carries the same order-derived signals
  // as the dashboard. Apply the identical orders.read boundary here as well.
  if (Array.isArray(safeAnalytics.insights)) {
    safeAnalytics.insights = projectSupplierInsightsForRole(
      safeAnalytics.insights as SupplierInsight[],
      role,
      overrides,
    );
  }

  return safeAnalytics;
}

export interface SupplierInsight {
  id: string;
  type: 'stock' | 'demand' | 'price' | 'rating' | 'promo' | 'return';
  severity: 'info' | 'warning' | 'success';
  title: string;
  message: string;
  productId?: string;
  productName?: string;
  metric?: number;
}

/**
 * Demand and open-return signals are derived from commercial order activity.
 * Keep those aggregates behind orders.read; catalogue-only staff can still see
 * stock, public-market price, rating and promotion recommendations.
 */
export function projectSupplierInsightsForRole(
  insights: readonly SupplierInsight[],
  role?: string | null,
  overrides: ScopedPermissionOverrides = { allowed: [], denied: [] },
): SupplierInsight[] {
  if (canSupplierWorkspacePermission(role, 'orders.read', overrides)) return [...insights];
  return insights.filter((insight) => insight.type !== 'demand' && insight.type !== 'return');
}

function parseOrderItems(raw: unknown): Array<{ productId?: string; product_id?: string; supplierId?: string; supplier_id?: string; name?: string; qty?: number; price?: number; quantity?: number }> {
  if (!Array.isArray(raw)) return [];
  return raw as any[];
}

function itemProductId(item: { productId?: string; product_id?: string }): string | null {
  return item.productId || item.product_id || null;
}

export async function getSupplierOrders(supplierId: string) {
  const products = await prisma.product.findMany({
    where: { supplierId },
    select: { id: true, name: true },
  });
  const productIds = new Set(products.map((p) => p.id));
  const nameById = Object.fromEntries(products.map((p) => [p.id, p.name]));

  const orderCandidates = await prisma.$queryRaw<Array<{ id: string }>>(
    buildSupplierOrderCandidatesQuery(supplierId, [...productIds]),
  );
  const candidateOrderIds = orderCandidates.map((candidate) => candidate.id);
  const orders = candidateOrderIds.length > 0
    ? await prisma.order.findMany({
        where: { id: { in: candidateOrderIds } },
        orderBy: { createdAt: 'desc' },
        include: {
          clinic: { select: { id: true, name: true, city: true } },
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      })
    : [];

  const shipments = orders.length > 0
    ? await prisma.supplierShipment.findMany({
        where: { supplierId, orderId: { in: orders.map((order) => order.id) } },
        orderBy: { createdAt: 'desc' },
      })
    : [];
  const shipmentByOrder = new Map<string, (typeof shipments)[number]>();
  for (const shipment of shipments) {
    if (!shipmentByOrder.has(shipment.orderId)) shipmentByOrder.set(shipment.orderId, shipment);
  }
  const shipmentIds = shipments.map((shipment) => shipment.id);
  const shipmentEvents = shipmentIds.length > 0
    ? await prisma.supplierShipmentEvent.findMany({
        where: { supplierId, shipmentId: { in: shipmentIds } },
        orderBy: { createdAt: 'asc' },
      })
    : [];
  const eventsByShipment = new Map<string, typeof shipmentEvents>();
  for (const event of shipmentEvents) {
    const previous = eventsByShipment.get(event.shipmentId) || [];
    previous.push(event);
    eventsByShipment.set(event.shipmentId, previous);
  }

  return orders
    .map((order) => {
      const items = parseOrderItems(order.items)
        .filter((it) => {
          const pid = itemProductId(it);
          if (!pid) return false;
          const lineSupplierId = String(it.supplier_id ?? it.supplierId ?? '').trim();
          // Persisted seller identity remains authoritative after catalogue ownership changes.
          // Older order snapshots without it use the live product owner as a legacy fallback.
          return lineSupplierId ? lineSupplierId === supplierId : (order.supplierId ? order.supplierId === supplierId : productIds.has(pid));
        })
        .map((it) => {
          const pid = itemProductId(it)!;
          const qty = Number(it.qty || it.quantity || 1);
          const price = Number(it.price || 0);
          return {
            productId: pid,
            name: it.name || nameById[pid] || 'Товар',
            qty,
            price,
            total: qty * price,
          };
        });

      if (items.length === 0) return null;

      const subtotal = items.reduce((s, i) => s + i.total, 0);
      const orderMeta = order.meta && typeof order.meta === 'object' && !Array.isArray(order.meta)
        ? order.meta as Record<string, unknown>
        : {};
      const delivery = projectSupplierFulfillmentDelivery({ supplierId, orderMeta });
      const cancellationMeta = orderMeta.cancellation && typeof orderMeta.cancellation === 'object' && !Array.isArray(orderMeta.cancellation)
        ? orderMeta.cancellation as Record<string, unknown>
        : {};
      return {
        id: order.id,
        status: order.status,
        cancellationRefundPending: order.status === 'cancelled'
          && cancellationMeta.requestedBy === 'supplier'
          && cancellationMeta.refundPending === true,
        supplierShipment: (() => {
          const shipment = shipmentByOrder.get(order.id);
          return shipment ? { ...shipment, events: eventsByShipment.get(shipment.id) || [] } : null;
        })(),
        supplierFulfillmentStatus: shipmentByOrder.get(order.id)?.status || order.status,
        createdAt: order.createdAt,
        clinicName: order.clinic?.name || 'Клиника',
        clinicCity: order.clinic?.city || null,
        buyerName: order.user ? `${order.user.firstName} ${order.user.lastName}`.trim() : 'Покупатель',
        items,
        subtotal,
        // Never expose the full multi-seller order total or other sellers'
        // delivery terms in this supplier-scoped projection.
        delivery,
      };
    })
    .filter(Boolean);
}

export async function buildSupplierInsights(supplierId: string): Promise<SupplierInsight[]> {
  const products = await prisma.product.findMany({ where: { supplierId } });
  const insights: SupplierInsight[] = [];

  for (const p of products) {
    if (p.stock <= 0) {
      insights.push({
        id: `stock-out-${p.id}`,
        type: 'stock',
        severity: 'warning',
        title: 'Товар закончился',
        message: `«${p.name}» — остаток 0. Пополните склад, чтобы не терять заказы.`,
        productId: p.id,
        productName: p.name,
        metric: 0,
      });
    } else if (p.stock <= 5) {
      insights.push({
        id: `stock-low-${p.id}`,
        type: 'stock',
        severity: 'warning',
        title: 'Заканчивается товар',
        message: `У вас заканчивается «${p.name}». Осталось ${p.stock} шт.`,
        productId: p.id,
        productName: p.name,
        metric: p.stock,
      });
    }
  }

  // Demand compares only this supplier's order lines. The SQL candidate query
  // applies the persisted line seller snapshot first (with the existing legacy
  // fallback) and returns IDs only; the ORM then selects no buyer/clinic fields.
  const now = Date.now();
  const nowDate = new Date(now);
  const day = 24 * 60 * 60 * 1000;
  const recentFrom = new Date(now - 14 * day);
  const prevFrom = new Date(now - 28 * day);
  const myIds = new Set(products.map((p) => p.id));
  const productIds = [...myIds];
  const demandCandidates = productIds.length
    ? await prisma.$queryRaw<Array<{ id: string }>>(
        buildSupplierOrderCandidatesQuery(supplierId, productIds, {
          createdAtFrom: prevFrom,
          createdAtBefore: nowDate,
          limit: null,
        }),
      )
    : [];
  const demandOrderIds = demandCandidates.map((candidate) => candidate.id);
  const demandOrders = demandOrderIds.length
    ? await prisma.order.findMany({
        where: { id: { in: demandOrderIds }, createdAt: { gte: prevFrom, lt: nowDate } },
        select: { items: true, createdAt: true, supplierId: true },
      })
    : [];

  const countByProduct = (rows: Array<{ items: unknown; supplierId: string | null }>) => {
    const map = new Map<string, number>();
    for (const row of rows) {
      for (const it of parseOrderItems(row.items)) {
        const pid = itemProductId(it);
        if (!pid || !myIds.has(pid)) continue;
        const lineSupplierId = String(it.supplier_id ?? it.supplierId ?? '').trim();
        // Explicit line ownership wins; legacy lines inherit the order owner,
        // and only ownerless historical rows fall back to the live product list.
        if (lineSupplierId) {
          if (lineSupplierId !== supplierId) continue;
        } else if (row.supplierId) {
          if (row.supplierId !== supplierId) continue;
        }
        map.set(pid, (map.get(pid) || 0) + Number(it.qty || it.quantity || 1));
      }
    }
    return map;
  };

  const recentOrders = demandOrders.filter((order) => new Date(order.createdAt).getTime() >= recentFrom.getTime());
  const prevOrders = demandOrders.filter((order) => new Date(order.createdAt).getTime() < recentFrom.getTime());
  const recentMap = countByProduct(recentOrders);
  const prevMap = countByProduct(prevOrders);

  for (const p of products) {
    const recent = recentMap.get(p.id) || 0;
    const prev = prevMap.get(p.id) || 0;
    if (recent >= 3 && prev > 0) {
      const growth = Math.round(((recent - prev) / prev) * 100);
      if (growth >= 20) {
        insights.push({
          id: `demand-${p.id}`,
          type: 'demand',
          severity: 'success',
          title: 'Рост спроса',
          message: `Сейчас спрос на «${p.name}» вырос на ${growth}% за 14 дней. Увеличьте остаток и включите рекламу.`,
          productId: p.id,
          productName: p.name,
          metric: growth,
        });
      }
    } else if (recent >= 5 && prev === 0) {
      insights.push({
        id: `demand-new-${p.id}`,
        type: 'demand',
        severity: 'success',
        title: 'Горячий спрос',
        message: `«${p.name}» активно покупают клиники (${recent} шт. за 2 недели). Рекомендуем промо-слот на витрине.`,
        productId: p.id,
        productName: p.name,
        metric: recent,
      });
    }
  }

  // Price vs category average (single groupBy instead of per-product query)
  const categories = Array.from(
    new Set(products.map((p) => p.category).filter((c): c is string => Boolean(c))),
  );
  const catAggs = categories.length
    ? await prisma.product.groupBy({
        by: ['category'],
        where: { category: { in: categories } },
        _sum: { price: true },
        _count: { _all: true },
      })
    : [];
  const aggByCategory = new Map(catAggs.map((a) => [a.category, a]));

  for (const p of products) {
    if (!p.category) continue;
    const agg = aggByCategory.get(p.category);
    if (!agg || !agg._count._all || agg._count._all <= 1) continue;
    // Average excluding this product's own price
    const sum = Number(agg._sum.price ?? 0);
    const avg = (sum - p.price) / (agg._count._all - 1);
    if (!avg || avg <= 0) continue;
    const deltaPct = Math.round(((p.price - avg) / avg) * 100);
    if (deltaPct > 20) {
      insights.push({
        id: `price-high-${p.id}`,
        type: 'price',
        severity: 'info',
        title: 'Цена выше рынка',
        message: `«${p.name}» дороже рынка на ${deltaPct}%. Добавьте сертификаты или скорректируйте цену.`,
        productId: p.id,
        productName: p.name,
        metric: deltaPct,
      });
    } else if (deltaPct < -15) {
      insights.push({
        id: `price-low-${p.id}`,
        type: 'price',
        severity: 'info',
        title: 'Цена ниже рынка',
        message: `«${p.name}» дешевле рынка на ${Math.abs(deltaPct)}%. Можно поднять цену или усилить маржинальность.`,
        productId: p.id,
        productName: p.name,
        metric: deltaPct,
      });
    }
  }

  // Rating
  const rated = products.filter((p) => p.rating != null);
  if (rated.length) {
    const avgRating = rated.reduce((s, p) => s + (p.rating || 0), 0) / rated.length;
    if (avgRating < 4) {
      insights.push({
        id: 'rating-low',
        type: 'rating',
        severity: 'warning',
        title: 'Рейтинг требует внимания',
        message: `Средний рейтинг товаров ${avgRating.toFixed(1)}. Улучшите описания и скорость отгрузки.`,
        metric: Number(avgRating.toFixed(1)),
      });
    } else if (avgRating >= 4.5) {
      insights.push({
        id: 'rating-high',
        type: 'rating',
        severity: 'success',
        title: 'Сильный рейтинг',
        message: `Средний рейтинг ${avgRating.toFixed(1)}. Включите рекламу на топ-позиции витрины.`,
        metric: Number(avgRating.toFixed(1)),
      });
    }
  }

  // Open returns/disputes are also scoped through the supplier-order candidate query.
  const myOrderIds = (await getSupplierOrders(supplierId)).map((o: any) => o.id);
  if (myOrderIds.length) {
    const openDisputes = await prisma.dispute.count({
      where: {
        status: { in: ['open', 'OPEN', 'pending'] },
        refType: { in: ['order', 'ORDER', 'shop_order'] },
        refId: { in: myOrderIds },
      },
    });
    if (openDisputes > 0) {
      insights.push({
        id: 'returns-open',
        type: 'return',
        severity: 'warning',
        title: 'Открытые возвраты',
        message: `У вас ${openDisputes} открытых возвратов/споров. Закройте их, чтобы не терять рейтинг.`,
        metric: openDisputes,
      });
    }
  }

  if (products.length > 0 && !insights.some((i) => i.type === 'promo')) {
    insights.push({
      id: 'promo-tip',
      type: 'promo',
      severity: 'info',
      title: 'Реклама и акции',
      message: 'Запустите акцию −10% на расходники — клиники чаще докупают по напоминанию со склада CRM.',
    });
  }

  // Stable ordering: warnings first
  const rank = { warning: 0, info: 1, success: 2 };
  return insights.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export async function buildSupplierDashboard(supplierId: string) {
  const wallet = await getOrCreateWallet('SUPPLIER', supplierId);
  const [products, creditAgg, insights, orders, availableBalance, payouts] = await Promise.all([
    prisma.product.findMany({ where: { supplierId }, orderBy: { updatedAt: 'desc' } }),
    prisma.ledgerEntry.aggregate({
      where: { walletId: wallet.id, direction: 'credit' },
      _sum: { amount: true },
      _count: true,
    }),
    buildSupplierInsights(supplierId),
    getSupplierOrders(supplierId),
    availableBalanceMinor(wallet.id),
    prisma.payout.findMany({
      where: { walletId: wallet.id },
      select: { id: true, amount: true, status: true, createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
  ]);
  const returns = await prisma.dispute.findMany({
    where: {
      returnItems: {
        some: {
          OR: [
            { supplierId },
            { supplierId: null, order: { is: { supplierId } } },
          ],
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      supplierResponses: {
        where: { supplierId },
        select: { id: true, responseType: true, note: true, actorUserId: true, createdAt: true },
        take: 1,
      },
      returnItems: {
        where: {
          OR: [
            { supplierId },
            { supplierId: null, order: { is: { supplierId } } },
          ],
        },
        select: { id: true, lineIndex: true, productId: true, productName: true, quantity: true, unitPrice: true, reasonCode: true, note: true },
        orderBy: { lineIndex: 'asc' },
      },
    },
  });

  const rated = products.filter((p) => p.rating != null);
  const avgRating = rated.length
    ? rated.reduce((s, p) => s + (p.rating || 0), 0) / rated.length
    : null;

  const lowStock = products.filter((p) => p.stock <= 5);
  const outOfStock = products.filter((p) => p.stock <= 0);

  const sales30 = (orders as any[]).filter((o) => {
    const t = new Date(o.createdAt).getTime();
    return t >= Date.now() - 30 * 24 * 60 * 60 * 1000;
  });
  const revenue30 = sales30.reduce((s, o) => s + Number(o.subtotal || 0), 0);

  const demandTop = insights
    .filter((i) => i.type === 'demand')
    .slice(0, 5);

  // Lightweight promotions derived from catalog (no schema migration)
  const promotions = products
    .filter((p) => (p.description || '').toLowerCase().includes('акци') || (p.category || '').toLowerCase().includes('акци'))
    .map((p) => ({
      id: `promo-${p.id}`,
      title: `Акция: ${p.name}`,
      productId: p.id,
      productName: p.name,
      discountLabel: 'Спецпредложение',
      active: p.stock > 0,
    }));

  return {
    kpis: {
      // `balanceMinor` is the genuinely withdrawable amount consumed by the UI.
      // Preserve the full accounting balance under an explicit separate name.
      balanceMinor: availableBalance.toString(),
      accountingBalanceMinor: wallet.balance.toString(),
      earnedMinor: (creditAgg._sum.amount ?? 0n).toString(),
      salesCount: creditAgg._count,
      orders30: sales30.length,
      revenue30,
      productCount: products.length,
      lowStockCount: lowStock.length,
      outOfStockCount: outOfStock.length,
      openReturns: returns.filter((r) => ['open', 'OPEN', 'pending', 'review', 'REVIEW'].includes(r.status)).length,
      avgRating: avgRating != null ? Number(avgRating.toFixed(2)) : null,
      currency: wallet.currency,
    },
    insights,
    demandTop,
    payouts: payouts.map((payout) => ({
      id: payout.id,
      amount: payout.amount.toString(),
      status: payout.status,
      createdAt: payout.createdAt,
      updatedAt: payout.updatedAt,
    })),
    orders: (orders as any[]).slice(0, 40),
    returns: returns.map((r) => ({
      id: r.id,
      reason: r.reason,
      status: r.status,
      refType: r.refType,
      refId: r.refId,
      createdAt: r.createdAt,
      supplierResponse: r.supplierResponses?.[0] || null,
      returnItems: r.returnItems || [],
      canRespond: ['order', 'shop_order'].includes(String(r.refType).toLowerCase())
        && ['open', 'review', 'pending'].includes(String(r.status).toLowerCase())
        && Boolean(r.returnItems?.length)
        && !(r.supplierResponses?.length),
    })),
    stock: {
      low: lowStock.map((p) => ({ id: p.id, name: p.name, stock: p.stock, price: p.price, category: p.category })),
      out: outOfStock.map((p) => ({ id: p.id, name: p.name, stock: p.stock, price: p.price, category: p.category })),
    },
    promotions,
    ads: [
      {
        id: 'ad-home',
        title: 'Витрина маркетплейса',
        status: products.length >= 3 ? 'recommended' : 'locked',
        description: products.length >= 3
          ? 'Рекомендуем промо-слот на главной — у вас достаточно SKU для витрины.'
          : 'Добавьте минимум 3 товара, чтобы открыть рекламный слот.',
      },
      {
        id: 'ad-crm',
        title: 'Реклама в CRM-закупках',
        status: 'available',
        description: 'Показ оффера клиникам, у которых заканчивается аналог на складе.',
      },
    ],
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      price: p.price,
      stock: p.stock,
      rating: p.rating,
      brand: p.brand,
      description: p.description,
      imageUrl: p.imageUrl || null,
      ownBrand: Boolean((p as { ownBrand?: boolean }).ownBrand),
    })),
  };
}
