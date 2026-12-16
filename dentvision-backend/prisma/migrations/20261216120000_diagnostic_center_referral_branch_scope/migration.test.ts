import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(
  process.cwd(),
  'dentvision-backend/prisma/migrations/20261216120000_diagnostic_center_referral_branch_scope/migration.sql',
);
const source = readFileSync(migration, 'utf8');

describe('diagnostic-center referral branch migration', () => {
  it('adds a separate center branch without reusing the clinic branch column', () => {
    expect(source).toContain('ADD COLUMN IF NOT EXISTS "center_branch_id" TEXT');
    expect(source).toContain('"center_branch_id" REFERENCES "branches"("id")');
    expect(source).toContain('ON DELETE SET NULL ON UPDATE CASCADE');
    expect(source).toContain('"referrals" ("centerId", "center_branch_id", "status", "createdAt" DESC)');
    expect(source).not.toContain('ALTER COLUMN "branch_id"');
  });

  it('backfills only a unique active default or the only active branch', () => {
    expect(source).toContain('COUNT(*) FILTER (WHERE "active" = true) AS active_count');
    expect(source).toContain('COUNT(*) FILTER (WHERE "active" = true AND "isDefault" = true) AS active_default_count');
    expect(source).toContain('WHEN c.active_default_count = 1');
    expect(source).toContain('WHEN c.active_count = 1');
    expect(source).toContain('ELSE NULL');
    expect(source).toContain("o." + '"type" = \'DIAGNOSTIC_CENTER\'');
    expect(source).toContain("o." + '"originalType" = \'DiagnosticCenter\'');
  });

  it('leaves ambiguous centres without a guessed branch and keeps clinic branch ownership intact', () => {
    expect(source).toContain('AND resolved.center_branch_id IS NOT NULL');
    expect(source).toContain('r."center_branch_id" IS NULL');
    expect(source).not.toContain('SET "branch_id" = resolved.center_branch_id');
  });

  it('rejects a center branch that belongs to another or inactive organization branch', () => {
    expect(source).toContain('CREATE OR REPLACE FUNCTION enforce_referral_center_branch_consistency()');
    expect(source).toContain("RAISE EXCEPTION 'referral center branch requires a diagnostic center'");
    expect(source).toContain('branch_organization_id IS DISTINCT FROM center_organization_id');
    expect(source).toContain('branch_is_active IS DISTINCT FROM TRUE');
    expect(source).toContain('BEFORE INSERT OR UPDATE OF "centerId", "center_branch_id"');
  });
});
