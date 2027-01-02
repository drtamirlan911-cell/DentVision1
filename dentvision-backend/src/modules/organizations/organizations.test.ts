import { describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';

// Mock prisma
vi.mock('../../lib/prisma.js', () => ({
  default: {
    organization: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    academy: { findUnique: vi.fn() },
    person: { findFirst: vi.fn() },
    personRole: { findFirst: vi.fn() },
    supplierMember: { findUnique: vi.fn() },
  },
}));

import prisma from '../../lib/prisma.js';
import { hasOrganizationLegalOwnerAuthority, organizationLegalOwnerRoleKeys } from '../../lib/organizationLegalAccess.js';

describe('Organization model', () => {
  it('has required fields', () => {
    const org = {
      id: 'test-id',
      name: 'Test Clinic',
      type: 'CLINIC',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    expect(org.name).toBeTruthy();
    expect(org.type).toBeTruthy();
  });

  it('supports all org types', () => {
    const types = ['CLINIC', 'ACADEMY', 'LABORATORY', 'DIAGNOSTIC_CENTER', 'SUPPLIER_COMPANY', 'EMPLOYER', 'PARTNER'];
    for (const t of types) {
      const org = { name: 'Test', type: t };
      expect(types).toContain(org.type);
    }
  });

  it('links back to original table via originalType/originalId', () => {
    const org = {
      id: 'org-1',
      originalType: 'Clinic',
      originalId: 'clinic-1',
    };
    expect(org.originalType).toBe('Clinic');
    expect(org.originalId).toBe('clinic-1');
  });

  it('stores type-specific settings in JSON field', () => {
    const org = {
      id: 'org-2',
      type: 'CLINIC',
      settings: { plan: 'PRO', features: ['ai', 'analytics'] },
    };
    expect(org.settings.plan).toBe('PRO');
    expect(org.settings.features).toContain('ai');
  });
});

describe('Academy owner onboarding contract', () => {
  it('routes self-service Academy owners to their own workspace with a narrow IAM role', async () => {
    const fs = await import('node:fs/promises');
    const organizationRoutes = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const academyRoutes = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/academy/academy.routes.ts'),
      'utf8',
    );
    const seed = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/prisma/seed-permissions.ts'),
      'utf8',
    );
    expect(organizationRoutes).toContain("academy: { orgType: 'ACADEMY', nextPath: '/academy/workspace' }");
    expect(organizationRoutes).toContain("case 'academy': return 'academy_owner'");
    expect(academyRoutes).toContain("where: { key: 'academy_owner' }");
    expect(seed).toContain("key: 'academy_owner'");
    expect(seed).toContain("permissionKeys: ['academy.read']");
  });
});

describe('canonical partner organization identity', () => {
  it('persists the Organization id returned by Diagnostic/Laboratory upsert', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );

    const diagnosticBlock = source.slice(
      source.indexOf("type === 'diagnostic_center'"),
      source.indexOf("} else if (type === 'dental_lab' || type === 'medical_lab')"),
    );
    const laboratoryBlock = source.slice(
      source.indexOf("} else if (type === 'dental_lab' || type === 'medical_lab')"),
      source.indexOf("} else if (type === 'supplier')"),
    );

    expect(diagnosticBlock).toContain('const canonicalOrganization = await tx.organization.upsert');
    expect(diagnosticBlock).toContain('organizationId = canonicalOrganization.id');
    expect(laboratoryBlock).toContain('const canonicalOrganization = await tx.organization.upsert');
    expect(laboratoryBlock).toContain('organizationId = canonicalOrganization.id');
  });
});

describe('organization branch physical schema contract', () => {
  it('uses the mapped snake_case audit columns in raw Branch SQL', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );

    const branchInsertStart = source.indexOf('INSERT INTO "branches"');
    const branchControlStart = source.indexOf('SELECT "id","code","name","city","address","phone","active","isDefault" AS is_default');
    expect(branchInsertStart).toBeGreaterThan(-1);
    expect(branchControlStart).toBeGreaterThan(branchInsertStart);

    const branchInsert = source.slice(branchInsertStart, branchControlStart);
    const branchControl = source.slice(branchControlStart, source.indexOf('return res.json({ ok: true, data: { organization: org, person, branches }', branchControlStart));

    expect(branchInsert).toContain('"created_at"');
    expect(branchInsert).toContain('"updated_at"');
    expect(branchInsert).not.toContain('"createdAt"');
    expect(branchInsert).not.toContain('"updatedAt"');

    expect(branchControl).toContain('ORDER BY "isDefault" DESC, "created_at" ASC');
    expect(branchControl).not.toContain('ORDER BY "isDefault" DESC, "createdAt" ASC');
  });
});

