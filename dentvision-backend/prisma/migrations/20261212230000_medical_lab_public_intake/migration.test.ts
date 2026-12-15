import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261212230000_medical_lab_public_intake/migration.sql');

describe('public medical-lab intake migration', () => {
  const source = readFileSync(migration, 'utf8');
  it('allows public requests without synthetic users or staff actors', () => {
    expect(source).toContain('ALTER COLUMN "createdByUserId" DROP NOT NULL');
    expect(source).toContain('ALTER COLUMN "actorUserId" DROP NOT NULL');
    expect(source).toContain('ON DELETE SET NULL');
    expect(source).not.toContain('INSERT INTO "users"');
  });
});
