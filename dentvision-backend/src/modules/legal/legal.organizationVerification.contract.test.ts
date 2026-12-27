import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('organization legal verification release contract', () => {
  it('rejects a package when any required template type is missing', () => {
    const route = read('dentvision-backend/src/modules/organizations/organizations.routes.ts');
    const start = route.indexOf("organizationsRouter.post('/me/verification'");
    const end = route.indexOf('organizationsRouter.post(', start + 1);
    const block = route.slice(start, end > start ? end : undefined);
    expect(block).toContain('getLegalPartnerForContext(req.user!.id, id)');
    expect(block).toContain('String(legal.partnerId) !== canonicalPartner.id');
    expect(block).toContain("code: 'LEGAL_PARTNER_CONTEXT_MISMATCH'");
    expect(block).toContain('requiredLegalDocumentTypes(partner.type)');
    expect(block).toContain('missingTypes');
    expect(block).toContain("code: 'LEGAL_DOCUMENTS_MISSING'");
    expect(block).toContain('const requiredDocs = expectedTypes.map');
    expect(block).toContain('requiredDocs.filter((document) => !hasVerifiedKazakhstanEds(document))');
  });

  it('does not map unsupported employer/partner workspaces to a clinic agreement', () => {
    const route = read('dentvision-backend/src/modules/organizations/organizations.routes.ts');
    const start = route.indexOf("organizationsRouter.post('/me/legal'");
    const end = route.indexOf("organizationsRouter.post('/me/verification'", start);
    const block = route.slice(start, end);
    expect(block).toContain('legalTypeByOrganization');
    expect(block).toContain("code: 'LEGAL_ORGANIZATION_TYPE_UNSUPPORTED'");
    expect(block).not.toContain(": 'CORPORATE';");
  });

  it('uses the same required document matrix for the general legal execution guard', () => {
    const trust = read('dentvision-backend/src/modules/legal/legal.trust.service.ts');
    expect(trust).toContain('requiredLegalDocumentTypes(fullPartner.type)');
    expect(trust).toContain("reason: 'LEGAL_DOCUMENT_TYPES_UNSUPPORTED'");
    expect(trust).toContain("reason: 'LEGAL_DOCUMENTS_MISSING'");
  });
  it('requires the complete partner document matrix and verified Kazakhstan EDS before platform approval', () => {
    const route = read('dentvision-backend/src/modules/organizations/organizations.routes.ts');
    const start = route.indexOf("organizationsRouter.post('/:id/verification'");
    const end = route.indexOf("organizationsRouter.get('/',", start);
    const block = route.slice(start, end);

    expect(block).toContain('requiredLegalDocumentTypes(partner.type)');
    expect(block).toContain('const missingTypes = expectedTypes.filter');
    expect(block).toContain('requiredDocuments.filter((document) => !hasVerifiedKazakhstanEds(document))');
    expect(block).toContain("code: 'KAZAKHSTAN_EDS_REQUIRED'");
    expect(block).not.toContain("partner.documents.every((d) => String(d.status) === 'PUBLISHED')");
  });

});