describe('partner organization profile write access', () => {
  it('requires the legal owner authority check before changing diagnostic-centre or laboratory identity', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const profileStart = source.indexOf("organizationsRouter.patch('/me'");
    const profileEnd = source.indexOf("organizationsRouter.post('/me/legal'", profileStart);
    const profileRoute = source.slice(profileStart, profileEnd);

    expect(profileStart).toBeGreaterThan(-1);
    expect(profileRoute).toContain("['DIAGNOSTIC_CENTER', 'LABORATORY'].includes(String(current.type || '').toUpperCase())");
    expect(profileRoute).toContain('hasOrganizationLegalOwnerAuthority(req.user!.id, current.id, current.type)');
    expect(profileRoute).toContain('ORGANIZATION_LEGAL_OWNER_REQUIRED');
    expect(profileRoute.indexOf('hasOrganizationLegalOwnerAuthority')).toBeLessThan(profileRoute.indexOf('prisma.$transaction'));
    expect(profileRoute).toContain("current.originalType !== 'DiagnosticCenter'");
    expect(profileRoute).toContain("tx.diagnosticCenter.update({");
    expect(profileRoute).toContain("current.originalType !== 'Laboratory'");
    expect(profileRoute).toContain("tx.laboratory.update({");
    expect(profileRoute).toContain("data: { name: data.name, address: data.address, phone: data.phone, email: data.email }");
  });
});

