import { describe, expect, it } from 'vitest';
import { parseSupplierDeliveryZoneInput } from './supplierDeliveryZone.js';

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
    })).toMatchObject({ ok: true, data: { cost: 0, freeFrom: undefined, estimatedDays: undefined } });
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
