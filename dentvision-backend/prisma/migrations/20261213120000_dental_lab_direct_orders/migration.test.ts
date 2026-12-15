import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationPath = resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261213120000_dental_lab_direct_orders/migration.sql');

describe('standalone dental-lab B2B production domain migration', () => {
  const sql = readFileSync(migrationPath, 'utf8');
  it('creates the per-lab practice CRM and standalone production entities without clinical keys', () => {
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "dental_lab_business_customers"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "dental_lab_direct_orders"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "dental_lab_direct_order_events"');
    expect(sql).toContain('"quoteAccessTokenHash" CHAR(64)');
    const orderTable = sql.slice(sql.indexOf('CREATE TABLE IF NOT EXISTS "dental_lab_direct_orders"'), sql.indexOf('CREATE TABLE IF NOT EXISTS "dental_lab_direct_order_events"'));
    expect(orderTable).not.toContain('"clinicId"');
    expect(orderTable).not.toContain('"patientId"');
    expect(orderTable).not.toContain('"doctorId"');
    expect(orderTable).not.toContain('REFERENCES "clinics"');
    expect(orderTable).not.toContain('REFERENCES "patients"');
  });
  it('bounds quantity, price and turnaround and preserves unpaid initial state', () => {
    expect(sql).toContain("DEFAULT 'unpaid'");
    expect(sql).toContain('"dental_lab_direct_orders_quantity_check"');
    expect(sql).toContain('"dental_lab_direct_orders_amount_check"');
    expect(sql).toContain('"dental_lab_direct_orders_turnaround_check"');
    expect(sql).toContain('"dental_lab_direct_orders_inquiryId_key"');
  });
});