describe('organization legal-signature authority', () => {
  it('grants legal owner authority only to the scoped founding-owner role for each organization type', () => {
    expect(organizationLegalOwnerRoleKeys('EMPLOYER')).toEqual(['employer_owner']);
    expect(organizationLegalOwnerRoleKeys('CLINIC')).toEqual(['owner', 'org_owner']);
    expect(organizationLegalOwnerRoleKeys('DIAGNOSTIC_CENTER')).toEqual(['diagnostic_owner']);
    expect(organizationLegalOwnerRoleKeys('LABORATORY')).toEqual(['medical_lab_owner', 'dental_lab_owner']);
    expect(organizationLegalOwnerRoleKeys('SUPPLIER_COMPANY')).toEqual([]);
    expect(organizationLegalOwnerRoleKeys('ACADEMY')).toEqual([]);
    expect(organizationLegalOwnerRoleKeys('UNKNOWN')).toEqual([]);
    expect(organizationLegalOwnerRoleKeys('EMPLOYER')).not.toContain('employer_recruiter');
    expect(organizationLegalOwnerRoleKeys('EMPLOYER')).not.toContain('employer_viewer');
  });

  it('grants supplier legal authority only to SupplierMember owners, not every seller', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      originalType: 'Supplier',
      originalId: 'supplier-1',
    } as any);
    vi.mocked(prisma.supplierMember.findUnique).mockResolvedValue({ role: 'owner' } as any);
    vi.mocked(prisma.person.findFirst).mockResolvedValue({ id: 'person-1' } as any);
    vi.mocked(prisma.personRole.findFirst).mockResolvedValue({ id: 'role-1' } as any);

    expect(await hasOrganizationLegalOwnerAuthority('owner-1', 'org-1', 'SUPPLIER_COMPANY')).toBe(true);
    vi.mocked(prisma.supplierMember.findUnique).mockResolvedValue({ role: 'manager' } as any);
    expect(await hasOrganizationLegalOwnerAuthority('manager-2', 'org-1', 'SUPPLIER_COMPANY')).toBe(false);
  });

  it('grants Academy legal authority only to the recorded Academy owner, not every lecturer', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      originalType: 'Academy',
      originalId: 'academy-1',
    } as any);
    vi.mocked(prisma.academy.findUnique).mockResolvedValue({ ownerId: 'owner-1' } as any);
    vi.mocked(prisma.person.findFirst).mockResolvedValue({ id: 'person-1' } as any);
    vi.mocked(prisma.personRole.findFirst).mockResolvedValue({ id: 'role-1' } as any);

    expect(await hasOrganizationLegalOwnerAuthority('owner-1', 'org-1', 'ACADEMY')).toBe(true);
    expect(await hasOrganizationLegalOwnerAuthority('lecturer-2', 'org-1', 'ACADEMY')).toBe(false);
  });

  it('uses the same owner-authority contract for organization archival', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const archiveStart = source.indexOf("organizationsRouter.delete('/:id'");
    const archiveEnd = source.indexOf('organizationsRouter.use(requireSuperadmin)', archiveStart);
    const archiveRoute = source.slice(archiveStart, archiveEnd);
    expect(archiveRoute).toContain('hasOrganizationLegalOwnerAuthority(req.user!.id, org.id, org.type)');
    expect(archiveRoute).not.toContain('archiveOwnerRoles');
  });

  it('requires the owner-authority check before legal package creation and owner signature', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const legalStart = source.indexOf("organizationsRouter.post('/me/legal'");
    const verifyStart = source.indexOf("organizationsRouter.post('/me/verification'");
    const verifyEnd = source.indexOf('// Soft-archive only', verifyStart);
    const legalRoute = source.slice(legalStart, verifyStart);
    const verifyRoute = source.slice(verifyStart, verifyEnd);
    expect(legalRoute).toContain('hasOrganizationLegalOwnerAuthority(req.user!.id, org.id, org.type)');
    expect(verifyRoute).toContain('hasOrganizationLegalOwnerAuthority(req.user!.id, org.id, org.type)');
    expect(legalRoute).toContain('ORGANIZATION_LEGAL_OWNER_REQUIRED');
    expect(verifyRoute).toContain('ORGANIZATION_LEGAL_OWNER_REQUIRED');

    const partnerSource = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/legal/legal.partner.routes.ts'),
      'utf8',
    );
    const ownerGuardStart = partnerSource.indexOf('async function requireLegalOwner');
    const ownerGuard = partnerSource.slice(ownerGuardStart, partnerSource.indexOf('async function resolveRequestPartner', ownerGuardStart));
    expect(ownerGuard).toContain('hasOrganizationLegalOwnerAuthority');
    expect(ownerGuard).toContain('ORGANIZATION_LEGAL_OWNER_REQUIRED');
    for (const routeStart of [
      "router.post('/documents/regenerate'",
      "router.post('/documents/:id/sign'",
      "router.put('/partner'",
    ]) {
      const start = partnerSource.indexOf(routeStart);
      expect(start, routeStart).toBeGreaterThanOrEqual(0);
      const routeText = partnerSource.slice(start, start + 1800);
      expect(routeText).toContain('requireLegalOwner(req, res)');
    }
    const onboardStart = partnerSource.indexOf("router.post('/onboard'");
    const onboardRoute = partnerSource.slice(onboardStart, onboardStart + 2600);
    expect(onboardRoute).toContain('hasOrganizationLegalOwnerAuthority');
    expect(onboardRoute).toContain('ORGANIZATION_LEGAL_OWNER_REQUIRED');
  });
});

describe('organization verification queue lifecycle', () => {
  it('keeps owner-signed organizations visible for platform countersignature', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const queueStart = source.indexOf("organizationsRouter.get('/verification/queue'");
    const queueEnd = source.indexOf("organizationsRouter.post('/:id/verification'", queueStart);
    const queueRoute = source.slice(queueStart, queueEnd);
    expect(queueStart).toBeGreaterThan(-1);
    expect(queueRoute).toContain("['SUBMITTED', 'OWNER_SIGNED', 'PENDING']");
    expect(queueRoute).toContain("String(settings.verification || 'PENDING').toUpperCase()");
    const approvalStart = queueEnd;
    const approvalEnd = source.indexOf('organizationsRouter.get(', approvalStart);
    const approvalRoute = source.slice(approvalStart, approvalEnd);
    expect(approvalRoute).toContain("legal.ownerSigned !== true");
    expect(approvalRoute).toContain("platformSigned: true");
  });
});

