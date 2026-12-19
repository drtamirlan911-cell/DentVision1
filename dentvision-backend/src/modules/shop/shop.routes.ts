import { Router } from 'express';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { authenticate, optionalAuth } from '../../middleware/auth.js';
import { requireSuperadmin } from '../../middleware/rbac.js';
import { AuthRequest } from '../../types/index.js';
import { uid, paginate, paginatedResponse } from '../../lib/helpers.js';
import { resolveSupplierCity } from '../../lib/kzCities.js';
import { SUPPLIER_SHOP_SELECT } from '../suppliers/supplierPublicProjection.js';
import { assertOrgAccess, resolveAnyClinicMembership } from '../../lib/orgContext.js';
import { productCreateSchema, productUpdateSchema, productDataFromBody } from './shop.schemas.js';
import { reserveIdempotencyKey, completeIdempotencyKey, deleteIdempotencyKey } from '../../lib/idempotency.js';
import { normalizeCheckoutItems } from './checkout.validation.js';
import { compensateDeterministicCheckoutFailure } from './checkout.compensation.js';
import { cancelBuyerShopOrder } from './buyerOrderCancellation.js';
import { canRequestMarketplaceReturn, normalizeMarketplaceReturnItems } from './marketplaceReturnRequest.js';
import { assertCheckoutSupplierEligibility, isMarketplaceProductVisible, marketplaceSupplierVisibilityWhere, marketplacePromotionVisibilityWhere, verifiedSupplierRelationWhere, resolveAdminProductOwnership } from './supplierIntegrity.js';
import { requireSupplierWorkspacePermission } from '../supplier-workspace/supplierPermission.middleware.js';
import { parseCheckoutDeliveryZoneSelection, resolveCheckoutDeliveryQuote } from './checkoutDelivery.js';
import { publicDeliveryFields, publicRatingFields } from './shopPublicFacts.js';
import { resolveShopPromotionPrice } from './shopPromotionPricing.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { audiencesFromProductTags, canExposeCatalogItem, resolveActiveContentContext } from '../../iam/contentCatalogAccess.js';

const shopRouter = Router();

const PUBLIC_PRODUCT_AUDIENCES = new Set(['PATIENT', 'PUBLIC', 'ALL', 'GENERAL', 'CONSUMER']);
const PROFESSIONAL_PRODUCT_AUDIENCES = new Set([
  'PROFESSIONAL', 'DOCTOR', 'DENTAL_STUDENT', 'ASSISTANT', 'LAB', 'DIAGNOSTIC', 'SELLER',
]);

function productAudienceTags(product: { tags?: unknown }): string[] {
  if (!Array.isArray(product.tags)) return [];
  return product.tags
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim().toUpperCase())
    .filter((tag) => tag.startsWith('AUDIENCE:'))
    .map((tag) => tag.slice('AUDIENCE:'.length));
}

function isPatientContext(req: { get(name: string): string | undefined; user?: { role?: string } }): boolean {
  return String(req.get('X-DentVision-Context') || '').toUpperCase() === 'PATIENT'
    || String(req.user?.role || '').toUpperCase() === 'PATIENT';
}

function visibleToPatient(product: { tags?: unknown }): boolean {
  const audiences = productAudienceTags(product);
  // Missing/unknown audience metadata fails closed for patients. A professional
  // marker also wins over a broad marker to prevent accidental catalog leakage.
  return audiences.some((audience) => PUBLIC_PRODUCT_AUDIENCES.has(audience))
    && !audiences.some((audience) => PROFESSIONAL_PRODUCT_AUDIENCES.has(audience));
}

shopRouter.get('/products', optionalAuth, async (req, res) => {
  try {
    const { category, search, sort, city } = req.query;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const { skip, take } = paginate(page, limit);

    const where: Record<string, unknown> = {};
    where.isActive = true;

    if (category && typeof category === 'string') {
      where.category = category;
    }

    if (search && typeof search === 'string') {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { brand: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const cityFilter = typeof city === 'string' ? city.trim() : '';
    if (cityFilter && cityFilter !== 'all') {
      where.supplier = {
        OR: [
          { city: { equals: cityFilter, mode: 'insensitive' } },
          { legalAddress: { contains: cityFilter, mode: 'insensitive' } },
        ],
      };
    }

    // Supplier storefront filtering is additive to the verified-public-catalogue
    // boundary below; a URL parameter must never make pending or suspended
    // supplier products visible.
    const supplierIdFilter = typeof req.query.supplierId === 'string'
      ? req.query.supplierId.trim()
      : '';
    if (supplierIdFilter.length > 128) {
      return res.status(400).json({ ok: false, error: 'Некорректный идентификатор поставщика' });
    }
    if (supplierIdFilter) where.supplierId = supplierIdFilter;

    // Public, patient and professional catalogues share the same supplier
    // verification boundary; own platform catalogue rows have no supplierId.
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : []),
      marketplaceSupplierVisibilityWhere(),
    ];

    if (isPatientContext(req)) {
      // Patient browsing is allow-listed: products must explicitly declare a
      // patient/public audience. Untagged legacy products remain professional.
      const searchOr = where.OR;
      delete where.OR;
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        ...(Array.isArray(searchOr) ? [{ OR: searchOr }] : []),
        {
          OR: [
            { tags: { array_contains: ['AUDIENCE:PATIENT'] } },
            { tags: { array_contains: ['audience:PATIENT'] } },
            { tags: { array_contains: ['AUDIENCE:PUBLIC'] } },
            { tags: { array_contains: ['audience:PUBLIC'] } },
            { tags: { array_contains: ['AUDIENCE:ALL'] } },
            { tags: { array_contains: ['audience:ALL'] } },
            { tags: { array_contains: ['AUDIENCE:GENERAL'] } },
            { tags: { array_contains: ['audience:GENERAL'] } },
            { tags: { array_contains: ['AUDIENCE:CONSUMER'] } },
            { tags: { array_contains: ['audience:CONSUMER'] } },
          ],
          NOT: [
            { tags: { array_contains: ['AUDIENCE:PROFESSIONAL'] } },
            { tags: { array_contains: ['audience:PROFESSIONAL'] } },
            { tags: { array_contains: ['AUDIENCE:DOCTOR'] } },
            { tags: { array_contains: ['audience:DOCTOR'] } },
            { tags: { array_contains: ['AUDIENCE:DENTAL_STUDENT'] } },
            { tags: { array_contains: ['audience:DENTAL_STUDENT'] } },
            { tags: { array_contains: ['AUDIENCE:ASSISTANT'] } },
            { tags: { array_contains: ['audience:ASSISTANT'] } },
            { tags: { array_contains: ['AUDIENCE:LAB'] } },
            { tags: { array_contains: ['audience:LAB'] } },
            { tags: { array_contains: ['AUDIENCE:DIAGNOSTIC'] } },
            { tags: { array_contains: ['audience:DIAGNOSTIC'] } },
            { tags: { array_contains: ['AUDIENCE:SELLER'] } },
            { tags: { array_contains: ['audience:SELLER'] } },
          ],
        },
      ];
    }

    let orderBy: Record<string, string>;
    switch (sort) {
      case 'price_asc':
        orderBy = { price: 'asc' };
        break;
      case 'price_desc':
        orderBy = { price: 'desc' };
        break;
      case 'rating':
        orderBy = { rating: 'desc' };
        break;
      case 'newest':
      default:
        orderBy = { createdAt: 'desc' };
        break;
    }

    const catalogContext = resolveActiveContentContext(req);
    const catalogIds = (catalogContext === 'PUBLIC' || catalogContext === 'PATIENT')
      ? (await prisma.$queryRaw<Array<{ id: string }>>`
          SELECT p."id"
          FROM "products" p
          WHERE p."isActive" = true
            AND jsonb_typeof(p."tags") = 'array'
            AND EXISTS (
              SELECT 1 FROM jsonb_array_elements_text(p."tags") AS tag(value)
              WHERE upper(trim(tag.value)) IN ('AUDIENCE:GENERAL', 'AUDIENCE:PATIENT')
            )
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements_text(p."tags") AS tag(value)
              WHERE upper(trim(tag.value)) IN ('AUDIENCE:PROFESSIONAL', 'AUDIENCE:DOCTOR', 'AUDIENCE:DENTAL_STUDENT', 'AUDIENCE:ASSISTANT', 'AUDIENCE:LAB', 'AUDIENCE:DIAGNOSTIC', 'AUDIENCE:SELLER')
            )
        `).map((row) => row.id)
      : null;
    if (catalogIds) where.id = { in: catalogIds };

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy,
        skip,
        take,
        include: {
          supplier: { select: { id: true, name: true, status: true, city: true, legalAddress: true } },
        },
      }),
      prisma.product.count({ where }),
    ]);

    const promotionNow = new Date();
    const activePromotions = await prisma.shopPromotion.findMany({
      where: { isActive: true, AND: [marketplacePromotionVisibilityWhere()] },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const mapped = products.map((p) => {
      const supplierCity = p.supplier ? resolveSupplierCity(p.supplier) : null;
      const promotion = resolveShopPromotionPrice(p, activePromotions, Number(p.price), promotionNow);
      return {
        ...p,
        price: promotion?.price ?? p.price,
        oldPrice: promotion?.originalPrice ?? null,
        promotionId: promotion?.promotionId ?? null,
        promotionTitle: promotion?.title ?? null,
        supplier_id: p.supplierId || p.supplier?.id || null,
        supplier_name: p.supplier?.name || null,
        supplier_status: p.supplier?.status || null,
        supplier_city: supplierCity,
        city: supplierCity,
        own_brand: !!(p as any).ownBrand,
        category_name: p.category || 'Прочее',
        category_id: p.category || 'other',
        brand: p.brand || '',
        ...publicRatingFields(p),
        supplier_count: 1, // will be enriched below
        min_stock: 5,
        old_price: promotion?.originalPrice ?? null,
        image_url: p.imageUrl || null,
        imageUrl: p.imageUrl || null,
      };
    });

    // Enrich with supplier count (how many suppliers sell this product)
    try {
      const sharedIds = [...new Set(mapped.map((p: any) => (p as any).sharedProductId || p.id).filter(Boolean))] as string[];
      if (sharedIds.length > 0) {
        const counts = await prisma.$queryRawUnsafe<Array<{ spid: string; cnt: number }>>(
          `SELECT COALESCE(shared_product_id, id::text) as spid, COUNT(*)::int as cnt FROM products WHERE shared_product_id IN (${sharedIds.map((_, i) => `$${i + 1}`).join(',')}) OR (shared_product_id IS NULL AND id::text IN (${sharedIds.map((_, i) => `$${i + 1}`).join(',')})) GROUP BY 1`,
          ...sharedIds, ...sharedIds
        );
        const countMap: Record<string, number> = {};
        for (const c of counts) countMap[c.spid] = c.cnt;
        for (const m of mapped as any[]) {
          const sid = (m as any).sharedProductId || m.id;
          if (countMap[sid]) (m as any).supplier_count = countMap[sid];
        }
      }
    } catch { /* non-fatal */ }

    // Always return plain array for frontend compatibility
    res.json({ ok: true, data: mapped });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch products' });
  }
});

