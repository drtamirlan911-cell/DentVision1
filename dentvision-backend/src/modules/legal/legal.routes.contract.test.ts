import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const legalRoutes = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/legal/legal.routes.ts'),
  'utf8',
);

const legalService = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/legal/legal.service.ts'),
  'utf8',
);

function routeBlock(startMarker: string, endMarker: string): string {
  const start = legalRoutes.indexOf(startMarker);
  const end = legalRoutes.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error(`Route markers not found: ${startMarker}`);
  return legalRoutes.slice(start, end);
}

describe('legal administration route contracts', () => {
  it('does not return 201 for incomplete or unsupported partner onboarding', () => {
    const route = routeBlock("router.post('/partners'", "router.get('/partners/:id'");
    expect(route).toContain('LEGAL_DOCUMENT_TYPES_UNSUPPORTED');
    expect(route).toContain('LEGAL_TEMPLATES_MISSING');
    expect(route).toContain('LEGAL_PACKAGE_INCOMPLETE');
    expect(route.indexOf('if (result.missingTypes.length)')).toBeLessThan(route.indexOf('res.status(201)'));
    expect(route.indexOf('if (!result.partner)')).toBeLessThan(route.indexOf('res.status(201)'));
  });

  it('creates a new immutable DRAFT version instead of editing an existing version', () => {
    const route = routeBlock("router.post('/templates/:id/versions'", "router.post('/templates/:id/publish'");
    expect(route).toContain('content.trim().length < 100');
    expect(route).toContain('content.length > 250_000');
    expect(route).toContain('prisma.$transaction');
    expect(route).toContain('currentVersion + 1');
    expect(route).toContain("status: 'DRAFT'");
    expect(route).toContain('legalTemplateVersion.create');
    expect(route).not.toContain('legalTemplateVersion.update');
  });

  it('appends a new DRAFT version through a transactional editor endpoint', () => {
    const route = routeBlock("router.post('/templates/:id/versions'", "router.post('/templates/:id/publish'");
    expect(route).toContain('content.trim().length < 100');
    expect(route).toContain('content.length > 250_000');
    expect(route).toContain('prisma.$transaction');
    expect(route).toContain('currentVersion + 1');
    expect(route).toContain("status: 'DRAFT'");
    expect(route).toContain('legalTemplateVersion.create');
    expect(route).not.toContain('legalTemplateVersion.update');
  });
  it('binds the published version to the template named in the URL', () => {
    const route = routeBlock("router.post('/templates/:id/publish'", "router.post('/templates/:id/archive'");
    expect(route).toContain('where: { id: versionId, templateId }');
    expect(route).toContain('LEGAL_TEMPLATE_NOT_APPROVED');
    expect(route).toContain('inspectLegalTemplateApproval(version.content)');
    expect(route).toContain('LEGAL_CONSENT_DOCUMENT_NOT_READY');
    expect(route).toContain('inspectLegalConsentDocument(version.content)');
    expect(route).toContain('unresolvedVariables: readiness.unresolvedVariables');
  });
  it('serializes document revision updates and invalidates stale EDS evidence', () => {
    const route = routeBlock("router.post('/documents/:id/version'", "router.get('/documents/:id/versions'");
    expect(route).toContain('prisma.$transaction');
    expect(route).toContain('FOR UPDATE');
    expect(route).toContain("orderBy: { version: 'desc' }");
    expect(route).toContain("status: 'DRAFT'");
    expect(route).toContain('approvedBy: null');
    expect(route).toContain("fromStatus: result.previousStatus");
    expect(route).toContain('ecpStatus: null');
    expect(route).toContain('ecpSignedAt: null');
    expect(route).toContain('ecpCertSerial: null');
    expect(route).toContain('ecpProvider: null');
    expect(route).toContain('ecpSignature: null');
    expect(route).toContain('ecpVerificationStatus: null');
    expect(route).toContain('ecpVerifiedAt: null');
    expect(route).toContain('ecpCertificateFingerprint: null');
    expect(route).toContain('ecpSignedPayloadHash: null');
  });

  it('records lifecycle transitions in audit history without creating false content revisions', () => {
    const start = legalService.indexOf('export async function changeDocumentStatus(');
    const end = legalService.indexOf('export const DOCUMENTS_PER_TYPE', start);
    const transition = legalService.slice(start, end);

    expect(transition).toContain('prisma.$transaction');
    expect(transition).toContain('FOR UPDATE');
    expect(transition).toContain('writeAuditLog');
    expect(transition).not.toContain('legalDocumentVersion.create');
    expect(transition).toContain('contentRevision: doc.version');
  });

  it('audits legal template creation, editing, publication and archival atomically', () => {
    const create = routeBlock("router.post('/templates',", "router.get('/templates/:id'");
    const update = routeBlock("router.put('/templates/:id',", "/**");
    const version = routeBlock("router.post('/templates/:id/versions'", "router.post('/templates/:id/publish'");
    const publish = routeBlock("router.post('/templates/:id/publish'", "router.post('/templates/:id/archive'");
    const archive = routeBlock("router.post('/templates/:id/archive'", "router.get('/blocks'");

    for (const route of [create, update, version, publish, archive]) {
      expect(route).toContain('auditFromReq(req');
      expect(route).toContain('legal_template');
    }
    for (const route of [update, version, publish, archive]) {
      expect(route).toContain('prisma.$transaction');
      expect(route).toContain('FOR UPDATE');
    }
    expect(update).toContain('latestVersion?.content ||');
    expect(update).toContain("status: 'DRAFT'");
    expect(publish).toContain("action: 'legal.template_version_published'");
    expect(publish).toContain("version.createdBy === uid(req)");
    expect(publish).toContain("action: 'legal.template_publication_blocked'");
    expect(publish).toContain("code: 'LEGAL_SECOND_PERSON_REVIEW_REQUIRED'");
    expect(archive).toContain("action: 'legal.template_archived'");
  });

  it('audits reusable legal block creation, updates and archival with content hashes', () => {
    const create = routeBlock("router.post('/blocks',", "router.put('/blocks/:id'");
    const update = routeBlock("router.put('/blocks/:id',", "router.delete('/blocks/:id'");
    const archive = routeBlock("router.delete('/blocks/:id'", "router.get('/partners'");

    expect(create).toContain('prisma.$transaction');
    expect(create).toContain("action: 'legal.block_created'");
    expect(create).toContain('contentSha256: hashLegalContent(content)');
    expect(update).toContain('prisma.$transaction');
    expect(update).toContain('FOR UPDATE');
    expect(update).toContain("action: 'legal.block_updated'");
    expect(update).toContain('fromContentSha256: hashLegalContent(existing.content)');
    expect(update).toContain('toContentSha256: hashLegalContent(block.content)');
    expect(archive).toContain('prisma.$transaction');
    expect(archive).toContain('FOR UPDATE');
    expect(archive).toContain("action: 'legal.block_archived'");
    expect(archive).toContain('contentSha256: hashLegalContent(existing.content)');
  });

});
