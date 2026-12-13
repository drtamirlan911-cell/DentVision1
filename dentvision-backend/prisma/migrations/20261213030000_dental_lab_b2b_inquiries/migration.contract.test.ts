import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const schema = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/schema.prisma'), 'utf8');
const migration = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261213030000_dental_lab_b2b_inquiries/migration.sql'), 'utf8');
describe('dental-lab B2B inquiry migration', () => {
  it('adds a lab-owned record related to an optional branch and service, not a clinic or patient', () => {
    expect(schema).toContain('model DentalLabInquiry {');
    expect(schema).toContain('dentalLabInquiries DentalLabInquiry[]');
    expect(migration).toContain('REFERENCES "laboratories"("id")');
    expect(migration).toContain('REFERENCES "branches"("id")');
    expect(migration).toContain('REFERENCES "dental_lab_services"("id")');
    expect(migration).not.toContain('REFERENCES "clinics"');
    expect(migration).not.toContain('REFERENCES "patients"');
    expect(migration).not.toContain('"clinicId"');
  });
});