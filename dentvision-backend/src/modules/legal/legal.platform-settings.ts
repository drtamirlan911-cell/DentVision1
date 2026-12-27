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

function stripLegacyDemoValues(settings: Record<string, string>): Record<string, string> {
  const legacyBundleKeys = ['PlatformDirector', 'PLATFORM_BIN', 'PLATFORM_ADDRESS', 'PLATFORM_IBAN'];
  const isLegacyBundle = legacyBundleKeys.every((key) => settings[key] === LEGACY_DEMO_IDENTITY[key]);
  if (!isLegacyBundle) return settings;

  const sanitized = { ...settings };
  for (const [key, expected] of Object.entries(LEGACY_DEMO_IDENTITY)) {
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
      return stripLegacyDemoValues({ ...PLATFORM_INFO, ...(rows[0].settings as Record<string, string>) });
    }
  } catch {
    // Table not ready yet or query failed — fall back to defaults below.
  }
  return { ...PLATFORM_INFO };
}

export async function updatePlatformSettings(updates: Record<string, string>): Promise<Record<string, string>> {
  await ensureTable();
  const current = await getPlatformSettings();
  const merged = { ...current, ...updates };
  await prisma.$executeRawUnsafe(
    `INSERT INTO "${TABLE}" (id, settings, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET settings = $2::jsonb, updated_at = NOW()`,
    SETTINGS_ID,
    JSON.stringify(merged),
  );
  return merged;
}
