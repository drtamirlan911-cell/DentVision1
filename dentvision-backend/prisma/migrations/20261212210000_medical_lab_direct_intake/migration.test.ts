import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = resolve(
  process.cwd(),
  'dentvision-backend/prisma/migrations/20261212210000_medical_lab_direct_intake/migration.sql',
);

describe('medical laboratory independent direct-intake migration', () => {
  const source = readFileSync(migration, 'utf8');

  it('creates a separate partner-owned intake and status history', () => {
    expect(source).toContain('CREATE TABLE IF NOT EXISTS "medical_lab_direct_intakes"');
    expect(source).toContain('CREATE TABLE IF NOT EXISTS "medical_lab_direct_intake_events"');
    expect(source).toContain('"source" TEXT NOT NULL DEFAULT \'WALK_IN\'');
    expect(source).toContain('"privacyNoticeAcceptedAt" TIMESTAMP(3) NOT NULL');
    expect(source).toContain('"priceMinorSnapshot" BIGINT');
  });

  it('does not create a fake clinic, patient, doctor or referral relationship', () => {
    expect(source).not.toContain('REFERENCES "clinics"');
    expect(source).not.toContain('REFERENCES "patients"');
    expect(source).not.toContain('"clinicId"');
    expect(source).not.toContain('"patientId"');
    expect(source).not.toContain('"referralId"');
    expect(source).not.toContain('"doctorId"');
  });

  it('retains tenant, branch, selected test and actor integrity', () => {
    expect(source).toContain('REFERENCES "laboratories"("id")');
    expect(source).toContain('REFERENCES "branches"("id")');
    expect(source).toContain('REFERENCES "laboratory_tests"("id")');
    expect(source).toContain('REFERENCES "users"("id") ON DELETE RESTRICT');
    expect(source).toContain('"medical_lab_direct_intakes_branch_status_created_idx"');
  });
});
