import { describe, expect, it } from 'vitest';
import { formatKztAmount, formatKztMinor, formatKztRounded } from './formatters';

describe('Kazakhstan currency formatters', () => {
  it('formats tiyn with ru-KZ grouping and decimal separators', () => {
    expect(formatKztMinor('123456')).toBe('1 234,56 ₸');
    expect(formatKztMinor('123400')).toBe('1 234 ₸');
    expect(formatKztMinor('5')).toBe('0,05 ₸');
  });

  it('keeps large financial values exact without Number conversion', () => {
    expect(formatKztMinor('900719925474099312345')).toBe('9 007 199 254 740 993 123,45 ₸');
  });

  it('formats negative ledger/refund values and amounts below one tenge', () => {
    expect(formatKztMinor('-50')).toBe('-0,5 ₸');
    expect(formatKztMinor('-123456')).toBe('-1 234,56 ₸');
  });

  it('parses tenge decimal strings without floating point arithmetic', () => {
    expect(formatKztAmount('1234.56')).toBe('1 234,56 ₸');
    expect(formatKztAmount('1 234,5')).toBe('1 234,5 ₸');
    expect(formatKztAmount('-0,05')).toBe('-0,05 ₸');
    expect(formatKztAmount('12.345')).toBe('—');
    expect(formatKztAmount('not-a-number')).toBe('—');
  });

  it('rounds non-ledger numeric prices before rendering', () => {
    expect(formatKztRounded(1234.56)).toBe('1 235 ₸');
    expect(formatKztRounded(Number.NaN)).toBe('—');
  });
});
