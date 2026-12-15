import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(
  process.cwd(),
  'dentvision-backend/prisma/migrations/20261212180000_diagnostic_partner_intake_source/migration.sql',
);

describe('diagnostic partner direct-intake provenance migration', () => {
  const source = readFileSync(migration, 'utf8');

  it('adds source attribution without rewriting historic booking origins', () => {
    expect(source).toContain('ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT \'LEGACY\'');
    expect(source).not.toContain('UPDATE "diagnostic_bookings"');
    expect(source).toContain('PUBLIC_ONLINE');
    expect(source).toContain('WALK_IN');
    expect(source).toContain('DIRECT_B2B');
  });

  it('records the staff actor without introducing a clinic foreign key', () => {
    expect(source).toContain('ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT');
    expect(source).toContain('ADD COLUMN IF NOT EXISTS "privacyNoticeAcceptedAt" TIMESTAMP(3)');
    expect(source).toContain('diagnostic_bookings_createdByUserId_fkey');
    expect(source).toContain('REFERENCES "users"("id")');
    expect(source).not.toContain('REFERENCES "clinics"');
  });

  it('adds indexes for the partner acquisition queue and actor audit', () => {
    expect(source).toContain('diagnostic_bookings_centerId_source_date_idx');
    expect(source).toContain('diagnostic_bookings_createdByUserId_idx');
  });
});
