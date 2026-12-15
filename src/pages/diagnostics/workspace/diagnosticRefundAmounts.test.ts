import { describe, expect, it } from 'vitest';
import { formatMinorTenge, minorToTengeInput, parseTengeAmountToMinor } from './diagnosticRefundAmounts';

describe('diagnostic refund amount helpers', () => {
  it('parses whole and decimal tenge amounts without floating-point arithmetic', () => {
    expect(parseTengeAmountToMinor('1250.5')).toBe('125050');
    expect(parseTengeAmountToMinor('0.01')).toBe('1');
    expect(parseTengeAmountToMinor('12,34')).toBe('1234');
  });

  it('rejects zero, negative, malformed and over-precision amounts', () => {
    for (const value of ['', '0', '0.00', '-1', '1.234', '1,2,3', '1e3']) {
      expect(parseTengeAmountToMinor(value)).toBeNull();
    }
  });

  it('formats an exact minor-unit balance for an editable input', () => {
    expect(minorToTengeInput('125050')).toBe('1250.50');
    expect(minorToTengeInput('1')).toBe('0.01');
    expect(minorToTengeInput('-1')).toBe('');
  });

  it('formats display balances with grouped thousands and decimal comma', () => {
    expect(formatMinorTenge('125050')).toBe('1 250,50 ₸');
    expect(formatMinorTenge('1')).toBe('0,01 ₸');
    expect(formatMinorTenge(undefined)).toBe('—');
  });
});
