export const PLATFORM_INFO: Record<string, string> = {
  PlatformName: 'DentVision',
  PlatformLegalName: '',
  PlatformBIN: '',
  PlatformAddress: '',
  PlatformBankDetails: '',
  PlatformAuthority: '',
  ContractCity: '',
  DisclosingParty: '',
  PlatformDirector: '',

  PLATFORM_BIN: '',
  PLATFORM_ADDRESS: '',
  PLATFORM_PHONE: '',
  PLATFORM_EMAIL: '',
  PLATFORM_IBAN: '',
  PLATFORM_BANK: '',
  PLATFORM_BIC: '',
  PLATFORM_KBE: '',

  DentVisionBIN: '',
  DentVisionAddress: '',
  DentVisionAccount: '',
  DentVisionBank: '',
  DentVisionBIC: '',
  DentVisionPhone: '',
  DentVisionEmail: '',

  PlatformDirectorTitle: '',
  PlatformDirectorDoc: '',

  MarketplaceCommission: '',
  Komissiya: '',

  Plan: 'STANDARD',
};

export function buildPlatformVars(): Record<string, any> {
  const now = new Date();
  const fmt = (d: Date) => d.toLocaleDateString('ru-RZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return {
    ...PLATFORM_INFO,
    DisclosingParty: PLATFORM_INFO.PlatformLegalName,
    DocumentDate: fmt(now),
    ContractDate: fmt(now),
    ToSDate: fmt(now),
    PolicyDate: fmt(now),
    AIPolicyDate: fmt(now),
    CookiePolicyDate: fmt(now),
    OfferDate: fmt(now),
  };
}
