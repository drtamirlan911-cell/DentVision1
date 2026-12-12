import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROUTES = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/lab/medicalLab.routes.ts'), 'utf8');
const MIGRATION = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261212210000_medical_lab_direct_intake/migration.sql'), 'utf8');
const START = ROUTES.indexOf("medicalLabLifecycleRouter.get('/direct-intakes/catalog'");
const END = ROUTES.indexOf("medicalLabLifecycleRouter.get('/team'", START);
const INTAKE_ROUTES = ROUTES.slice(START, END);

describe('medical laboratory direct-intake route contract', () => {
  it('requires the scoped intake capability and active laboratory organization', () => {
    expect(INTAKE_ROUTES).toContain("requireMedicalLabCapability(req.user, 'intake.read')");
    expect(INTAKE_ROUTES).toContain("requireMedicalLabCapability(req.user, 'intake.manage')");
    expect(INTAKE_ROUTES).toContain('resolveActiveMedicalLabOrganizationId');
    expect(INTAKE_ROUTES).toContain('resolveMedicalLabDirectIntakeScope');
  });

  it('takes walk-in tests and prices from the active laboratory catalogue', () => {
    expect(INTAKE_ROUTES).toContain('where: { id: testId, labId, active: true }');
    expect(INTAKE_ROUTES).toContain('tengeToMinor(Number(test.price ?? 0))');
    expect(INTAKE_ROUTES).toContain("source: 'WALK_IN'");
    expect(INTAKE_ROUTES).toContain('req.body?.privacyNoticeAccepted !== true');
  });

  it('uses the authenticated branch for branch roles and refuses ambiguous owner branch selection', () => {
    expect(INTAKE_ROUTES).toContain('resolveActiveMedicalLabBranchId(req.user, labId)');
    expect(INTAKE_ROUTES).toContain('branchRows.find((branch) => branch.id === requestedBranchId)');
    expect(INTAKE_ROUTES).toContain("code: 'BRANCH_REQUIRED'");
    expect(INTAKE_ROUTES).toContain('current.branchId !== scope.branchId');
  });

  it('keeps audit/event payloads free of direct customer contact fields', () => {
    expect(INTAKE_ROUTES).toContain('MEDICAL_LAB_DIRECT_INTAKE_CREATED');
    expect(INTAKE_ROUTES).toContain('MEDICAL_LAB_DIRECT_INTAKE_STATUS_CHANGED');
    const publicationStart = INTAKE_ROUTES.indexOf("publish('medicalLabDirectIntake.created'");
    const publicationEnd = INTAKE_ROUTES.indexOf('return res.status(201)', publicationStart);
    const publication = INTAKE_ROUTES.slice(publicationStart, publicationEnd);
    expect(publication).not.toContain('customerName');
    expect(publication).not.toContain('customerPhone');
    expect(INTAKE_ROUTES).toContain('FOR UPDATE');
  });

  it('does not promote an enquiry into a medical order or attach a fake clinic', () => {
    expect(INTAKE_ROUTES).not.toContain('INSERT INTO "medical_lab_orders"');
    expect(INTAKE_ROUTES).not.toContain('clinicId');
    expect(MIGRATION).not.toContain('"clinicId"');
    expect(MIGRATION).not.toContain('REFERENCES "clinics"');
  });
});
