import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261212220000_medical_lab_direct_order_conversion/migration.sql');

describe('medical laboratory direct-order conversion migration', () => {
  const source = readFileSync(migration, 'utf8');
  it('keeps direct eligibility disabled and prescription required by default', () => {
    expect(source).toContain('"directOrderingEnabled" BOOLEAN NOT NULL DEFAULT FALSE');
    expect(source).toContain('"prescriptionRequired" BOOLEAN NOT NULL DEFAULT TRUE');
    expect(source).toContain('"preparationInstructions" TEXT');
  });
  it('allows direct-origin orders without a clinic while preserving source fields', () => {
    expect(source).toContain('ALTER COLUMN "clinicId" DROP NOT NULL');
    expect(source).toContain('ON DELETE SET NULL');
    expect(source).toContain('"source" TEXT NOT NULL DEFAULT');
    expect(source).toContain('"directCustomerName" TEXT');
    expect(source).toContain('"directCustomerPhone" TEXT');
    expect(source).toContain('"sourceIntakeId"');
  });
  it('does not create fictional clinics or patients', () => {
    expect(source).not.toContain('INSERT INTO "clinics"');
    expect(source).not.toContain('INSERT INTO "patients"');
  });
  it('supports converted intake state and branch-specific order lookup', () => {
    expect(source).toContain("'converted')");
    expect(source).toContain('"medical_lab_orders_lab_branch_status_created_idx"');
  });
});
