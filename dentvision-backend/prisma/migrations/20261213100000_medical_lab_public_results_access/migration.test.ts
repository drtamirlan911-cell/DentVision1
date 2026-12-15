import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261213100000_medical_lab_public_results_access/migration.sql');

describe('medical-lab public results access migration', () => {
  const source = readFileSync(migration, 'utf8');
  it('stores only a constrained one-way credential hash and keeps legacy rows compatible', () => {
    expect(source).toContain('ADD COLUMN IF NOT EXISTS "statusTokenHash" CHAR(64)');
    expect(source).toContain('statusTokenHash_check');
    expect(source).not.toContain('UPDATE "medical_lab_direct_intakes" SET "statusTokenHash"');
    expect(source).not.toContain('accessToken');
    expect(source).not.toContain('DROP COLUMN');
  });
});