describe('organization control-center authorization', () => {
  it('requires an explicit organization-scoped PersonRole', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const helperStart = source.indexOf('async function currentOrganizationPerson');
    const helperEnd = source.indexOf('\n}\n\nfunction setAuthCookies', helperStart);
    const helper = source.slice(helperStart, helperEnd);

    expect(helper).toContain('personRoles: {');
    expect(helper).toContain("scopeType: 'organization'");
    expect(helper).toContain("scopeId: organizationId");
  });
});


describe('organization soft archive and trial contracts', () => {
  it('archives only the canonical Organization and never deletes linked clinical records', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const archiveStart = source.indexOf("organizationsRouter.delete('/:id'");
    const archiveEnd = source.indexOf('organizationsRouter.use(requireSuperadmin)', archiveStart);
    const archiveRoute = source.slice(archiveStart, archiveEnd);

    expect(archiveRoute).toContain('archivedAt');
    expect(archiveRoute).toContain("lifecycle: 'ARCHIVED'");
    expect(archiveRoute).toContain("action: 'organization.archived'");
    expect(archiveRoute).toContain('retained: true');
    expect(archiveRoute).not.toContain('prisma.clinic.update');
    expect(archiveRoute).not.toContain('prisma.clinic.delete');
    expect(archiveRoute).not.toContain('prisma.patient.delete');
  });

  it('starts a finite Enterprise trial for self-service clinic organizations', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const clinicBlockStart = source.indexOf("if (type === 'clinic')");
    const clinicBlockEnd = source.indexOf("} else if (type === 'diagnostic_center')", clinicBlockStart);
    const clinicBlock = source.slice(clinicBlockStart, clinicBlockEnd);

    expect(clinicBlock).toContain('TRIAL_DAYS');
    expect(clinicBlock).toContain("plan: 'ENTERPRISE'");
    expect(clinicBlock).toContain("status: 'trialing'");
    expect(clinicBlock).toContain('periodEnd');
  });
});

  it('allows a superadmin to restore an archived organization context', async () => {
    const fs = await import('node:fs/promises');
    const source = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const superadminGate = source.indexOf('organizationsRouter.use(requireSuperadmin)');
    const restore = source.indexOf("organizationsRouter.post('/:id/restore'", superadminGate);
    expect(superadminGate).toBeGreaterThan(-1);
    expect(restore).toBeGreaterThan(superadminGate);
    const restoreRoute = source.slice(restore, source.indexOf("organizationsRouter.get('/verification/queue'", restore));
    expect(restoreRoute).toContain('archivedAt: null');
    expect(restoreRoute).toContain("action: 'organization.restored'");
    expect(restoreRoute).not.toContain('prisma.clinic.update');
    expect(restoreRoute).not.toContain('prisma.patient.delete');
  });


describe('selected partner laboratory workspace lookup', () => {
  it('resolves canonical or legacy laboratory IDs without changing the Super Admin context', async () => {
    const fs = await import('node:fs/promises');
    const organizationRoutes = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const teamTab = await fs.readFile(
      resolve(process.cwd(), 'src/pages/diagnostics/workspace/TeamTab.tsx'),
      'utf8',
    );
    const api = await fs.readFile(
      resolve(process.cwd(), 'src/utils/api.ts'),
      'utf8',
    );

    const lookupStart = organizationRoutes.indexOf("organizationsRouter.get('/partner-lab-workspace'");
    const platformOnlyGuard = organizationRoutes.indexOf('organizationsRouter.use(requireSuperadmin)');
    expect(lookupStart).toBeGreaterThan(-1);
    expect(platformOnlyGuard).toBeGreaterThan(lookupStart);
    const lookupRoute = organizationRoutes.slice(lookupStart, platformOnlyGuard);

    expect(lookupRoute).toContain("type: 'LABORATORY'");
    expect(lookupRoute).toContain("where: { id: lookupId, type: 'LABORATORY', archivedAt: null }");
    expect(lookupRoute).toContain("originalType: 'Laboratory'");
    expect(lookupRoute).toContain('originalId: lookupId');
    expect(lookupRoute).toContain('if (legacyOrganizations.length > 1)');
    expect(lookupRoute).toContain('status(409)');
    expect(lookupRoute).toContain("req.user?.role !== 'SUPERADMIN'");
    expect(lookupRoute).toContain('requestedContextId !== organization.id');
    expect(lookupRoute).toContain('currentOrganizationPerson(req.user!.id, organization.id)');
    expect(lookupRoute).toContain("settings: { laboratoryType, selfServiceType }");

    expect(api).toContain('/api/organizations/partner-lab-workspace?organizationId=');
    expect(teamTab).toContain('queryFn: () => api.getPartnerLabWorkspace(orgId)');
    expect(teamTab).not.toContain('queryFn: api.getMyOrganization');
  });
});


