import prisma from '../../lib/prisma.js';
import { PLATFORM_INFO } from './legal.constants.js';

const TABLE = 'legal_platform_settings';
const SETTINGS_ID = 'platform_defaults';

const LEGACY_DEMO_IDENTITY: Record<string, string> = {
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

function derivePlatformContractAliases(settings: Record<string, string>): Record<string, string> {
  const legalName = String(settings.PlatformLegalName || '').trim();
  const director = String(settings.PlatformDirector || '').trim();
  const directorTitle = String(settings.PlatformDirectorTitle || '').trim();
  const directorAuthority = String(settings.PlatformDirectorDoc || '').trim();
  const bank = String(settings.PLATFORM_BANK || '').trim();
  const bic = String(settings.PLATFORM_BIC || '').trim();
  const iban = String(settings.PLATFORM_IBAN || '').trim();
  const kbe = String(settings.PLATFORM_KBE || '').trim();

  const authority = [directorTitle, directorAuthority].filter(Boolean).join(', ');
  const bankDetails = [
    bank,
    bic ? `БИК ${bic}` : '',
    iban ? `IBAN ${iban}` : '',
    kbe ? `КБЕ ${kbe}` : '',
  ].filter(Boolean).join('; ');

  return {
    ...settings,
    PlatformBIN: settings.PLATFORM_BIN || '',
    PlatformAddress: settings.PLATFORM_ADDRESS || '',
    PlatformLegalName: legalName,
    DisclosingParty: legalName,
    PlatformDirector: director,
    PlatformAuthority: authority,
    PlatformBankDetails: bankDetails,
  };
}

export function sanitizePlatformSettings(settings: Record<string, string>): Record<string, string> {
  return derivePlatformContractAliases(stripLegacyDemoValues(settings));
}

export function stripLegacyDemoValues(settings: Record<string, string>): Record<string, string> {
  const sanitized = { ...settings };
  for (const [key, expected] of Object.entries(LEGACY_DEMO_IDENTITY)) {
    // A partially edited legacy profile must not leak the remaining demo
    // values into newly rendered agreements.
    if (sanitized[key] === expected) sanitized[key] = '';
  }
  return sanitized;
}

async function ensureTable(): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        id TEXT PRIMARY KEY,
        settings JSONB NOT NULL DEFAULT '{}',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } catch {
    // Idempotent: table already exists.
  }
}

export async function getPlatformSettings(): Promise<Record<string, string>> {
  await ensureTable();
  try {
    const rows: any[] = await prisma.$queryRawUnsafe(
      `SELECT settings FROM "${TABLE}" WHERE id = $1`,
      SETTINGS_ID,
    );
    if (rows?.length > 0) {
      return sanitizePlatformSettings({ ...PLATFORM_INFO, ...(rows[0].settings as Record<string, string>) });
    }
  } catch {
    // Table not ready yet or query failed — fall back to defaults below.
  }
  return sanitizePlatformSettings({ ...PLATFORM_INFO });
}

export async function updatePlatformSettings(updates: Record<string, string>): Promise<Record<string, string>> {
  await ensureTable();
  const current = await getPlatformSettings();
  const merged = sanitizePlatformSettings({ ...current, ...updates });
  await prisma.$executeRawUnsafe(
    `INSERT INTO "${TABLE}" (id, settings, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET settings = $2::jsonb, updated_at = NOW()`,
    SETTINGS_ID,
    JSON.stringify(merged),
  );
  return merged;
}
