import { describe, expect, it } from 'vitest';
import { sanitizePlatformSettings, stripLegacyDemoValues } from './legal.platform-settings.js';

const LEGACY_VALUES = {
  PlatformDirector: 'Тамирлан Нариманулы',
  PLATFORM_BIN: '123456789012',
  PLATFORM_ADDRESS: 'Республика Казахстан, г. Алматы, ул. Достык, д. 200',
  PLATFORM_PHONE: '+7 (727) 111-22-33',
  PLATFORM_EMAIL: 'legal@dentvision.kz',
  PLATFORM_IBAN: 'KZ123456789012345678',
  PLATFORM_BANK: 'Kaspi Bank',
  PLATFORM_BIC: 'KASPKZKA',
  PLATFORM_KBE: '17',
  DentVisionBIN: '123456789012',
  DentVisionAddress: 'Республика Казахстан, г. Алматы, ул. Достык, д. 200',
  DentVisionAccount: 'KZ123456789012345678',
  DentVisionBank: 'Kaspi Bank',
  DentVisionBIC: 'KASPKZKA',
  DentVisionPhone: '+7 (727) 111-22-33',
  DentVisionEmail: 'legal@dentvision.kz',
};

describe('legacy platform legal identity cleanup', () => {
  it('removes every exact legacy demo field from a complete stored bundle', () => {
    const result = stripLegacyDemoValues({ ...LEGACY_VALUES, PlatformName: 'DentVision' });

    for (const key of Object.keys(LEGACY_VALUES)) {
      expect(result[key]).toBe('');
    }
    expect(result.PlatformName).toBe('DentVision');
  });

  it('removes stale demo fields independently after only part of the profile was corrected', () => {
    const stored = {
      ...LEGACY_VALUES,
      PlatformDirector: 'Подтверждённый директор ТОО',
      PlatformLegalName: 'ТОО «Реальный оператор»',
      PLATFORM_PHONE: '+7 701 234 56 78',
    };
    const result = stripLegacyDemoValues(stored);

    expect(result.PlatformDirector).toBe('Подтверждённый директор ТОО');
    expect(result.PlatformLegalName).toBe('ТОО «Реальный оператор»');
    expect(result.PLATFORM_PHONE).toBe('+7 701 234 56 78');
    expect(result.PLATFORM_BIN).toBe('');
    expect(result.PLATFORM_ADDRESS).toBe('');
    expect(result.PLATFORM_IBAN).toBe('');
    expect(result.DentVisionBIN).toBe('');
  });

  it('does not mutate the stored object or alter non-demo values', () => {
    const stored = {
      PlatformDirector: 'Подтверждённый директор ТОО',
      PLATFORM_BIN: '990123450012',
      PLATFORM_ADDRESS: 'Республика Казахстан, г. Тараз',
      PLATFORM_IBAN: 'KZ000000000000000000',
    };
    const result = stripLegacyDemoValues(stored);

    expect(result).not.toBe(stored);
    expect(result).toEqual(stored);
    expect(stored.PLATFORM_BIN).toBe('990123450012');
  });
  it('does not reintroduce demo values when a stale form resubmits the old profile', () => {
    const submitted = {
      ...LEGACY_VALUES,
      PlatformName: 'DentVision',
      PlatformLegalName: 'ТОО «Оператор»',
    };
    const result = sanitizePlatformSettings(submitted);

    expect(result.PlatformDirector).toBe('');
    expect(result.PlatformBIN).toBe('');
    expect(result.PlatformAddress).toBe('');
    expect(result.PlatformBankDetails).toBe('');
    expect(result.DisclosingParty).toBe('ТОО «Оператор»');
    expect(result.PlatformName).toBe('DentVision');
  });

});
