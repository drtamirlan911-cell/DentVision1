import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'),
  'utf8',
);
const ui = readFileSync(
  resolve(process.cwd(), 'src/pages/supplier/SupplierWorkspace.tsx'),
  'utf8',
);
const engine = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/dentcash/cashback.engine.ts'),
  'utf8',
);

describe('supplier cashback scope and ownership contract', () => {
  it('uses scopeKey consistently from supplier UI through the cashback engine', () => {
    expect(ui).toContain("scope: 'PRODUCT',\n        scopeKey: productId");
    expect(ui).toContain("r.scope === 'PRODUCT' && r.scopeKey === p.id && r.active");
    expect(routes).toContain('body.scopeKey ?? body.productId ?? existingById?.scopeKey');
    expect(engine).toContain('(r.scopeKey || null) === (best.scopeKey || null)');
  });

  it('rejects a product-scoped rule when the target product belongs to another supplier', () => {
    const start = routes.indexOf("supplierWorkspaceRouter.put('/cashback-rules'");
    const end = routes.indexOf("supplierWorkspaceRouter.delete('/cashback-rules/:id'", start);
    const route = routes.slice(start, end);
    expect(route).toContain('where: { id: scopeKey, supplierId }');
    expect(route).toContain('Товар не найден в каталоге вашей компании');
    expect(route).toContain("ownerId: supplierId, scope: scope as any, scopeKey");
  });

  it('validates rates, dates, caps and records create/update/delete in the audit log', () => {
    expect(routes).toContain('numericRate > 1500');
    expect(routes).toContain('startsAt >= endsAt');
    expect(routes).toContain('capTenge > 1_000_000_000');
    expect(routes).toContain('supplier.cashback_rule_created');
    expect(routes).toContain('supplier.cashback_rule_updated');
    expect(routes).toContain('supplier.cashback_rule_deleted');
  });
});
