import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(
  process.cwd(),
  'dentvision-backend/prisma/migrations/20261204100000_medical_lab_order_assignments/migration.sql',
);

describe('medical laboratory assigned-work and branch-scope migration', () => {
  const source = readFileSync(migration, 'utf8');

  it('adds an explicit laboratory branch separate from the patient clinic branch', () => {
    expect(source).toContain('ADD COLUMN IF NOT EXISTS "laboratoryBranchId" TEXT');
    expect(source).toContain('"medical_lab_orders_laboratoryBranchId_fkey"');
    expect(source).toContain('REFERENCES "branches"("id")');
    expect(source).toContain('organization."type" = \'LABORATORY\'');
    expect(source).toContain('branch."isDefault" DESC');
  });

  it('creates role-bound validator and doctor assignments with an audit trail', () => {
    expect(source).toContain('CREATE TABLE IF NOT EXISTS "medical_lab_order_assignments"');
    expect(source).toContain('"assignmentRole" IN (\'validator\',\'doctor\')');
    expect(source).toContain('"assignedByUserId" TEXT NOT NULL');
    expect(source).toContain('"assignedAt" TIMESTAMP(3) NOT NULL');
    expect(source).toContain('"revokedByUserId" TEXT');
    expect(source).toContain('"completedAt" TIMESTAMP(3)');
    expect(source).toContain('"completedByUserId" TEXT');
    expect(source).toContain('"status" IN (\'active\',\'revoked\',\'completed\')');
  });

  it('preserves assignment history and prevents duplicate active assignees per role', () => {
    expect(source).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "medical_lab_order_assignments_one_active_role_idx"');
    expect(source).toContain('WHERE "status" = \'active\'');
    expect(source).toContain('status=revoked');
    expect(source).not.toContain('DELETE FROM "medical_lab_order_assignments"');
  });

  it('constrains assignments to an existing order, laboratory and users', () => {
    expect(source).toContain('"medical_lab_order_assignments_orderId_fkey"');
    expect(source).toContain('"medical_lab_order_assignments_labId_fkey"');
    expect(source).toContain('"medical_lab_order_assignments_assigneeUserId_fkey"');
    expect(source).toContain('"medical_lab_order_assignments_assignedByUserId_fkey"');
    expect(source).toContain('"medical_lab_order_assignments_completedByUserId_fkey"');
  });
});
