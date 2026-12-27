import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('public legal document delivery contract', () => {
  const publicRoutes = read('dentvision-backend/src/modules/public/public.routes.ts');
  const consentService = read('dentvision-backend/src/modules/compliance/consentDocuments.service.ts');
  const complianceService = read('dentvision-backend/src/modules/compliance/compliance.service.ts');
  const complianceRoutes = read('dentvision-backend/src/modules/compliance/compliance.routes.ts');
  const layout = read('src/pages/legal-public/LegalDocLayout.tsx');

  it('serves only published, approval-marked, complete legal text', () => {
    expect(publicRoutes).toContain("publicRouter.get('/legal-documents/:type'");
    expect(publicRoutes).toContain('getCurrentConsentDocument(type, requestedVersion)');
    expect(consentService).toContain("status !== 'PUBLISHED'");
    expect(consentService).toContain("reviewRequired !== 'false'");
    expect(consentService).toContain('LEGAL_DOCUMENT_VARIABLES_UNRESOLVED');
    expect(consentService).toContain('createHash(\'sha256\')');
  });

  it('uses the same live version and hash for click-wrap acceptance', () => {
    expect(complianceService).toContain('getEffectiveConsentCatalog()');
    expect(complianceService).toContain('getConsentCatalogItem(type)');
    expect(complianceRoutes).toContain('await getConsentCatalogItem(type)');
    expect(complianceRoutes).toContain('getConsentAuditEvidence(req.user!.id, type, consent.version, accepted)');
  });

  it('serves the exact version requested by the patient link, including archived historical revisions', () => {
    expect(publicRoutes).toContain("typeof req.query.version === 'string' ? req.query.version : undefined");
    expect(consentService).toContain('getCurrentConsentDocument(type: string, requestedVersion?: string)');
    expect(consentService).toContain("status: { in: ['PUBLISHED', 'ARCHIVED'] }");
    expect(consentService).toContain('requestedVersion !== version');
    expect(layout).toContain("new URLSearchParams(window.location.search).get('version')");
    expect(layout).toContain('getPublishedLegalConsentDocument(consentType, requestedVersion)');
  });

  it('renders the returned document as safe text rather than interpreting raw HTML', () => {
    expect(layout).toContain('getPublishedLegalConsentDocument(consentType, requestedVersion)');
    expect(layout).toContain('renderLegalMarkdown(publishedDocument.content)');
    expect(layout).not.toContain('dangerouslySetInnerHTML');
    expect(layout).toContain('Предварительная редакция — не утверждена.');
  });
  it('keeps legacy privacy and terms endpoints on the same published legal registry', () => {
    expect(publicRoutes).toContain("servePublishedLegalText('privacy_policy', res, typeof req.query.version === 'string' ? req.query.version : undefined)");
    expect(publicRoutes).toContain("servePublishedLegalText('terms_of_service', res, typeof req.query.version === 'string' ? req.query.version : undefined)");
    expect(publicRoutes).not.toContain('const PRIVACY_POLICY =');
    expect(publicRoutes).not.toContain('const TERMS_OF_SERVICE =');
    expect(publicRoutes).toContain("code: 'LEGAL_DOCUMENT_NOT_PUBLISHED'");
  });

});
