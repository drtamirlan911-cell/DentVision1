import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'),
  'utf8',
);

describe('supplier promotion transaction contract', () => {
  const start = source.indexOf("supplierWorkspaceRouter.post('/promotions'");
  const end = source.indexOf("supplierWorkspaceRouter.get('/cashback-rules'", start);
  const route = source.slice(start, end);
  const transactionStart = route.indexOf('prisma.$transaction(async (tx) => {');
  const auditIndex = route.indexOf("action: 'SUPPLIER_PROMOTION_CREATED'");
  const transactionEnd = route.indexOf('\n    });', transactionStart);

  it('rechecks the active target product after taking the per-supplier promotion lock', () => {
    const lockIndex = route.indexOf('supplier-promotions:');
    const productLookup = route.indexOf('tx.product.findFirst');
    expect(lockIndex).toBeGreaterThanOrEqual(0);
    expect(productLookup).toBeGreaterThan(lockIndex);
    expect(route.slice(productLookup, productLookup + 300)).toContain('supplierId, isActive: true');
    expect(route).toContain("if (!product) return null");
  });

  it('writes promotion audit in the same transaction as promotion and cashback replacement', () => {
    expect(transactionStart).toBeGreaterThanOrEqual(0);
    expect(auditIndex).toBeGreaterThan(transactionStart);
    expect(auditIndex).toBeLessThan(transactionEnd);
    expect(route.slice(auditIndex, transactionEnd)).toContain('}, tx);');
    expect(route).not.toContain(".catch(() => {})");
  });

  it('accepts up to two decimal places and keeps cashback basis points exact', () => {
    expect(route).toContain("const cashbackInput = body.cashbackPercent == null ? '10' : String(body.cashbackPercent).trim()");
    expect(route).toContain('cashbackPercent * 100');
    expect(route).toContain('cashbackRateBps');
    expect(route).toContain('от 0 до 15% с точностью до двух знаков');
  });
});
