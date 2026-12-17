import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSupplierDeliveryZoneInput } from './supplierDeliveryZone.js';
import { SUPPLIER_SHOP_SELECT } from '../suppliers/supplierPublicProjection.js';

describe('supplier delivery zone input', () => {
  it('normalizes a valid create payload without inventing delivery terms', () => {
    expect(parseSupplierDeliveryZoneInput({
      name: 'Алматы и область',
      cities: [' Алматы ', 'алматы', 'Конаев'],
      cost: 2500,
      freeFrom: '50000',
      estimatedDays: '2',
    })).toEqual({
      ok: true,
      data: {
        name: 'Алматы и область',
        cities: ['Алматы', 'Конаев'],
        cost: 2500,
        freeFrom: 50000,
        estimatedDays: 2,
      },
    });
  });

  it('allows a deliberately free zone only when zero cost is explicitly supplied', () => {
    expect(parseSupplierDeliveryZoneInput({
      name: 'Самовывоз',
      cities: ['Алматы'],
      cost: 0,
    })).toEqual({
      ok: true,
      data: { name: 'Самовывоз', cities: ['Алматы'], cost: 0 },
    });
  });

  it.each([
    [{ name: 'A', cities: ['Алматы'], cost: 2500 }, false],
    [{ name: 'Алматы', cities: [], cost: 2500 }, false],
    [{ name: 'Алматы', cities: ['Алматы'], cost: -1 }, false],
    [{ name: 'Алматы', cities: ['Алматы'], cost: 2500.5 }, false],
    [{ name: 'Алматы', cities: ['Алматы'], cost: '2.5' }, false],
    [{ name: 'Алматы', cities: ['Алматы'], cost: 2500, freeFrom: 0 }, false],
    [{ name: 'Алматы', cities: ['Алматы'], cost: 2500, estimatedDays: 0 }, false],
    [{ name: 'Алматы', cities: ['Алматы'], cost: 2500, estimatedDays: 366 }, false],
    [{ name: 'Алматы', cities: ['A'], cost: 2500 }, false],
  ])('rejects invalid create payload %j', (payload, valid) => {
    expect(parseSupplierDeliveryZoneInput(payload).ok).toBe(valid);
  });

  it('supports safe partial updates and activation changes', () => {
    expect(parseSupplierDeliveryZoneInput({ isActive: false }, true)).toEqual({
      ok: true,
      data: { isActive: false },
    });
    expect(parseSupplierDeliveryZoneInput({ freeFrom: null }, true)).toEqual({
      ok: true,
      data: { freeFrom: null },
    });
    expect(parseSupplierDeliveryZoneInput({}, true)).toMatchObject({ ok: false });
  });

  it('rejects unknown or malformed city collections', () => {
    expect(parseSupplierDeliveryZoneInput({
      name: 'Зона',
      cities: 'Алматы',
      cost: 2500,
    })).toMatchObject({ ok: false });
  });
});


const supplierRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'), 'utf8');
const shopRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/shop/shop.routes.ts'), 'utf8');

describe('supplier delivery-zone route contract', () => {
  it('keeps delivery zones scoped to the active supplier membership', () => {
    expect(supplierRoutes).toContain("supplierWorkspaceRouter.use(requireSupplierContext)");
    expect(supplierRoutes).toContain("supplierWorkspaceRouter.get('/delivery-zones'");
    expect(supplierRoutes).toContain('where: { supplierId: req.user!.supplierId }');
  });

  it('requires owner/manager write authorization and records zone changes in the audit log', () => {
    expect(supplierRoutes).toContain("supplierWorkspaceRouter.post('/delivery-zones', requireSupplierWrite");
    expect(supplierRoutes).toContain("supplierWorkspaceRouter.put('/delivery-zones/:id', requireSupplierWrite");
    expect(supplierRoutes).toContain("supplierWorkspaceRouter.delete('/delivery-zones/:id', requireSupplierWrite");
    expect(supplierRoutes).toContain("action: 'supplier.delivery_zone_created'");
    expect(supplierRoutes).toContain("action: 'supplier.delivery_zone_updated'");
    expect(supplierRoutes).toContain("action: 'supplier.delivery_zone_deactivated'");
  });

  it('deactivates a zone without deleting historical configuration', () => {
    const deliveryZoneRoutes = supplierRoutes.slice(supplierRoutes.indexOf("// ─── Delivery Zones ───"));
    expect(deliveryZoneRoutes).toContain('data: { isActive: false }');
    expect(deliveryZoneRoutes).not.toContain('tx.deliveryZone.delete(');
  });

  it('does not show inactive zones in buyer delivery selectors or calculators', () => {
    const selector = shopRoutes.slice(shopRoutes.indexOf("shopRouter.get('/delivery-zones'"), shopRoutes.indexOf("shopRouter.get('/delivery-calc'"));
    const calculator = shopRoutes.slice(shopRoutes.indexOf("shopRouter.get('/delivery-calc'"), shopRoutes.indexOf("shopRouter.get('/delivery-preview'"));
    expect(selector).toContain('isActive: true');
    expect(calculator).toContain('isActive: true');
  });

  it('does not advertise a supplier zone unless it covers the buyer selected city', () => {
    const preview = shopRoutes.slice(shopRoutes.indexOf("shopRouter.get('/delivery-preview'"), shopRoutes.indexOf("shopRouter.get('/products/:id/offers'"));
    expect(preview).toContain("const city = String(req.query.city || '').trim()");
    expect(preview).toContain('supplierIds.length && city');
    expect(preview).toContain('if (!coversSelectedCity) continue');
  });

  it('publishes each active supplier delivery zone with its exact configured facts', () => {
    const suppliers = shopRoutes.slice(shopRoutes.indexOf("shopRouter.get('/suppliers'"), shopRoutes.indexOf('// ─── PRODUCT PRESETS'));
    expect(suppliers).toContain('select: SUPPLIER_SHOP_SELECT');
    expect(SUPPLIER_SHOP_SELECT.deliveryZones).toMatchObject({
      where: { isActive: true },
      orderBy: [{ cost: 'asc' }, { name: 'asc' }],
      select: { name: true, cities: true, cost: true, freeFrom: true, estimatedDays: true },
    });
    expect(suppliers).toContain('delivery_zones: s.deliveryZones.map');
    expect(suppliers).toContain('cities: Array.isArray(zone.cities)');
    expect(suppliers).toContain('cost: zone.cost');
    expect(suppliers).toContain('free_from: zone.freeFrom');
    expect(suppliers).toContain('estimated_days: zone.estimatedDays');
  });
});
