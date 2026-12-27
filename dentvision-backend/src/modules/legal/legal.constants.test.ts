import { describe, expect, it } from 'vitest';
import { buildPlatformVars, PLATFORM_INFO } from './legal.constants.js';

describe('platform legal identity defaults', () => {
  it('does not insert demonstration BIN, IBAN, address, bank, or signatory into contracts', () => {
    for (const key of [
      'PlatformDirector',
      'PLATFORM_BIN',
      'PLATFORM_ADDRESS',
      'PLATFORM_PHONE',
      'PLATFORM_EMAIL',
      'PLATFORM_IBAN',
      'PLATFORM_BANK',
      'PLATFORM_BIC',
      'PLATFORM_KBE',
      'DentVisionBIN',
      'DentVisionAddress',
      'DentVisionAccount',
      'DentVisionBank',
      'DentVisionBIC',
      'DentVisionPhone',
      'DentVisionEmail',
    ]) {
      expect(PLATFORM_INFO[key]).toBe('');
    }
    expect(buildPlatformVars().PLATFORM_BIN).toBe('');
    expect(buildPlatformVars().PLATFORM_IBAN).toBe('');
  });

  it('keeps only the DentVision product name as a non-legal brand label', () => {
    expect(PLATFORM_INFO.PlatformName).toBe('DentVision');
  });
});
