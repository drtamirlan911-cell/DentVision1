import { describe, expect, it } from 'vitest';
import { parseSupplierProductInput } from './supplierProductInput.js';

describe('supplier product write validation', () => {
  it('accepts valid create data, trims text and defaults stock to zero', () => {
    expect(parseSupplierProductInput({
      name: '  Композит  ',
      price: '12500',
      brand: '  Brand  ',
    }, 'create')).toEqual({
      ok: true,
      data: { name: 'Композит', price: 12500, stock: 0, brand: 'Brand' },
    });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '0', '-10', '1.5', '1e3', '', 'abc', 2_147_483_648, Number.MAX_SAFE_INTEGER, null])(
    'rejects unsafe supplier price %s',
    (price) => {
      expect(parseSupplierProductInput({ name: 'Товар', price }, 'create').ok).toBe(false);
    },
  );

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '-1', '0.5', 'abc', 2_147_483_648, null])(
    'rejects invalid stock quantity %s',
    (stock) => {
      expect(parseSupplierProductInput({ name: 'Товар', price: 1000, stock }, 'create').ok).toBe(false);
    },
  );

  it('accepts a valid partial update and a zero stock value', () => {
    expect(parseSupplierProductInput({ price: '2500', stock: 0 }, 'update')).toEqual({
      ok: true,
      data: { price: 2500, stock: 0 },
    });
  });

  it('rejects missing, malformed and empty updates', () => {
    expect(parseSupplierProductInput(null, 'create').ok).toBe(false);
    expect(parseSupplierProductInput([], 'create').ok).toBe(false);
    expect(parseSupplierProductInput({}, 'create').ok).toBe(false);
    expect(parseSupplierProductInput({}, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ unknownServerField: 'x' }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ name: '   ' }, 'update').ok).toBe(false);
  });

  it('does not coerce truthy strings into the own-brand flag', () => {
    expect(parseSupplierProductInput({ ownBrand: 'true' }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ ownBrand: false }, 'update')).toEqual({ ok: true, data: { ownBrand: false } });
  });

  it('accepts a real image data URL within the 5 MiB picker limit', () => {
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const imageUrl = `data:image/png;base64,${pngSignature.toString('base64')}`;
    expect(parseSupplierProductInput({ imageUrl }, 'update')).toEqual({
      ok: true,
      data: { imageUrl },
    });
  });

  it('accepts only secure remote image URLs and known local storage paths', () => {
    expect(parseSupplierProductInput({ imageUrl: 'https://cdn.example.kz/product.png' }, 'update').ok).toBe(true);
    expect(parseSupplierProductInput({ imageUrl: '/uploads/products/product.png' }, 'update').ok).toBe(true);
    expect(parseSupplierProductInput({ imageUrl: 'http://cdn.example.kz/product.png' }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ imageUrl: 'javascript:alert(1)' }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ imageUrl: '//evil.example/image.png' }, 'update').ok).toBe(false);
  });

  it('rejects SVG, mislabeled data URLs, invalid base64 and over-limit image uploads', () => {
    expect(parseSupplierProductInput({ imageUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ imageUrl: 'data:image/png;base64,PHN2Zz4=' }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ imageUrl: 'data:image/png;base64,%%%' }, 'update').ok).toBe(false);
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64');
    expect(parseSupplierProductInput({ imageUrl: `data:image/png;base64,${oversized}` }, 'update').ok).toBe(false);
  });

  it('rejects control characters in supplier-controlled text', () => {
    const invalidText = `Dental${String.fromCharCode(0, 31, 127)}Supply`;
    expect(parseSupplierProductInput({ name: invalidText, price: 100 }, 'create').ok).toBe(false);
    expect(parseSupplierProductInput({ description: invalidText }, 'update').ok).toBe(false);
  });

  it('rejects overlong text instead of truncating catalogue data', () => {
    expect(parseSupplierProductInput({ description: 'x'.repeat(5001) }, 'update').ok).toBe(false);
    expect(parseSupplierProductInput({ name: 'x'.repeat(201), price: 100 }, 'create').ok).toBe(false);
  });
});
