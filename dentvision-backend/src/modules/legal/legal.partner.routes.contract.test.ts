import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

const legalRoutes = read('dentvision-backend/src/modules/legal/legal.partner.routes.ts');
const organizationRoutes = read('dentvision-backend/src/modules/organizations/organizations.routes.ts');
const trustService = read('dentvision-backend/src/modules/legal/legal.trust.service.ts');

function routeBlock(source: string, route: string, nextRoute: string): string {
  const start = source.indexOf(route);
  const end = source.indexOf(nextRoute, start + route.length);
  if (start < 0 || end < 0) throw new Error('Route source block not found: ' + route);
  return source.slice(start, end);
}

describe('legal partner workflow security contracts', () => {
  it('keeps legal document listing owner-scoped and read-only', () => {
    const block = routeBlock(
      legalRoutes,
      "router.get('/documents', async (req: any, res, next) => {",
      "router.post('/documents/regenerate'",
    );
    expect(block).toContain('requireLegalOwner(req, res)');
    expect(block).toContain('prisma.legalDocument.findMany');
    expect(block).not.toContain('prisma.legalDocument.update');
    expect(block).not.toContain('prisma.legalDocumentVersion.create');
  });

  it('creates fresh legal draft documents without mutating existing signed snapshots', () => {
    const regenerate = routeBlock(
      legalRoutes,
      "router.post('/documents/regenerate'",
      "router.get('/documents/:id'",
    );
    const profileUpdate = routeBlock(
      legalRoutes,
      "router.put('/partner'",
      "router.get('/invoices'",
    );
    const service = read('dentvision-backend/src/modules/legal/legal.service.ts');
    const helperStart = service.indexOf('export async function createDraftDocumentsForPartner');
    const helperEnd = service.indexOf('export async function onboardPartner', helperStart);
    const helper = service.slice(helperStart, helperEnd);

    expect(regenerate).toContain('createDraftDocumentsForPartner(partner, req.user.id)');
    expect(regenerate).not.toContain('prisma.legalDocument.update');
    expect(regenerate).not.toContain('prisma.legalDocumentVersion.create');
    expect(profileUpdate).toContain('normalizeKazakhstanLegalIdentifiers');
    expect(profileUpdate).toContain('createDraftDocumentsForPartner(partner, req.user.id)');
    expect(helper).toContain('requiredLegalDocumentTypes(partner.type)');
    expect(helper).toContain('missingTypes');
    expect(helper).toContain('inspectLegalTemplateApproval(published.content).ready');
    expect(helper).toContain('createDocumentFromTemplate');
    expect(helper).not.toContain('prisma.legalDocument.update');
    expect(helper).not.toContain('prisma.legalDocumentVersion.update');
  });

  it('refuses partner onboarding until every required template has a published version', () => {
    const onboard = routeBlock(
      legalRoutes,
      "router.post('/onboard'",
      "router.use(async (req: any, res, next) => {",
    );
    const service = read('dentvision-backend/src/modules/legal/legal.service.ts');
    const start = service.indexOf('export async function onboardPartner');
    const end = service.length;
    const onboardingService = service.slice(start, end);
    expect(onboard).toContain('LEGAL_TEMPLATES_MISSING');
    expect(onboard).toContain('missingTypes');
    expect(onboardingService).toContain('versions: { some: { status: \'PUBLISHED\' } }');
    expect(onboardingService).toContain('inspectLegalTemplateApproval(published.content).ready');
    expect(onboardingService).toContain('if (missingTypes.length)');
    expect(onboardingService.indexOf('if (missingTypes.length)')).toBeLessThan(
      onboardingService.indexOf('prisma.legalPartner.create'),
    );
    expect(onboardingService).not.toContain('if (template) {');
  });

  it('completes only missing contract types for existing organizations', () => {
    expect(trustService).toContain('createDraftDocumentsForPartner(\n      partnerForDocuments,\n      input.userId,\n      detailsChanged ? {} : { onlyMissing: true },\n    )');
    const service = read('dentvision-backend/src/modules/legal/legal.service.ts');
    const helperStart = service.indexOf('export async function createDraftDocumentsForPartner');
    const helperEnd = service.indexOf('export async function onboardPartner', helperStart);
    const helper = service.slice(helperStart, helperEnd);
    expect(helper).toContain('if (options.onlyMissing)');
    expect(helper).toContain('existingTypes');
    expect(helper).toContain('requiredTypes.filter((requiredType) => !existingTypes.has(requiredType))');
  });

  it('does not update organisation verification status when legal templates are missing', () => {
    const block = routeBlock(
      organizationRoutes,
      "organizationsRouter.post('/me/legal'",
      "organizationsRouter.post('/me/verification'",
    );
    expect(block).toContain('normalizeKazakhstanLegalIdentifiers');
    expect(block).toContain('LEGAL_TEMPLATES_MISSING');
    expect(block).toContain('if (!pkg.partner)');
    expect(block.indexOf('if (pkg.missingTypes.length)')).toBeLessThan(block.indexOf('prisma.organization.update'));
    expect(block).toContain('createdDocuments: pkg.createdDocuments || []');
    expect(block).not.toContain('req.user!.firstName} ${req.user!.lastName');
  });

  it('records an in-platform acknowledgement without claiming EDS or executing the contract', () => {
    const block = routeBlock(
      legalRoutes,
      "router.post('/documents/:id/sign', async (req: any, res, next) => {",
      "router.get('/partner'",
    );
    expect(block).toContain('OWNER_ACKNOWLEDGEMENT_EDS_PENDING');
    expect(block).toContain('DENTVISION_ACKNOWLEDGEMENT_ONLY');
    expect(block).toContain('PENDING_INTEGRATION');
    expect(block).toContain('res.status(202)');
    expect(block).not.toContain("ecpStatus: 'signed'");
    expect(block).not.toContain("status: 'PUBLISHED'");
  });

  it.each([
    ["router.get('/documents/:id'", "router.post('/documents/:id/sign'"],
    ["router.get('/partner'", "router.put('/partner'"],
    ["router.get('/invoices'", "router.get('/documents/:id/export'"],
    ["router.get('/documents/:id/export'", "router.get('/history'"],
    ["router.get('/history'", 'export { router as legalPartnerRouter }'],
  ])('requires organisation legal-owner authority for protected reads', (start, end) => {
    const block = routeBlock(legalRoutes, start, end);
    expect(block).toContain('requireLegalOwner(req, res)');
  });

  it('does not let the organization verification endpoint treat click-wrap as Kazakhstan EDS', () => {
    expect(organizationRoutes).toContain('hasVerifiedKazakhstanEds(document)');
    expect(organizationRoutes).toContain('KAZAKHSTAN_EDS_REQUIRED');
    expect(trustService).toContain("provider === 'ncalayer' || provider === 'egov'");
    expect(trustService).toContain('ecpCertSerial');
    expect(trustService).toContain('ecpSignature');
  });
});
