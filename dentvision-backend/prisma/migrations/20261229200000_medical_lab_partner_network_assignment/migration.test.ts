import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261229200000_medical_lab_partner_network_assignment/migration.sql'),
  'utf8',
);

describe('medical-lab partner-network assignment migration', () => {
  it('adds nullable immutable snapshots without fabricating assignments for historical orders', () => {
    for (const column of [
      '"clinicBranchId" TEXT',
      '"partnerConnectionId" TEXT',
      '"partnerWorkLocationId" TEXT',
      '"partnerServiceMappingId" TEXT',
      '"partnerAgreementId" TEXT',
      '"partnerAgreementVersion" INTEGER',
      '"partnerPriceMinorSnapshot" BIGINT',
    ]) expect(sql).toContain(column);
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS');
  });

  it('requires complete partner assignment references when any assignment is present', () => {
    expect(sql).toContain('medical_lab_orders_partner_assignment_complete_check');
    expect(sql).toContain('"partnerConnectionId" IS NOT NULL');
    expect(sql).toContain('"partnerWorkLocationId" IS NOT NULL');
    expect(sql).toContain('"partnerServiceMappingId" IS NOT NULL');
    expect(sql).toContain('"clinicBranchId" IS NOT NULL');
  });

  it('protects agreement version, non-negative tiyn price and referenced history', () => {
    expect(sql).toContain('medical_lab_orders_partner_agreement_snapshot_check');
    expect(sql).toContain('medical_lab_orders_partner_price_snapshot_check');
    expect(sql).toContain('REFERENCES "partner_agreements"("id") ON DELETE RESTRICT');
    expect(sql).toContain('REFERENCES "partner_connections"("id") ON DELETE RESTRICT');
    expect(sql).toContain('REFERENCES "partner_work_location_services"("id") ON DELETE RESTRICT');
  });
});
