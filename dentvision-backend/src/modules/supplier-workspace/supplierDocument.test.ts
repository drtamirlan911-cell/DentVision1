import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSupplierDocumentInput } from './supplierDocument.js';

const routeSource = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/supplier-workspace/workspace.routes.ts'), 'utf8');
const workspaceSource = readFileSync(resolve(process.cwd(), 'src/pages/supplier/SupplierWorkspace.tsx'), 'utf8');

describe('supplier document input', () => {
  it('accepts a supported document type and canonical HTTPS URL', () => {
    expect(parseSupplierDocumentInput({
      type: 'registration_certificate',
      url: 'https://files.example.kz/company/registration.pdf',
    })).toEqual({
      ok: true,
      data: {
        type: 'registration_certificate',
        url: 'https://files.example.kz/company/registration.pdf',
      },
    });
  });

  it.each([
    [null],
    ['https://files.example.kz/document.pdf'],
    [{ type: 'unknown', url: 'https://files.example.kz/document.pdf' }],
    [{ type: 'license', url: 'http://files.example.kz/document.pdf' }],
    [{ type: 'license', url: 'javascript:alert(1)' }],
    [{ type: 'license', url: 'https://user:pass@files.example.kz/document.pdf' }],
    [{ type: 'license', url: 'https://localhost/document.pdf' }],
    [{ type: 'license', url: 'https://192.168.1.10/document.pdf' }],
    [{ type: 'license', url: 'https://[::1]/document.pdf' }],
    [{ type: 'license', url: 'https://files.internal/document.pdf' }],
    [{ type: 'license', url: 'https://files.example.kz' }],
    [{ type: 'license', url: 'https://files.example.kz/' + 'a'.repeat(2050) }],
  ])('rejects unsupported or unsafe payload %j', (payload) => {
    expect(parseSupplierDocumentInput(payload).ok).toBe(false);
  });
});

describe('supplier document route authorization and ownership', () => {
  it('requires an active supplier membership and owner/manager permission for list, add and delete', () => {
    expect(routeSource).toContain('supplierWorkspaceRouter.use(requireSupplierContext)');
    expect(routeSource).toContain("supplierWorkspaceRouter.get('/documents', requireSupplierWrite");
    expect(routeSource).toContain("supplierWorkspaceRouter.post('/documents', requireSupplierWrite");
    expect(routeSource).toContain("supplierWorkspaceRouter.delete('/documents/:documentId', requireSupplierWrite");
  });

  it('never returns document URLs via the shared supplier profile endpoint', () => {
    const meRoute = routeSource.slice(
      routeSource.indexOf("supplierWorkspaceRouter.get('/me'"),
      routeSource.indexOf("supplierWorkspaceRouter.patch('/me'"),
    );
    expect(meRoute).not.toContain('documents: true');
    expect(meRoute).not.toContain('include: { documents:');
  });

  it('scopes every document read and removal to the active supplier context', () => {
    const listRoute = routeSource.slice(
      routeSource.indexOf("supplierWorkspaceRouter.get('/documents'"),
      routeSource.indexOf("supplierWorkspaceRouter.post('/documents'"),
    );
    const deleteRoute = routeSource.slice(
      routeSource.indexOf("supplierWorkspaceRouter.delete('/documents/:documentId'"),
      routeSource.indexOf("supplierWorkspaceRouter.get('/dashboard'"),
    );
    expect(listRoute).toContain('where: { supplierId: req.user!.supplierId! }');
    expect(deleteRoute).toContain('where: { id: documentId, supplierId }');
    expect(deleteRoute).toContain('where: { id: document.id, supplierId }');
  });

  it('audits document creation and removal without copying the URL into the audit trail', () => {
    expect(routeSource).toContain("action: 'supplier.document_added'");
    expect(routeSource).toContain("action: 'supplier.document_removed'");
    expect(routeSource).toContain("details: { supplierId, type: created.type }");
    expect(routeSource).toContain("details: { supplierId, type: document.type }");
  });

  it('renders the document registry only for users who can write in the supplier workspace', () => {
    expect(workspaceSource).toContain("api.supplierWs.documents(token)");
    expect(workspaceSource).toContain("api.supplierWs.addDocument(token");
    expect(workspaceSource).toContain("api.supplierWs.deleteDocument(token");
    expect(workspaceSource).toContain('Реестр документов доступен владельцу и управляющему компании.');
    expect(workspaceSource).toContain('rel="noopener noreferrer"');
  });
});


describe('supplier profile legal-identity lock contract', () => {
  it('locks supplier identity fields when review is no longer pending', () => {
    const profileRoute = routeSource.slice(
      routeSource.indexOf("supplierWorkspaceRouter.patch('/me'"),
      routeSource.indexOf("// Supplier legal/compliance documents"),
    );
    expect(profileRoute).toContain('getChangedSupplierIdentityFields(current, b)');
    expect(profileRoute).toContain("current.status !== 'pending'");
    expect(profileRoute).toContain("'SUPPLIER_LEGAL_IDENTITY_LOCKED'");
    expect(profileRoute).toContain('FOR UPDATE');
  });
});
