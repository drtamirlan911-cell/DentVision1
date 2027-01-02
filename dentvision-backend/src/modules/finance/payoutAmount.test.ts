import { describe, expect, it } from 'vitest';
import { parsePayoutAmountMinor } from './payoutAmount.js';

describe('parsePayoutAmountMinor', () => {
  it('preserves exact integer-string amounts beyond the JavaScript safe-integer range', () => {
    expect(parsePayoutAmountMinor('9007199254740993')).toBe(9007199254740993n);
    expect(parsePayoutAmountMinor('100000000000000000000')).toBe(100000000000000000000n);
  });

  it('accepts safe integer JSON numbers and decimal integer strings', () => {
    expect(parsePayoutAmountMinor(125000)).toBe(125000n);
    expect(parsePayoutAmountMinor('00125000')).toBe(125000n);
    expect(parsePayoutAmountMinor('  125000  ')).toBe(125000n);
  });

  it('rejects unsafe, fractional and non-finite JSON numbers', () => {
    expect(() => parsePayoutAmountMinor(Number.MAX_SAFE_INTEGER + 1)).toThrow(TypeError);
    expect(() => parsePayoutAmountMinor(125000.5)).toThrow(TypeError);
    expect(() => parsePayoutAmountMinor(Number.POSITIVE_INFINITY)).toThrow(TypeError);
    expect(() => parsePayoutAmountMinor(Number.NaN)).toThrow(TypeError);
  });

  it('rejects negative, decimal, exponent, hexadecimal and malformed strings', () => {
    for (const value of ['-1', '+1', '1.0', '1e6', '0x10', '', 'abc']) {
      expect(() => parsePayoutAmountMinor(value)).toThrow(TypeError);
    }
  });

  it('rejects unsupported JSON value types', () => {
    for (const value of [null, undefined, true, {}, [], 1n]) {
      expect(() => parsePayoutAmountMinor(value)).toThrow(TypeError);
    }
  });
});