describe('Super Admin partner workspace catalogue', () => {
  it('lists every active partner center/lab independently of public ecosystem visibility', async () => {
    const fs = await import('node:fs/promises');
    const organizationRoutes = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const workspacePage = await fs.readFile(
      resolve(process.cwd(), 'src/pages/diagnostics/workspace/DiagnosticWorkspace.tsx'),
      'utf8',
    );
    const api = await fs.readFile(
      resolve(process.cwd(), 'src/utils/api.ts'),
      'utf8',
    );

    const routeStart = organizationRoutes.indexOf("organizationsRouter.get('/platform/partner-workspaces'");
    const routeEnd = organizationRoutes.indexOf('\norganizationsRouter.get(', routeStart + 1);
    expect(routeStart).toBeGreaterThan(-1);
    expect(routeEnd).toBeGreaterThan(routeStart);
    const catalogueRoute = organizationRoutes.slice(routeStart, routeEnd);

    expect(catalogueRoute).toContain('requireSuperadmin');
    expect(catalogueRoute).toContain("['DIAGNOSTIC_CENTER', 'LABORATORY']");
    expect(catalogueRoute).toContain('archivedAt: null');
    expect(catalogueRoute).toContain("active: true");
    expect(catalogueRoute).toContain('organizationId: organization.id');
    expect(catalogueRoute).not.toContain('ecosystemVisible');
    expect(catalogueRoute).not.toContain('subscription');

    expect(api).toContain('/api/organizations/platform/partner-workspaces?type=');
    expect(workspacePage).toContain('api.getSuperadminPartnerWorkspaces');
    expect(workspacePage).toContain('organizationId: org.organizationId');
    expect(workspacePage).toContain('selectedCatalogWorkspace?.organizationId');
  });
});


describe('organization-scoped legal profile read', () => {
  it('checks the active organization owner before looking up the exact legal context and returns an empty profile without legacy fallback', async () => {
    const fs = await import('node:fs/promises');
    const routes = await fs.readFile(
      resolve(process.cwd(), 'dentvision-backend/src/modules/organizations/organizations.routes.ts'),
      'utf8',
    );
    const api = await fs.readFile(
      resolve(process.cwd(), 'src/utils/api.ts'),
      'utf8',
    );
    const panel = await fs.readFile(
      resolve(process.cwd(), 'src/components/legal/OrganizationLegalPanel.tsx'),
      'utf8',
    );

    const routeStart = routes.indexOf("organizationsRouter.get('/me/legal'");
    const routeEnd = routes.indexOf("organizationsRouter.post('/me/legal'", routeStart);
    expect(routeStart).toBeGreaterThan(-1);
    expect(routeEnd).toBeGreaterThan(routeStart);
    const route = routes.slice(routeStart, routeEnd);

    expect(route).toContain('currentOrganizationPerson(req.user!.id, requestedOrganizationId)');
    expect(route).toContain('hasOrganizationLegalOwnerAuthority(req.user!.id, organization.id, organization.type)');
    expect(route).toContain('getLegalPartnerForContext(req.user!.id, organization.id)');
    expect(route.indexOf('hasOrganizationLegalOwnerAuthority')).toBeLessThan(route.indexOf('getLegalPartnerForContext'));
    expect(route).toContain('if (!partner) return res.json({ ok: true, data: null }');
    expect(route).toContain('legalDetails: partner.legalDetails');
    expect(route).not.toContain('prisma.legalPartner.findMany');
    expect(route).not.toContain('findFirst({ where: { userId: req.user!.id }');

    expect(api).toContain("apiRequest('/api/organizations/me/legal')");
    expect(panel).toContain('queryFn: api.getMyOrganizationLegalProfile');
    expect(panel).not.toContain('queryFn: api.getMyPartnerLegalProfile');
    expect(panel).toContain("queryKey: ['my-organization-legal-profile', activeOrganizationContextKey]");
  });
});
