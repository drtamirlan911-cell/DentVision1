import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SUPPLIER_REGISTRATION_KINDS } from './supplierRegistration.js';

const routeSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/suppliers/suppliers.routes.ts'),
  'utf8',
);

describe('supplier self-service registration provisioning contract', () => {
  it('uses an advisory transaction lock and returns an existing membership idempotently', () => {
    expect(routeSource).toContain('pg_advisory_xact_lock(hashtext($1))');
    expect(routeSource).toContain("supplier: { name: { equals: input.name, mode: 'insensitive' } }");
    expect(routeSource).toContain("kind: 'existing' as const");
    expect(routeSource).toContain("registration.kind === 'existing'");
    expect(routeSource).not.toContain("return res.status(409).json({\n        ok: false,\n        error: 'Вы уже привязаны к этому поставщику.");
  });

  it('serializes registration by normalized BIN and refuses a second company with the same legal identity', () => {
    expect(routeSource).toContain('supplier-register-bin:${input.bin}');
    expect(routeSource).toContain("where: { userId, supplier: { bin: input.bin } }");
    expect(routeSource).toContain("where: { bin: input.bin }");
    expect(routeSource).toContain("kind: 'bin_conflict' as const");
    expect(routeSource).toContain("code: 'SUPPLIER_BIN_ALREADY_REGISTERED'");
    expect(routeSource).toContain("registration.kind === 'bin_conflict'");
  });

  it('creates supplier, owner membership, organization and audit entry in one transaction', () => {
    expect(routeSource).toContain('prisma.$transaction(async (tx) => {');
    expect(routeSource).toContain('members: { create: { userId, role: \'owner\' } }');
    expect(routeSource).toContain('tx.organization.upsert');
    expect(routeSource).toContain('SUPPLIER_SELF_REGISTRATION_CREATED');
  });

  it('does not treat a failed workspace sync as a failed or repeatable supplier creation', () => {
    expect(routeSource).toContain('SUPPLIER_CONTEXT_SYNC_PENDING');
    expect(routeSource).toContain('await syncPersonFromSupplierMember(registration.member.id, registration.supplier.id, userId)');
  });

  it('keeps starter products limited to newly-created pending supplier workspaces', () => {
    expect(routeSource).toContain("if (registration.kind === 'created')");
    expect(routeSource).toContain("status: 'pending'");
    expect(SUPPLIER_REGISTRATION_KINDS).toEqual([
      'MANUFACTURER', 'DISTRIBUTOR', 'SUPPLIER', 'BRAND_REPRESENTATIVE',
    ]);
  });
});
