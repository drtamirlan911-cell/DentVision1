import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'),
  'utf8',
);

describe('supplier payout route contract', () => {
  it('parses minor units without JavaScript number precision loss', () => {
    const start = source.indexOf("supplierWorkspaceRouter.post('/payouts'");
    const end = source.indexOf("supplierWorkspaceRouter.get('/analytics'", start);
    const route = source.slice(start, end);

    expect(route).toContain('parsePayoutAmountMinor(amountMinor)');
    expect(route).toContain('parseTengeToMinor(amount)');
    expect(route).not.toContain('BigInt(amountMinor)');
  });

  it('requires billing.manage rather than generic catalogue write permission', () => {
    const start = source.indexOf("supplierWorkspaceRouter.post('/payouts'");
    const end = source.indexOf("supplierWorkspaceRouter.get('/analytics'", start);
    const route = source.slice(start, end);
    expect(route).toContain('requireSupplierPayout');
    expect(route).not.toContain('requireSupplierWrite');
    expect(source).toContain("supplierWorkspaceRouter.get('/wallet', requireSupplierBillingRead");
  });

  it('creates the payout and its audit entry atomically for the active supplier', () => {
    const start = source.indexOf("supplierWorkspaceRouter.post('/payouts'");
    const end = source.indexOf("supplierWorkspaceRouter.get('/analytics'", start);
    const route = source.slice(start, end);

    expect(route).toContain('requireSupplierPayout');
    expect(route).not.toContain('requireSupplierWrite');
    expect(route).toContain("ownerType: 'SUPPLIER'");
    expect(route).toContain('ownerId: req.user!.supplierId!');
    expect(route).toContain('await prisma.$transaction');
    expect(route).toContain('await requestPayout(');
    expect(route).toContain("req.get('Idempotency-Key') || undefined");
    expect(route).toContain('await writeAuditLog(');
    expect(route).toContain('created.amount.toString()');
  });
});