shopRouter.get('/products/:id', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        supplier: { select: { id: true, name: true, status: true, isActive: true } },
      },
    });

    if (!product || !product.isActive || !isMarketplaceProductVisible(product) || !canExposeCatalogItem('MARKETPLACE', resolveActiveContentContext(req), audiencesFromProductTags(product.tags))) {
      res.status(404).json({ ok: false, error: 'Product not found' });
      return;
    }

    const detailPromotions = await prisma.shopPromotion.findMany({
      where: { isActive: true, AND: [marketplacePromotionVisibilityWhere()] },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const detailPromotion = resolveShopPromotionPrice(product, detailPromotions, Number(product.price));
    res.json({
      ok: true,
      data: {
        ...product,
        price: detailPromotion?.price ?? product.price,
        oldPrice: detailPromotion?.originalPrice ?? null,
        old_price: detailPromotion?.originalPrice ?? null,
        promotionId: detailPromotion?.promotionId ?? null,
        promotionTitle: detailPromotion?.title ?? null,
        supplier_id: product.supplierId || product.supplier?.id || null,
        supplier_name: product.supplier?.name || null,
        supplier_status: product.supplier?.status || null,
        supplier_country: product.country || null,
        own_brand: !!product.ownBrand,
        category_name: product.category || 'Прочее',
        brand: product.brand || '',
        ...publicRatingFields(product),
        image_url: product.imageUrl || null,
        imageUrl: product.imageUrl || null,
      },
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch product' });
  }
});

shopRouter.post('/orders', authenticate, async (req: AuthRequest, res) => {
  let idempotencyKey: string | undefined;
  let idempotencyKeyCompleted = false;
  try {
    if (req.user?.isGuest) {
      res.status(403).json({ ok: false, error: 'Войдите в аккаунт, чтобы оформить заказ' });
      return;
    }

    const { items, total, dentCashMinor, dentCashTenge, delivery_address, delivery_method, delivery_method_id, delivery_city, delivery_zone_ids, payment_method, notes, clinic_id, clinicId: bodyClinicId } = req.body;

    // Resolve clinic: JWT → body (membership-checked) → first membership
    let clinicId = req.user?.clinicId || null;
    const requestedClinic = clinic_id || bodyClinicId || null;
    if (!clinicId && requestedClinic) {
      if (await assertOrgAccess(req.user!, String(requestedClinic))) clinicId = String(requestedClinic);
    }
    if (!clinicId) {
      const first = await resolveAnyClinicMembership(req.user!.id);
      clinicId = first?.clinicId || null;
    }
    if (!clinicId) {
      res.status(400).json({
        ok: false,
        error: 'Нужна клиника: вступите в клинику или выберите её в профиле, затем оформите заказ',
      });
      return;
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ ok: false, error: 'items array is required' });
      return;
    }

    // Normalize and validate every cart line before idempotency, stock, DentCash,
    // or payment side effects. Malformed quantities are never coerced to 1.
    const normalizedItems = normalizeCheckoutItems(items);
    if (!normalizedItems) {
      res.status(400).json({ ok: false, error: 'Некорректные товары или количество: требуется положительное целое число' });
      return;
    }

    // Idempotency guard, same pattern as `patients.routes.ts`'s POST / (itself
    // mirroring `payments.routes.ts`): nothing here stops a double-click or a
    // retried "Купить" request from creating two separate orders — decrementing
    // stock twice and, once online payment is wired per order, charging twice.
    // A client-supplied `Idempotency-Key`, or a deterministic hash of the
    // request when none is sent, is reserved via the unique index on
    // `IdempotencyRecord.key` before any order row is written.
    idempotencyKey = req.headers['idempotency-key'] as string | undefined;
    if (!idempotencyKey) {
      const hash = createHash('sha256')
        .update(`${req.user!.id}:${clinicId}:${JSON.stringify(req.body)}`)
        .digest('hex');
      idempotencyKey = `server-${hash.slice(0, 32)}`;
    }
    {
      // A much shorter TTL than payments/patients' default hour: reordering
      // the exact same single item minutes later is completely ordinary for
      // a shop, unlike a duplicate payment or patient record. This window
      // only needs to outlast a double-click or a client's retry-with-backoff,
      // not stand in for "this exact cart is now permanently unbuyable again".
      const reserved = await reserveIdempotencyKey(idempotencyKey, 30_000);
      if (reserved.status === 'in_flight') {
        res.status(409).json({ ok: false, error: 'Заказ уже оформляется, повторите позже' });
        return;
      }
      if (reserved.status === 'exists') {
        const priorOrder = await prisma.order.findUnique({ where: { id: reserved.resultId } });
        if (priorOrder) {
          res.status(200).json({ ok: true, data: priorOrder });
          return;
        }
        // Stale record pointing at a deleted order — free the key and continue.
        await deleteIdempotencyKey(idempotencyKey);
      }
    }

    const productIds = normalizedItems.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { supplier: { select: { id: true, status: true, isActive: true } } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    const lines: Array<{
      productId: string;
      name: string;
      category: string | null;
      priceTenge: number;
      originalPriceTenge: number;
      qty: number;
      supplierId: string | null;
      ownBrand: boolean;
      promo: boolean;
      promotionId: string | null;
      promotionTitle: string | null;
      discountPerUnit: number;
    }> = [];

    const listPriceSubtotal = normalizedItems.reduce((sum, line) => {
      const product = byId.get(line.productId);
      return sum + (product ? Number(product.price) * line.quantity : 0);
    }, 0);
    const checkoutPromotions = await prisma.shopPromotion.findMany({
      where: { isActive: true, AND: [marketplacePromotionVisibilityWhere()] },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const promotionNow = new Date();
    let goodsTotal = 0;
    for (const line of normalizedItems) {
      const pid = line.productId;
      const qty = line.quantity;
      const p = byId.get(pid);
      if (!p) {
        res.status(400).json({ ok: false, error: `Товар не найден: ${pid}` });
        return;
      }
      try {
        // Curated platform catalog rows are intentionally supplier-less and
        // marked ownBrand. They are valid platform-owned goods; third-party
        // supplier rows still require verified/official_partner status.
        if (!p.isActive) {
          return res.status(409).json({ ok: false, error: 'CHECKOUT_PRODUCT_NOT_ACTIVE' });
        }
        assertCheckoutSupplierEligibility(p.supplier?.status, p.supplierId, !!p.ownBrand, p.supplier?.isActive);
      } catch (supplierError) {
        const code = String((supplierError as Error).message || 'CHECKOUT_SUPPLIER_NOT_ELIGIBLE');
        res.status(409).json({ ok: false, error: code });
        return;
      }
      const originalPriceTenge = Number(p.price);
      const appliedPromotion = resolveShopPromotionPrice(p, checkoutPromotions, listPriceSubtotal, promotionNow);
      const priceTenge = appliedPromotion?.price ?? originalPriceTenge;
      goodsTotal += priceTenge * qty;
      lines.push({
        productId: p.id,
        name: p.name,
        category: p.category,
        priceTenge,
        originalPriceTenge,
        qty,
        supplierId: p.supplierId,
        ownBrand: !!(p as any).ownBrand,
        promo: Boolean(appliedPromotion),
        promotionId: appliedPromotion?.promotionId ?? null,
        promotionTitle: appliedPromotion?.title ?? null,
        discountPerUnit: appliedPromotion?.discountPerUnit ?? 0,
      });
    }

    const supplierIds = [...new Set(lines.map((line) => line.supplierId).filter((id): id is string => Boolean(id)))].sort();
    const zoneSelection = parseCheckoutDeliveryZoneSelection(delivery_zone_ids);
    if (!zoneSelection) {
      if (idempotencyKey) await deleteIdempotencyKey(idempotencyKey).catch(() => {});
      return res.status(400).json({ ok: false, code: 'INVALID_DELIVERY_ZONE_SELECTION', error: 'Некорректный выбор зон доставки' });
    }
    // Backward compatibility for an older single-supplier checkout client.
    if (delivery_method_id && supplierIds.length === 1 && !zoneSelection[supplierIds[0]]) {
      zoneSelection[supplierIds[0]] = String(delivery_method_id).trim();
    }
    const selectedZoneIds = [...new Set(Object.values(zoneSelection))];
    const selectedZones = selectedZoneIds.length > 0
      ? await prisma.deliveryZone.findMany({
          where: {
            id: { in: selectedZoneIds },
            supplierId: { in: supplierIds },
            isActive: true,
          },
          select: { id: true, supplierId: true, name: true, cities: true, cost: true, freeFrom: true, estimatedDays: true, isActive: true },
        })
      : [];
    const deliveryQuote = resolveCheckoutDeliveryQuote({
      lines: lines.map((line) => ({
        productId: line.productId,
        supplierId: line.supplierId,
        priceTenge: line.priceTenge,
        quantity: line.qty,
      })),
      method: delivery_method,
      city: delivery_city,
      address: delivery_address,
      zoneIdsBySupplier: zoneSelection,
      zones: selectedZones,
    });
    if (deliveryQuote.ok === false) {
      if (idempotencyKey) await deleteIdempotencyKey(idempotencyKey).catch(() => {});
      return res.status(deliveryQuote.httpStatus).json({
        ok: false,
        code: deliveryQuote.code,
        error: deliveryQuote.error,
      });
    }
    const deliveryPricingSnapshot = JSON.parse(JSON.stringify(deliveryQuote.snapshot)) as Prisma.InputJsonObject;
    const deliveryQuotedCost = deliveryQuote.quotedDeliveryCostKzt;
    const deliveryMethod = deliveryQuote.snapshot.method;
    const deliveryAddress = deliveryMethod === 'self' ? null : String(delivery_address || '').trim();
    const deliveryCity = deliveryQuote.snapshot.city;
    const orderBaseMeta = {
      delivery_address: deliveryAddress,
      delivery_method: deliveryMethod,
      delivery_city: deliveryCity,
      delivery_zone_ids: zoneSelection,
      payment_method,
      notes,
      goodsTotal,
      goodsListTotal: listPriceSubtotal,
      promotionDiscountTotal: listPriceSubtotal - goodsTotal,
      appliedPromotionIds: [...new Set(lines.map((line) => line.promotionId).filter((id): id is string => Boolean(id)))],
      deliveryCost: 0,
      deliveryQuotedCost,
      deliveryChargeStatus: 'PREVIEW_ONLY',
      deliveryPricingSnapshot,
      dentCashMinor: '0',
      dentCashTenge: 0,
    };
    // Delivery is a non-binding estimate at this stage. Do not collect it
    // until supplier/platform funding, payout and refund reconciliation are closed.
    const payableBeforeCash = goodsTotal;
    const { spendDentCash } = await import('../dentcash/spend.service.js');
    const { accrueShopOrderCashback } = await import('../dentcash/cashback.engine.js');
    const { tengeToMinor } = await import('../../lib/money.js');

    const orderId = uid();
    let spendWanted = 0n;
    if (dentCashMinor != null) spendWanted = BigInt(dentCashMinor);
    else if (dentCashTenge != null) spendWanted = tengeToMinor(Number(dentCashTenge));
    if (spendWanted > 0n) {
      if (idempotencyKey) await deleteIdempotencyKey(idempotencyKey).catch(() => {});
      return res.status(409).json({
        ok: false,
        code: 'DENTCASH_MARKETPLACE_REDEMPTION_PAUSED',
        error: 'Списание DentCash в магазине временно отключено до завершения расчётов выплат и возвратов поставщикам',
      });
    }

    // C7: Atomic checkout — order + payment writes in $transaction
    let spent = 0n;
    let cashbackResult: any = null;
    let payment: Record<string, unknown> | null = null;
    let order: any;
    let finalTotal = payableBeforeCash;

    // Stock check: ensure all products have sufficient stock
    for (const line of normalizedItems) {
      const pid = line.productId;
      const qty = line.quantity;
      const p = byId.get(pid);
      if (p && (p.stock ?? 0) < qty) {
        res.status(409).json({ ok: false, error: `Недостаточно товара «${p.name}» на складе (осталось ${p.stock ?? 0}, запрошено ${qty})` });
        return;
      }
    }

    // Phase 1: Create order + decrement stock inside transaction
    order = await prisma.$transaction(async (tx) => {
      void total;
      // Decrement stock atomically with guard to prevent oversell
      for (const line of normalizedItems) {
        const pid = line.productId;
        const qty = line.quantity;
        const result = await tx.product.updateMany({
          where: { id: pid, stock: { gte: qty } },
          data: { stock: { decrement: qty } },
        });
        if (result.count === 0) {
          throw new Error(`STOCK_UNAVAILABLE:${pid}`);
        }
      }
      const o = await tx.order.create({
        data: {
          id: orderId,
          clinicId,
          userId: req.user!.id,
          items: lines.map((l) => ({
            product_id: l.productId,
            name: l.name,
            quantity: l.qty,
            price: l.priceTenge,
            list_price: l.originalPriceTenge,
            discount_per_unit: l.discountPerUnit,
            promotion_id: l.promotionId,
            promotion_title: l.promotionTitle,
            supplier_id: l.supplierId,
          })),
          total: payableBeforeCash,
          status: 'pending',
          meta: orderBaseMeta,
        },
      });
      return o;
    });

    // Phase 2: DentCash spend (external service)
    try {
      spent = await spendDentCash({
        userId: req.user!.id,
        amountMinor: spendWanted,
        payableMinor: tengeToMinor(payableBeforeCash),
        refType: 'order',
        refId: orderId,
      });
    } catch (err) {
      console.error('[dentcash spend order]', err);
      await compensateDeterministicCheckoutFailure(orderId, 'dentcash_spend_failed').catch((compensationError) => {
        console.error('[checkout compensation]', compensationError);
      });
      if (idempotencyKey) await deleteIdempotencyKey(idempotencyKey).catch(() => {});
      res.status(502).json({ ok: false, error: 'Не удалось списать DentCash; заказ отменён и склад восстановлен' });
      return;
    }

    finalTotal = Math.max(0, payableBeforeCash - Number(spent) / 100);

    // Phase 3: persist payment intent, then call the external provider OUTSIDE
    // the database transaction. Provider/network failures are treated as unknown
    // until reconciled; only an explicit deterministic provider rejection is
    // eligible for stock + DentCash compensation.
    const method = String(payment_method || 'kaspi').toLowerCase();
    const needsOnlinePay = finalTotal > 0 && method !== 'cash';
    let paymentUnknown = false;

    if (finalTotal <= 0) {
      await prisma.$transaction(async (tx) => {
        order = await tx.order.update({
          where: { id: orderId },
          data: {
            total: finalTotal,
            status: 'pending',
            meta: { ...orderBaseMeta, dentCashMinor: spent.toString(), dentCashTenge: Number(spent) / 100 },
          },
        });
      });
      const { settlePaidPayment } = await import('../payments/payments.routes.js');
      await settlePaidPayment({
        id: `dentcash-${order.id}`, refType: 'order', refId: order.id, domain: 'shop',
        sellerType: null, sellerId: null, amount: 0n,
        meta: { userId: req.user!.id, coveredByDentCash: true },
      });
    } else if (needsOnlinePay) {
      const { tengeToMinor: toMinor } = await import('../../lib/money.js');
      const amountMinor = toMinor(finalTotal);
      const primarySupplier = lines.find((l) => l.supplierId)?.supplierId || null;

      // Durable intent exists before the provider call. If the provider call
      // times out, reconciliation still has the order/payment intent to inspect.
      const intent = await prisma.$transaction(async (tx) => {
        const pay = await tx.payment.create({
          data: {
            provider: 'kaspi_qr', externalId: null, amount: amountMinor, status: 'pending',
            refType: 'order', refId: orderId, domain: 'shop',
            sellerType: primarySupplier ? 'SUPPLIER' : null, sellerId: primarySupplier,
            meta: { userId: req.user!.id, payment_method: method, state: 'provider_pending' },
          },
        });
        const claimed = await tx.order.updateMany({
          where: { id: orderId, status: 'pending', paymentStatus: 'pending' },
          data: {
            total: finalTotal, status: 'payment_processing',
            meta: { ...orderBaseMeta, dentCashMinor: spent.toString(), dentCashTenge: Number(spent) / 100, paymentId: pay.id },
          },
        });
        if (claimed.count === 0) throw new Error('SHOP_ORDER_STATE_CONFLICT');
        const updated = await tx.order.findUnique({ where: { id: orderId } });
        if (!updated) throw new Error('SHOP_ORDER_STATE_CONFLICT');
        return { pay, order: updated };
      });
      order = intent.order;

      try {
        const { providers } = await import('../payments/kaspi.provider.js');
        const created = await providers.kaspi_qr.createPayment({ amountMinor, refId: order.id });
        const updated = await prisma.$transaction(async (tx) => {
          const pay = await tx.payment.update({
            where: { id: intent.pay.id },
            data: { externalId: created.externalId, meta: { ...(intent.pay.meta as object || {}), qr: created.qr, state: 'provider_created' } },
          });
          const nextOrder = await tx.order.update({
            where: { id: order.id },
            data: { status: 'awaiting_payment', meta: { ...(order.meta as object || {}), paymentExternalId: created.externalId } },
          });
          return { pay, order: nextOrder };
        });
        order = updated.order;
        const { withPaymentQr } = await import('../payments/kaspi.provider.js');
        const { serializeBigInt } = await import('../../lib/money.js');
        payment = withPaymentQr(serializeBigInt(updated.pay) as Record<string, unknown>, created.qr);
      } catch (providerError: any) {
        const message = String(providerError?.message || '');
        const match = message.match(/Kaspi API error:\s*(\d{3})/i);
        const httpStatus = match ? Number(match[1]) : null;
        const deterministicFailure = httpStatus !== null && httpStatus >= 400 && httpStatus < 500;

        if (deterministicFailure) {
          await prisma.payment.update({
            where: { id: intent.pay.id },
            data: { status: 'failed', meta: { ...(intent.pay.meta as object || {}), state: 'confirmed_failure', error: message.slice(0, 500) } },
          }).catch(() => null);
          await auditFromReq(req, { action: 'shop.checkout.payment_failed', entity: 'order', entityId: order.id, details: { workflow: 'procurement', queueKey: 'checkout', status: 'payment_failed', reason: 'payment_provider_rejected' } }).catch(() => {});
          await compensateDeterministicCheckoutFailure(order.id, 'payment_provider_rejected').catch((e) => {
            console.error('[checkout compensation]', e);
          });
          if (idempotencyKey) await deleteIdempotencyKey(idempotencyKey).catch(() => {});
          res.status(502).json({ ok: false, error: 'Платёж отклонён провайдером; заказ отменён' });
          return;
        }

        paymentUnknown = true;
        order = await prisma.order.update({
          where: { id: order.id },
          data: { status: 'payment_unknown', meta: { ...(order.meta as object || {}), paymentOutcome: 'unknown' } },
        });
        await prisma.payment.update({
          where: { id: intent.pay.id },
          data: { meta: { ...(intent.pay.meta as object || {}), state: 'unknown', providerError: message.slice(0, 500) } },
        }).catch(() => null);
        await auditFromReq(req, { action: 'shop.checkout.payment_unknown', entity: 'order', entityId: order.id, details: { workflow: 'procurement', queueKey: 'checkout', status: 'payment_unknown' } }).catch(() => {});
        console.error('[kaspi provider outcome unknown]', providerError);
      }
    } else {
      order = await prisma.order.update({
        where: { id: orderId },
        data: {
          total: finalTotal, status: 'pending',
          meta: { ...orderBaseMeta, dentCashMinor: spent.toString(), dentCashTenge: Number(spent) / 100 },
        },
      });
    }

    await auditFromReq(req, {
      action: 'shop.checkout.workflow',
      entity: 'order',
      entityId: order.id,
      details: {
        workflow: 'procurement',
        queueKey: 'checkout',
        status: order.status,
        paymentMethod: method,
        paymentUnknown,
        total: finalTotal,
        dentCashSpentMinor: spent.toString(),
        requiresPayment: !!payment,
      },
    });

    // Phase 4: Cashback (external, non-critical)
    cashbackResult = await accrueShopOrderCashback({
      orderId: order.id,
      userId: req.user!.id,
      lines,
      immediate: false,
      spendMinor: spent,
    }).catch(async (err) => {
      console.error('[dentcash accrue order]', err);
      return null;
    });

    const earnTenge = cashbackResult && !cashbackResult.skipped
      ? Number(cashbackResult.totalMinor) / 100
      : cashbackResult?.skipped && cashbackResult.reason === 'already_accrued'
        ? Number(cashbackResult.totalMinor) / 100
        : 0;

    if (idempotencyKey) {
      await completeIdempotencyKey(idempotencyKey, order.id, 30_000);
      idempotencyKeyCompleted = true;
    }

    res.status(paymentUnknown ? 202 : 201).json({
      ok: true,
      data: {
        ...order,
        dentCashSpentTenge: Number(spent) / 100,
        dentCashEarnPendingTenge: earnTenge,
        dentCashEarnSkipped: cashbackResult?.skipped ? cashbackResult.reason : null,
        payment,
        requiresPayment: !!payment,
        paymentUnknown,
      },
    });
  } catch (error: any) {
    console.error('Create shop order error:', error);
    // A reserved-but-never-completed key must not outlive the failed request —
    // otherwise a genuine retry after a transient error would be told
    // "already ordering" for up to an hour.
    if (idempotencyKey && !idempotencyKeyCompleted) {
      await deleteIdempotencyKey(idempotencyKey).catch(() => {});
    }
    const msg = String(error?.message || '');
    if (msg.startsWith('STOCK_UNAVAILABLE:')) {
      return res.status(409).json({ ok: false, error: 'Недостаточно товара на складе' });
    }
    if (msg === 'SHOP_ORDER_STATE_CONFLICT') {
      return res.status(409).json({ ok: false, error: 'Заказ уже изменил статус. Обновите список заказов.' });
    }
    res.status(500).json({ ok: false, error: 'Failed to create order' });
  }
});

shopRouter.get('/orders', authenticate, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const { skip, take } = paginate(page, limit);

    const where = { userId };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          marketplaceReturnItems: {
            orderBy: { createdAt: 'asc' },
            include: { dispute: { select: { id: true, status: true, reason: true, createdAt: true } } },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    const data = orders.map((o) => {
      const meta = (o.meta && typeof o.meta === 'object' ? o.meta : {}) as Record<string, unknown>;
      const rawItems = Array.isArray(o.items) ? o.items : [];
      return {
        ...o,
        paymentMethod: meta.payment_method || null,
        deliveryMethod: meta.delivery_method || null,
        items: rawItems.map((it: any, idx: number) => ({
          id: it.id || `${o.id}-${idx}`,
          lineIndex: idx,
          productId: String(it.product_id || it.productId || ''),
          supplierId: it.supplier_id || it.supplierId || null,
          productName: it.productName || it.name || 'Товар',
          quantity: Number(it.quantity || it.qty || 1),
          price: Number(it.price || 0),
        })),
        returnRequests: (() => {
          const grouped = new Map<string, { id: string; status: string; reason: string; createdAt: Date; items: any[] }>();
          for (const item of (o as any).marketplaceReturnItems || []) {
            const dispute = item.dispute;
            if (!dispute) continue;
            const entry = grouped.get(dispute.id) || {
              id: dispute.id,
              status: dispute.status,
              reason: dispute.reason,
              createdAt: dispute.createdAt,
              items: [],
            };
            entry.items.push({
              lineIndex: item.lineIndex,
              productName: item.productName,
              quantity: item.quantity,
              reasonCode: item.reasonCode,
              note: item.note,
            });
            grouped.set(dispute.id, entry);
          }
          return Array.from(grouped.values());
        })(),
        meta,
      };
    });

    res.json({ ok: true, data: paginatedResponse(data, total, page, limit) });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch orders' });
  }
});


shopRouter.post('/orders/:id/returns', authenticate, async (req: AuthRequest, res) => {
  const orderId = String(req.params.id || '').trim();
  const idempotencyToken = String(req.get('Idempotency-Key') || '').trim();
  if (idempotencyToken.length < 8 || idempotencyToken.length > 128) {
    return res.status(400).json({ ok: false, error: 'Требуется корректный ключ повторной отправки запроса' });
  }
  const rawItems = req.body?.items;
  const requestFingerprint = createHash('sha256').update(JSON.stringify({ orderId, items: rawItems })).digest('hex');
  const clientRequestKey = createHash('sha256').update(`marketplace-return:${req.user!.id}:${orderId}:${idempotencyToken}`).digest('hex');

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "orders" WHERE "id" = ${orderId} FOR UPDATE
      `;
      if (!locked.length) return { kind: 'not_found' as const };

      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || order.userId !== req.user!.id) return { kind: 'not_found' as const };

      const existing = await tx.dispute.findUnique({
        where: { clientRequestKey },
        include: { returnItems: true },
      });
      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint) return { kind: 'idempotency_conflict' as const };
        return { kind: 'existing' as const, dispute: existing };
      }

      const priorDisputes = await tx.dispute.findMany({
        where: {
          refType: 'order',
          refId: orderId,
          status: { in: ['open', 'review', 'resolved'] },
          returnItems: { some: {} },
        },
        select: { returnItems: { select: { lineIndex: true, quantity: true } } },
      });
      const previouslyRequested = new Map<number, number>();
      for (const dispute of priorDisputes) {
        for (const item of dispute.returnItems) {
          previouslyRequested.set(item.lineIndex, (previouslyRequested.get(item.lineIndex) || 0) + item.quantity);
        }
      }

      const orderLines = Array.isArray(order.items) ? order.items : [];
      const legacyProductIds = order.supplierId ? [] : [...new Set(orderLines.flatMap((rawLine) => {
        if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine)) return [];
        const line = rawLine as Record<string, unknown>;
        const lineSupplierId = String(line.supplier_id ?? line.supplierId ?? '').trim();
        const productId = String(line.product_id ?? line.productId ?? '').trim();
        return !lineSupplierId && productId ? [productId] : [];
      }))];
      const legacyProducts = legacyProductIds.length > 0
        ? await tx.product.findMany({
            where: { id: { in: legacyProductIds } },
            select: { id: true, supplierId: true },
          })
        : [];
      const legacyProductOwners = new Map(legacyProducts.map((product) => [product.id, product.supplierId]));
      const normalizedItems = normalizeMarketplaceReturnItems(
        rawItems,
        order.items,
        previouslyRequested,
        order.supplierId,
        legacyProductOwners,
      );
      if (!normalizedItems) return { kind: 'invalid_items' as const };
      if (!canRequestMarketplaceReturn(order, normalizedItems)) return { kind: 'not_eligible' as const };

      const reason = normalizedItems
        .map((item) => `${item.productName} × ${item.quantity}: ${item.reasonCode}`)
        .join('; ')
        .slice(0, 2000);
      const dispute = await tx.dispute.create({
        data: {
          refType: 'order',
          refId: order.id,
          reason: `Возврат по заказу: ${reason}`,
          requesterUserId: req.user!.id,
          clientRequestKey,
          requestFingerprint,
          returnItems: {
            create: normalizedItems.map((item) => ({
              id: uid(),
              orderId: order.id,
              lineIndex: item.lineIndex,
              productId: item.productId,
              supplierId: item.supplierId,
              productName: item.productName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              reasonCode: item.reasonCode,
              note: item.note,
            })),
          },
        },
        include: { returnItems: true },
      });
      return { kind: 'created' as const, dispute };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Заказ не найден' });
    if (outcome.kind === 'idempotency_conflict') return res.status(409).json({ ok: false, error: 'Ключ повторной отправки уже использован с другими данными' });
    if (outcome.kind === 'invalid_items') return res.status(400).json({ ok: false, error: 'Проверьте выбранные позиции, причины и количество возврата' });
    if (outcome.kind === 'not_eligible') return res.status(409).json({ ok: false, error: 'Для этого статуса или способа оплаты запрос возврата недоступен' });

    if (outcome.kind === 'created') {
      await auditFromReq(req, {
        action: 'marketplace.return.requested',
        entity: 'dispute',
        entityId: outcome.dispute.id,
        details: {
          orderId,
          itemCount: outcome.dispute.returnItems.length,
          supplierIds: [...new Set(outcome.dispute.returnItems.map((item) => item.supplierId).filter(Boolean))],
        },
      }).catch((error) => console.error('[marketplace return audit]', error));
    }
    return res.status(outcome.kind === 'created' ? 201 : 200).json({ ok: true, data: outcome.dispute });
  } catch (error: any) {
    if (String(error?.code || '') === 'P2034') {
      return res.status(409).json({ ok: false, error: 'Заказ одновременно изменился. Обновите его и повторите запрос.' });
    }
    console.error('[marketplace return request]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось зарегистрировать запрос возврата' });
  }
});

shopRouter.patch('/orders/:id/cancel', authenticate, async (req: AuthRequest, res) => {
  try {
    const result = await cancelBuyerShopOrder(String(req.params.id), req.user!.id);
    if (result.kind === 'not_found') return res.status(404).json({ ok: false, error: 'Заказ не найден' });
    if (result.kind === 'not_cancellable') {
      return res.status(409).json({ ok: false, error: 'Покупатель может отменить только неоплаченный заказ с оплатой наличными до начала обработки. Заказы с онлайн-платежом требуют отдельного возврата.' });
    }
    if (result.kind === 'conflict') return res.status(409).json({ ok: false, error: 'Статус заказа уже изменился. Обновите список заказов.' });

    const currentOrder = result.order as any;
    const currentMeta = currentOrder.meta && typeof currentOrder.meta === 'object' && !Array.isArray(currentOrder.meta)
      ? currentOrder.meta as Record<string, unknown> : {};
    const cancellation = currentMeta.cancellation && typeof currentMeta.cancellation === 'object' && !Array.isArray(currentMeta.cancellation)
      ? currentMeta.cancellation as Record<string, unknown> : {};
    const shouldProcessRefund = result.kind === 'cancelled' || cancellation.refundPending === true;
    if (!shouldProcessRefund) return res.json({ ok: true, data: currentOrder, refundPending: false });

    let updatedOrder = currentOrder;
    try {
      const { reverseCashback } = await import('../dentcash/refund.service.js');
      await reverseCashback({ refType: 'order', refId: currentOrder.id, reason: 'buyer_cancelled', callerId: req.user!.id });
      updatedOrder = await prisma.order.update({
        where: { id: currentOrder.id },
        data: { meta: { ...currentMeta, cancellation: { ...cancellation, refundPending: false, refundCompletedAt: new Date().toISOString() } } },
      });
    } catch (refundError) {
      console.error('[shop buyer order cancellation refund]', refundError);
      updatedOrder = await prisma.order.update({
        where: { id: currentOrder.id },
        data: { meta: { ...currentMeta, cancellation: { ...cancellation, refundPending: true } } },
      });
      await auditFromReq(req, {
        action: 'shop.order.cancel_refund_pending', entity: 'order', entityId: currentOrder.id,
        details: { workflow: 'procurement', queueKey: 'orders', status: 'cancelled', refundPending: true },
      }).catch(() => {});
      return res.status(202).json({ ok: true, data: updatedOrder, refundPending: true });
    }
    await auditFromReq(req, {
      action: result.kind === 'already_cancelled' ? 'shop.order.cancel_refund_retried' : 'shop.order.cancelled',
      entity: 'order', entityId: updatedOrder.id,
      details: { workflow: 'procurement', queueKey: 'orders', status: 'cancelled', refundPending: false },
    }).catch(() => {});
    return res.json({ ok: true, data: updatedOrder, refundPending: false });
  } catch (error) {
    if (String((error as Error)?.message || '').startsWith('SHOP_ORDER_')) {
      return res.status(409).json({ ok: false, error: 'Не удалось безопасно восстановить резерв заказа. Обратитесь в поддержку.' });
    }
    console.error('[shop buyer order cancellation]', error);
    return res.status(500).json({ ok: false, error: 'Не удалось отменить заказ' });
  }
});

shopRouter.post('/favorites', authenticate, async (req: AuthRequest, res) => {
  try {
    const { productId } = req.body;
    const userId = req.user!.id;

    if (!productId) {
      res.status(400).json({ ok: false, error: 'productId is required' });
      return;
    }

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) {
      res.status(404).json({ ok: false, error: 'Product not found' });
      return;
    }

    const existing = await prisma.favorite.findUnique({
      where: { userId_productId: { userId, productId } },
    });

    if (existing) {
      await prisma.favorite.delete({ where: { id: existing.id } });
      res.json({ ok: true, data: { favorited: false } });
      return;
    }

    const favorite = await prisma.favorite.create({
      data: {
        id: uid(),
        userId,
        productId,
      },
    });

    res.status(201).json({ ok: true, data: { favorited: true, id: favorite.id } });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to toggle favorite' });
  }
});

shopRouter.get('/favorites', authenticate, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;

    const favorites = await prisma.favorite.findMany({
      where: { userId },
      include: { product: true },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ ok: true, data: favorites });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch favorites' });
  }
});

shopRouter.get('/categories', async (_req, res) => {
  try {
    const [shopCats, productCats] = await Promise.all([
      prisma.shopCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      prisma.product.findMany({ where: { category: { not: null }, isActive: true, AND: [marketplaceSupplierVisibilityWhere()] }, select: { category: true }, distinct: ['category'] }),
    ]);
    const catSet = new Set(shopCats.map(c => c.name));
    const extraCats = productCats
      .map(r => r.category).filter(Boolean)
      .filter(name => !catSet.has(name!))
      .map(name => ({ id: String(name), name: String(name), icon: 'package', slug: String(name).toLowerCase().replace(/\s+/g, '-') }));
    res.json({ ok: true, data: [...shopCats, ...extraCats] });
  } catch { res.status(500).json({ ok: false, error: 'Failed to list categories' }); }
});

shopRouter.get('/suppliers', async (req, res) => {
  try {
    const cityFilter = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const searchFilter = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (searchFilter.length > 100) {
      return res.status(400).json({ ok: false, error: 'Поисковый запрос слишком длинный' });
    }
    const suppliers = await prisma.supplier.findMany({
      where: {
        isActive: true,
        status: { in: ['verified', 'official_partner'] },
        ...(searchFilter ? { name: { contains: searchFilter, mode: 'insensitive' as const } } : {}),
        ...(cityFilter && cityFilter !== 'all'
          ? {
              OR: [
                { city: { equals: cityFilter, mode: 'insensitive' as const } },
                { legalAddress: { contains: cityFilter, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      select: SUPPLIER_SHOP_SELECT,
      orderBy: { name: 'asc' },
      take: 100,
    });
    const data = suppliers.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      ...publicRatingFields(s),
      product_count: s._count.products,
      city: resolveSupplierCity(s),
      phone: s.phone || null,
      email: s.email || null,
      logo: s.logo || null,
      description: s.description || null,
      return_policy: s.returnPolicy || null,
      min_order_price: s.minOrderPrice,
      delivery_zones: s.deliveryZones.map((zone) => ({
        name: zone.name,
        cities: Array.isArray(zone.cities)
          ? zone.cities.filter((city): city is string => typeof city === 'string')
          : [],
        cost: zone.cost,
        free_from: zone.freeFrom,
        estimated_days: zone.estimatedDays,
      })),
    }));
    res.json({ ok: true, data });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch suppliers' });
  }
});

// ─── PRODUCT PRESETS (quick-add templates for suppliers) ───

shopRouter.get('/product-presets', async (req, res) => {
  try {
    const { categoryId, search } = req.query;
    const where: Record<string, unknown> = { isActive: true };

    if (categoryId && typeof categoryId === 'string') {
      where.categoryId = categoryId;
    }

    if (search && typeof search === 'string') {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { brand: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const presets = await prisma.productPreset.findMany({
      where,
      orderBy: { sortOrder: 'asc' },
      include: { category: { select: { id: true, name: true } } },
    });

    res.json({ ok: true, data: presets });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch product presets' });
  }
});

shopRouter.post('/product-presets/quick-add', authenticate, requireSupplierWorkspacePermission('shop.write'), async (req: AuthRequest, res) => {
  try {
    const supplierId = req.user?.supplierId;
    if (!supplierId) {
      res.status(403).json({ ok: false, error: 'Только поставщик может добавить товар' });
      return;
    }

    const { presetId, price, stock } = req.body;
    if (!presetId || price == null) {
      res.status(400).json({ ok: false, error: 'presetId and price are required' });
      return;
    }

    const preset = await prisma.productPreset.findUnique({ where: { id: presetId } });
    if (!preset) {
      res.status(404).json({ ok: false, error: 'Preset not found' });
      return;
    }

    const product = await prisma.product.create({
      data: {
        id: uid(),
        name: preset.name,
        brand: preset.brand || undefined,
        category: preset.categoryId || undefined,
        description: preset.description || undefined,
        imageUrl: preset.imageUrl || undefined,
        price: Number(price),
        supplierId,
        specs: preset.specs || undefined,
        unit: preset.unit || 'шт',
        tags: preset.tags || undefined,
        stock: stock != null ? Number(stock) : 10,
        isActive: true,
        country: preset.country || undefined,
      },
    });

    res.status(201).json({ ok: true, data: product });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to quick-add product' });
  }
});

// ─── SHOP MARKETING ───

shopRouter.get('/banners', async (_req, res) => {
  try {
    const banners = await prisma.shopBanner.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      take: 5,
    });
    res.json({ ok: true, data: banners });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch banners' });
  }
});

shopRouter.get('/promotions', async (_req, res) => {
  try {
    const now = new Date();
    const promotions = await prisma.shopPromotion.findMany({
      where: {
        isActive: true,
        AND: [
          marketplacePromotionVisibilityWhere(),
          { OR: [{ startDate: null }, { startDate: { lte: now } }] },
          { OR: [{ endDate: null }, { endDate: { gte: now } }] },
          { usageLimit: null },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    res.json({ ok: true, data: promotions });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch promotions' });
  }
});

shopRouter.get('/recommendations', optionalAuth, async (req, res) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit as string) || 6));
    const catalogContext = resolveActiveContentContext(req);
    const products = (await prisma.product.findMany({
      where: { isActive: true, rating: { gte: 4 }, AND: [marketplaceSupplierVisibilityWhere()] },
      orderBy: { rating: 'desc' },
      take: Math.min(100, limit * 5),
      include: { supplier: { select: { id: true, name: true, status: true, city: true, isActive: true } } },
    }))
      .filter((product) => canExposeCatalogItem('MARKETPLACE', catalogContext, audiencesFromProductTags(product.tags)))
      .slice(0, limit);
    const promotions = await prisma.shopPromotion.findMany({
      where: { isActive: true, AND: [marketplacePromotionVisibilityWhere()] },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const mapped = products.map((p) => {
      const promotion = resolveShopPromotionPrice(p, promotions, Number(p.price));
      return {
      id: p.id,
      name: p.name,
      price: promotion?.price ?? Number(p.price),
      oldPrice: promotion?.originalPrice ?? null,
      old_price: promotion?.originalPrice ?? null,
      promotionId: promotion?.promotionId ?? null,
      imageUrl: p.imageUrl,
      ...publicRatingFields(p),
      supplierName: p.supplier?.name || null,
      category: p.category || 'Прочее',
    };
    });
    res.json({ ok: true, data: mapped });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to fetch recommendations' });
  }
});

// ─── Missing routes (added for frontend compatibility) ───

shopRouter.get('/categories/:slug', optionalAuth, async (req, res) => {
  try {
    const slug = req.params.slug;
    const catalogContext = resolveActiveContentContext(req);
    const products = (await prisma.product.findMany({
      where: { category: slug, isActive: true, AND: [marketplaceSupplierVisibilityWhere()] },
      take: 100,
      include: { supplier: { select: { id: true, name: true } } },
    }))
      .filter((product) => canExposeCatalogItem('MARKETPLACE', catalogContext, audiencesFromProductTags(product.tags)))
      .slice(0, 50);
    res.json({ ok: true, data: { slug, products: products.map(p => ({ id: p.id, name: p.name, price: Number(p.price), imageUrl: p.imageUrl, supplierName: p.supplier?.name })) } });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to fetch category' }); }
});

shopRouter.get('/spec-templates', async (_req, res) => {
  try {
    const presets = await prisma.productPreset.findMany({ where: { isActive: true }, select: { id: true, name: true, specs: true }, take: 100 });
    res.json({ ok: true, data: presets });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed' }); }
});

shopRouter.get('/delivery-zones', async (req, res) => {
  try {
    const supplierId = req.query.supplierId as string;
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const where: any = { isActive: true, supplier: { is: verifiedSupplierRelationWhere() } };
    if (supplierId) where.supplierId = supplierId;
    const zones = await prisma.deliveryZone.findMany({ where, orderBy: { cost: 'asc' } });
    // An absent city returns active zone configuration; a supplied city is matched exactly after normalization.
    const normalizedCity = city.toLocaleLowerCase('ru-RU');
    const filtered = city
      ? zones.filter((zone) => Array.isArray(zone.cities) && (zone.cities as string[]).some((coveredCity) => (
          coveredCity.trim().toLocaleLowerCase('ru-RU') === normalizedCity
        )))
      : zones;
    res.json({ ok: true, data: filtered });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to load delivery zones' }); }
});

// Delivery calculator: what are the options for this city + cart total?
shopRouter.get('/delivery-calc', async (req, res) => {
  try {
    const { city, cartTotal, supplierId } = req.query;
    if (!city) return res.status(400).json({ ok: false, error: 'city required' });
    const where: any = { isActive: true, supplier: { is: verifiedSupplierRelationWhere() } };
    if (supplierId) where.supplierId = String(supplierId);
    const zones = await prisma.deliveryZone.findMany({ where, orderBy: { cost: 'asc' } });
    // Filter zones that cover this city
    const normalizedCity = String(city).trim().toLocaleLowerCase('ru-RU');
    const matching = zones.filter((zone) => Array.isArray(zone.cities) && (zone.cities as string[]).some((coveredCity) => (
      coveredCity.trim().toLocaleLowerCase('ru-RU') === normalizedCity
    )));
    const total = parseInt(String(cartTotal || '0'));
    const options = matching.map(z => ({
      zoneId: z.id, name: z.name, cost: z.cost,
      freeFrom: z.freeFrom,
      isFree: z.freeFrom ? total >= z.freeFrom : false,
      actualCost: (z.freeFrom && total >= z.freeFrom) ? 0 : z.cost,
      estimatedDays: z.estimatedDays,
      supplierId: z.supplierId,
    }));
    res.json({ ok: true, data: options });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to calculate delivery' }); }
});

// Product-level delivery preview: requires a selected city; unknown tariffs remain unknown.
shopRouter.get('/delivery-preview', optionalAuth, async (req, res) => {
  try {
    const productIds = (req.query.ids as string || '').split(',').filter(Boolean);
    const city = String(req.query.city || '').trim();
    if (!productIds.length) return res.json({ ok: true, data: [] });
    const catalogContext = resolveActiveContentContext(req);
    const products = (await prisma.product.findMany({
      where: { id: { in: productIds }, isActive: true, AND: [marketplaceSupplierVisibilityWhere()] },
      select: { id: true, name: true, supplierId: true, weight: true, tags: true },
    })).filter((product) => canExposeCatalogItem('MARKETPLACE', catalogContext, audiencesFromProductTags(product.tags)));
    const supplierIds = [...new Set(products.map(p => p.supplierId).filter(Boolean))];
    const zones = supplierIds.length && city
      ? await prisma.deliveryZone.findMany({
          where: { supplierId: { in: supplierIds as string[] }, isActive: true, supplier: { is: verifiedSupplierRelationWhere() } },
          orderBy: { cost: 'asc' },
        })
      : [];
    // Preview only the cheapest active zone that explicitly covers the selected city.
    const bySupplier: Record<string, { minCost: number; freeFrom: number | null; days: number | null; zoneName: string }> = {};
    const normalizedCity = city.toLocaleLowerCase('ru-RU');
    for (const z of zones) {
      const coveredCities = Array.isArray(z.cities) ? z.cities as string[] : [];
      const coversSelectedCity = coveredCities.some((zoneCity) => (
        String(zoneCity).trim().toLocaleLowerCase('ru-RU') === normalizedCity
      ));
      if (!coversSelectedCity) continue;
      if (!bySupplier[z.supplierId] || z.cost < bySupplier[z.supplierId].minCost) {
        bySupplier[z.supplierId] = { minCost: z.cost, freeFrom: z.freeFrom, days: z.estimatedDays, zoneName: z.name };
      }
    }
    const preview = products.map(p => {
      const d = p.supplierId ? bySupplier[p.supplierId] : null;
      return {
        productId: p.id,
        productName: p.name,
        ...publicDeliveryFields(d
          ? { cost: d.minCost, freeFrom: d.freeFrom, estimatedDays: d.days, name: d.zoneName }
          : null),
      };
    });
    res.json({ ok: true, data: preview });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to preview delivery' }); }
});

shopRouter.get('/products/:id/offers', optionalAuth, async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id as string },
      select: {
        id: true, name: true, sharedProductId: true, supplierId: true, ownBrand: true, isActive: true, tags: true,
        supplier: { select: { status: true, isActive: true } },
      },
    });
    if (!product || !product.isActive || !isMarketplaceProductVisible(product)
      || !canExposeCatalogItem('MARKETPLACE', resolveActiveContentContext(req), audiencesFromProductTags(product.tags))) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }

    // Find all supplier offers for the same shared product (same name grouping)
    const sharedId = product.sharedProductId || product.id;
    const offers = await prisma.product.findMany({
      where: {
        OR: [
          { id: sharedId },
          { sharedProductId: sharedId },
        ],
        isActive: true,
        AND: [marketplaceSupplierVisibilityWhere()],
      },
      select: {
        id: true, price: true, stock: true, supplierId: true, rating: true, tags: true,
        supplier: { select: { id: true, name: true, rating: true, city: true, status: true, isActive: true } },
      },
      orderBy: { price: 'asc' },
    });

    const offerContext = resolveActiveContentContext(req);
    const visibleOffers = offers
      .filter((offer) => canExposeCatalogItem('MARKETPLACE', offerContext, audiencesFromProductTags(offer.tags)))
      .map((offer) => ({
        id: offer.id,
        price: offer.price,
        stock: offer.stock,
        supplierId: offer.supplierId,
        rating: offer.rating,
        supplier: offer.supplier,
      }));
    res.json({ ok: true, data: { canonicalId: sharedId, offers: visibleOffers } });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to load offers' }); }
});

shopRouter.post('/products', authenticate, requireSupplierWorkspacePermission('shop.write'), async (req: AuthRequest, res) => {
  try {
    if (!req.user?.supplierId) { res.status(403).json({ ok: false, error: 'Только поставщик' }); return; }
    // Whitelist parse: previously `data: { supplierId: req.user.supplierId, ...req.body }`
    // put the trusted supplierId *before* the spread, so a body containing its
    // own `supplierId` (or `id`, `sharedProductId`, `rating`, `reviewCount`, …)
    // would silently override it — a supplier could attribute a listing to
    // another supplier's id. Parsing req.body against an explicit schema and
    // building the Prisma `data` object field-by-field closes that off.
    const parsed = productCreateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: parsed.error.errors.map((e) => e.message).join(', ') });
    }
    const body = parsed.data;

    // Auto-link to existing catalog product — prevent duplicate listings
    let sharedProductId: string | null = null;
    const existing = await prisma.product.findFirst({
      where: { name: { equals: body.name, mode: 'insensitive' }, supplierId: { not: req.user.supplierId } },
      select: { id: true, sharedProductId: true },
    });
    if (existing) {
      sharedProductId = existing.sharedProductId || existing.id;
      // Ensure the canonical product also has sharedProductId set
      if (!existing.sharedProductId) {
        await prisma.product.update({ where: { id: existing.id }, data: { sharedProductId: existing.id } });
      }
    }

    const data = await prisma.product.create({
      data: {
        id: uid(),
        supplierId: req.user.supplierId,
        sharedProductId,
        ...productDataFromBody(body),
      } as Prisma.ProductUncheckedCreateInput,
    });
    res.status(201).json({ ok: true, data });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to create product' }); }
});

shopRouter.patch('/products/:id', authenticate, requireSupplierWorkspacePermission('shop.write'), async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) { res.status(404).json({ ok: false, error: 'Not found' }); return; }
    if (product.supplierId !== req.user?.supplierId) { res.status(403).json({ ok: false, error: 'Нет доступа' }); return; }
    const parsed = productUpdateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: parsed.error.errors.map((e) => e.message).join(', ') });
    }
    const updated = await prisma.product.update({
      where: { id },
      data: productDataFromBody(parsed.data) as Prisma.ProductUncheckedUpdateInput,
    });
    res.json({ ok: true, data: updated });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to update product' }); }
});

shopRouter.delete('/products/:id', authenticate, requireSupplierWorkspacePermission('shop.write'), async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) { res.status(404).json({ ok: false, error: 'Not found' }); return; }
    if (product.supplierId !== req.user?.supplierId) { res.status(403).json({ ok: false, error: 'Нет доступа' }); return; }
    await prisma.product.delete({ where: { id } });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to delete product' }); }
});

shopRouter.get('/reviews', async (req, res) => {
  try {
    const productId = req.query.productId as string;
    const where: any = { isApproved: true };
    if (productId) where.productId = productId;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
    const { skip, take } = paginate(page, limit);
    const [items, total] = await Promise.all([
      prisma.shopReview.findMany({
        where,
        include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
        orderBy: { createdAt: 'desc' },
        skip, take,
      }),
      prisma.shopReview.count({ where }),
    ]);
    res.json({ ok: true, data: items, total, page, limit });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to load reviews' }); }
});

shopRouter.post('/reviews', authenticate, async (req: AuthRequest, res) => {
  try {
    const { productId, rating, pros, cons, comment } = req.body || {};
    if (!productId || !rating) return res.status(400).json({ ok: false, error: 'productId and rating are required' });
    const existing = await prisma.shopReview.findFirst({
      where: { productId, userId: req.user!.id },
    });
    if (existing) return res.status(409).json({ ok: false, error: 'Вы уже оставили отзыв' });
    const review = await prisma.shopReview.create({
      data: {
        id: uid(), productId, userId: req.user!.id,
        rating: Math.min(5, Math.max(1, Number(rating))),
        pros: pros || null, cons: cons || null, comment: comment || null,
      },
    });
    // Update product average rating
    const avg = await prisma.shopReview.aggregate({ where: { productId, isApproved: true }, _avg: { rating: true } });
    await prisma.product.update({ where: { id: productId }, data: { rating: avg._avg.rating || rating, reviewCount: { increment: 1 } } });
    res.status(201).json({ ok: true, data: review });
  } catch (e: any) {
    res.status(500).json({ ok: false, error: e.message || 'Failed to create review' });
  }
});

shopRouter.get('/products/:productId/reviews', optionalAuth, async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.productId },
      select: {
        isActive: true,
        supplierId: true,
        ownBrand: true,
        tags: true,
        supplier: { select: { status: true, isActive: true } },
      },
    });
    if (!product || !product.isActive || !isMarketplaceProductVisible(product)
      || !canExposeCatalogItem('MARKETPLACE', resolveActiveContentContext(req), audiencesFromProductTags(product.tags))) {
      return res.status(404).json({ ok: false, error: 'Product not found' });
    }
    const reviews = await prisma.shopReview.findMany({
      where: { productId: req.params.productId, isApproved: true },
      include: { user: { select: { id: true, firstName: true, lastName: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ ok: true, data: reviews });
  } catch (e) { res.status(500).json({ ok: false, error: 'Failed to load reviews' }); }
});

// ─── SEED PRESETS (SuperAdmin) ───

shopRouter.post('/product-presets/seed', authenticate, requireSuperadmin, async (_req, res) => {
  try {
    const { seedProductPresets } = await import('./product-presets.seed.js');
    const result = await seedProductPresets();
    res.json({ ok: true, data: result });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Failed to seed presets' });
  }
});

// ─── CATEGORIES CRUD (superadmin) ───

shopRouter.post('/categories', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const { name, description, icon } = req.body || {};
    if (!name) return res.status(400).json({ ok: false, error: 'Название обязательно' });
    const slug = (req.body.slug as string) || name.toLowerCase().replace(/\s+/g, '-');
    const cat = await prisma.shopCategory.create({
      data: { id: uid(), name, slug, description: description || null, icon: icon || null },
    });
    res.status(201).json({ ok: true, data: cat });
  } catch (e: any) {
    if (e.code === 'P2002') return res.status(409).json({ ok: false, error: 'Категория с таким slug уже существует' });
    res.status(500).json({ ok: false, error: 'Failed to create category' });
  }
});

shopRouter.delete('/categories/:id', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    await prisma.shopCategory.delete({ where: { id: req.params.id as string } });
    res.json({ ok: true });
  } catch (e: any) { res.status(e.code === 'P2025' ? 404 : 500).json({ ok: false, error: 'Failed to delete category' }); }
});

// ─── SUPPLIERS CRUD (superadmin) ───

shopRouter.post('/suppliers', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const { name, email, phone, city, kind, description } = req.body || {};
    if (!name) return res.status(400).json({ ok: false, error: 'Название обязательно' });
    const supplier = await prisma.supplier.create({
      data: { id: uid(), name, email: email || null, phone: phone || null, city: city || null, kind: kind || 'SUPPLIER', description: description || null },
    });
    res.status(201).json({ ok: true, data: supplier });
  } catch (e: any) { res.status(500).json({ ok: false, error: e.message || 'Failed to create supplier' }); }
});

shopRouter.delete('/suppliers/:id', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const supplierId = String(req.params.id);
    await prisma.$transaction(async (tx) => {
      // Product.supplierId uses SetNull on supplier deletion. Retire the
      // supplier's live catalogue first so own-brand supplier SKUs cannot
      // become publicly visible as supplierless platform products.
      await tx.product.updateMany({
        where: { supplierId },
        data: { isActive: false },
      });
      // Supplier-owned promotions become supplierless on deletion; retire
      // them first so they cannot reappear as platform-wide promotions.
      await tx.shopPromotion.updateMany({
        where: { supplierId },
        data: { isActive: false },
      });
      await tx.supplier.delete({ where: { id: supplierId } });
    });
    res.json({ ok: true });
  } catch (e: any) { res.status(e.code === 'P2025' ? 404 : 500).json({ ok: false, error: 'Failed to delete supplier' }); }
});

// ─── PRODUCTS ADMIN (superadmin) ───

shopRouter.get('/admin/products', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const { search, supplierId, category } = req.query;
    const where: any = {};
    if (search) where.name = { contains: String(search), mode: 'insensitive' };
    if (supplierId) where.supplierId = String(supplierId);
    if (category) where.category = String(category);
    const products = await prisma.product.findMany({
      where,
      include: { supplier: { select: { id: true, name: true } }, shopCategory: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ ok: true, data: products });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to list products' }); }
});

shopRouter.post('/admin/products', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    if (!b.name || !String(b.name).trim()) {
      return res.status(400).json({ ok: false, error: 'Название обязательно' });
    }
    const ownership = resolveAdminProductOwnership({
      mode: 'create',
      supplierId: b.supplierId ? String(b.supplierId) : null,
      ownBrand: typeof b.ownBrand === 'boolean' ? b.ownBrand : undefined,
    });
    const product = await prisma.product.create({
      data: {
        id: uid(),
        name: String(b.name).trim(),
        brand: b.brand || null,
        category: b.category || null,
        categoryId: b.categoryId || null,
        price: Number(b.price) || 0,
        oldPrice: b.oldPrice != null ? Number(b.oldPrice) : null,
        stock: Number(b.stock) || 0,
        minStock: Number(b.minStock) || 0,
        description: b.description || null,
        imageUrl: b.imageUrl || null,
        supplierId: ownership.supplierId,
        isActive: b.isActive !== false,
        sku: b.sku || null,
        unit: b.unit || null,
        manufacturer: b.manufacturer || null,
        country: b.country || null,
        compatibility: b.compatibility || null,
        ownBrand: ownership.ownBrand,
        tags: Array.isArray(b.tags) ? b.tags : undefined,
      },
    });
    res.status(201).json({ ok: true, data: product });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to create product' }); }
});

shopRouter.patch('/admin/products/:id', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const existing = await prisma.product.findUnique({
      where: { id: req.params.id as string },
      select: { supplierId: true, ownBrand: true },
    });
    if (!existing) return res.status(404).json({ ok: false, error: 'Product not found' });
    const ownership = resolveAdminProductOwnership({
      mode: 'update',
      ...(Object.prototype.hasOwnProperty.call(b, 'supplierId') ? { supplierId: b.supplierId ? String(b.supplierId) : null } : {}),
      ...(typeof b.ownBrand === 'boolean' ? { ownBrand: b.ownBrand } : {}),
      existingSupplierId: existing.supplierId,
      existingOwnBrand: existing.ownBrand,
    });
    const data: Record<string, any> = {};
    const scalar: Array<[string, any]> = [
      ['name', b.name],
      ['brand', b.brand ?? null],
      ['category', b.category ?? null],
      ['categoryId', b.categoryId ?? null],
      ['price', b.price != null ? Number(b.price) : undefined],
      ['oldPrice', b.oldPrice != null ? Number(b.oldPrice) : null],
      ['stock', b.stock != null ? Number(b.stock) : undefined],
      ['minStock', b.minStock != null ? Number(b.minStock) : undefined],
      ['description', b.description ?? null],
      ['imageUrl', b.imageUrl ?? null],
      ['supplierId', ownership.supplierId],
      ['isActive', b.isActive],
      ['sku', b.sku ?? null],
      ['unit', b.unit ?? null],
      ['manufacturer', b.manufacturer ?? null],
      ['country', b.country ?? null],
      ['compatibility', b.compatibility ?? null],
      ['ownBrand', ownership.ownBrand],
    ];
    for (const [k, v] of scalar) {
      if (v !== undefined) data[k] = v;
    }
    if (Array.isArray(b.tags)) data.tags = b.tags;
    const product = await prisma.product.update({ where: { id: req.params.id as string }, data });
    res.json({ ok: true, data: product });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to update product' }); }
});

shopRouter.delete('/admin/products/:id', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    await prisma.product.delete({ where: { id: req.params.id as string } });
    res.json({ ok: true });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to delete product' }); }
});

// ─── REVIEWS ADMIN (superadmin) ───

shopRouter.get('/admin/reviews', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const { approved } = req.query;
    const where: any = {};
    if (approved === 'true') where.isApproved = true;
    if (approved === 'false') where.isApproved = false;
    const reviews = await prisma.shopReview.findMany({
      where,
      include: {
        product: { select: { id: true, name: true } },
        user: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ ok: true, data: reviews });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to list reviews' }); }
});

shopRouter.patch('/admin/reviews/:id', authenticate, requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const review = await prisma.shopReview.update({
      where: { id: req.params.id as string },
      data: { isApproved: req.body.isApproved },
    });
    res.json({ ok: true, data: review });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to update review' }); }
});

// ─── ANALYTICS (superadmin) ───

shopRouter.get('/admin/stats', authenticate, requireSuperadmin, async (_req: AuthRequest, res) => {
  try {
    const [totalProducts, totalOrders, totalRevenue, activeSuppliers] = await Promise.all([
      prisma.product.count({ where: { isActive: true } }),
      prisma.order.count(),
      prisma.order.aggregate({ where: { paymentStatus: 'paid' }, _sum: { total: true } }),
      prisma.supplier.count({ where: { status: { in: ['verified', 'official_partner'] } } }),
    ]);
    res.json({
      ok: true,
      data: {
        totalProducts,
        totalOrders,
        totalRevenue: totalRevenue._sum.total || 0,
        activeSuppliers,
      },
    });
  } catch (e: any) { res.status(500).json({ ok: false, error: 'Failed to load stats' }); }
});

export { shopRouter };
