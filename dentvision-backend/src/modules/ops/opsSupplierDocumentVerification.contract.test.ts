import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const supplierOpsRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/ops/ops.suppliers.routes.ts'), 'utf8');
const opsHubRoutes = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/ops/ops.hub.routes.ts'), 'utf8');

describe('platform supplier document verification contract', () => {
  it('restricts document verification to the authenticated SUPERADMIN platform-ops router', () => {
    expect(supplierOpsRoutes).toContain('opsSuppliersRouter.use(authenticate)');
    expect(supplierOpsRoutes).toContain('opsSuppliersRouter.use(requirePlatformOps)');
    expect(supplierOpsRoutes).toContain('documents: { select: { verified: true } }');
    expect(supplierOpsRoutes).toContain("opsSuppliersRouter.patch('/:id/documents/:documentId/verification'");
  });

  it('requires a boolean review result and scopes document lookup to the requested supplier', () => {
    expect(supplierOpsRoutes).toContain("typeof verified !== 'boolean'");
    expect(supplierOpsRoutes).toContain('where: { id: documentId, supplierId }');
    expect(supplierOpsRoutes).toContain('FOR UPDATE');
    expect(opsHubRoutes).toContain('documentCount === 0');
    expect(supplierOpsRoutes).toContain("supplier.status !== 'documents_review'");
  });

  it('records both verification and un-verification in the audit log', () => {
    expect(supplierOpsRoutes).toContain("'supplier.document_verified'");
    expect(supplierOpsRoutes).toContain("'supplier.document_unverified'");
    expect(supplierOpsRoutes).toContain('await writeAuditLog');
  });

  it('blocks direct status promotion until every submitted supplier document is verified', () => {
    expect(supplierOpsRoutes).toContain("target === 'verified'");
    expect(supplierOpsRoutes).toContain('areSupplierDocumentsVerified(documents)');
    expect(supplierOpsRoutes).toContain('select: { verified: true, type: true, url: true }');
    expect(supplierOpsRoutes).toContain("'SUPPLIER_DOCUMENTS_NOT_VERIFIED'");
  });

  it('serializes status promotion and batch verification against document changes', () => {
    expect(supplierOpsRoutes).toContain('FOR UPDATE');
    expect(opsHubRoutes).toContain('FOR UPDATE');
    expect(opsHubRoutes).toContain('await tx.supplierDocument.findMany');
    expect(opsHubRoutes).toContain('select: { verified: true, type: true, url: true }');
  });

  it('makes the one-click queue skip suppliers with any unverified document', () => {
    expect(opsHubRoutes).toContain('areSupplierDocumentsVerified(documents)');
    expect(opsHubRoutes).toContain('skippedUnverified');
    expect(opsHubRoutes).toContain('FOR UPDATE');
  });
});
