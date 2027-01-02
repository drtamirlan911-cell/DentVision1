import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const routes = read('dentvision-backend/src/modules/lab/medicalLab.routes.ts');
const assignmentAccess = read('dentvision-backend/src/modules/partner-network/partnerReferralAccess.ts');
const workspace = read('src/pages/diagnostics/MedicalLabWorkspace.tsx');
const api = read('src/utils/medicalLabApi.ts');
const migration = read('dentvision-backend/prisma/migrations/20261229200000_medical_lab_partner_network_assignment/migration.sql');

describe('medical laboratory clinic partner-network assignment', () => {
  it('requires a verified clinic branch and a patient belonging to that branch', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders'");
    const end = routes.indexOf("medicalLabLifecycleRouter.get('/orders/:id'", start);
    const route = routes.slice(start, end);
    expect(route).toContain("requirePermission('patient.read', 'lab.write')");
    expect(route).toContain('resolveClinicBranchAccess({');
    expect(route).toContain('requestedBranchId: clinicBranchId');
    expect(route).toContain('branchAccess.allowedBranchIds.includes(clinicBranchId)');
    expect(route).toContain('where: { id: patientId, clinicId, branchId: clinicBranchId }');
    expect(route).toContain('MEDICAL_LAB_PATIENT_BRANCH_MISMATCH');
  });

  it('keeps clinic order visibility attached to the originating branch after a patient transfer', () => {
    const listStart = routes.indexOf("medicalLabLifecycleRouter.get('/orders'");
    const listEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders'", listStart);
    const listRoute = routes.slice(listStart, listEnd);
    expect(listRoute).toContain('o."clinicBranchId" = ANY(');
    expect(listRoute).toContain('o."clinicBranchId" IS NULL');
    const accessStart = routes.indexOf('async function canAccessOrder');
    const accessEnd = routes.indexOf("medicalLabLifecycleRouter.post('/orders/:id/assignments'", accessStart);
    const accessRoute = routes.slice(accessStart, accessEnd);
    expect(accessRoute).toContain('select: { id: true, branchId: true }');
    expect(accessRoute).toContain('const orderBranchId = order.clinicBranchId || patient.branchId');
    expect(accessRoute).toContain('branchIds.includes(orderBranchId)');
  });

  it('validates active bilateral connection, verified location, published service and agreement before writing', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders'");
    const end = routes.indexOf("medicalLabLifecycleRouter.get('/orders/:id'", start);
    const route = routes.slice(start, end);
    expect(route).toContain('validatePartnerReferralAssignment({');
    expect(route).toContain('partnerConnectionId:');
    expect(route).toContain('partnerWorkLocationId:');
    expect(route).toContain('partnerServiceMappingId:');
    expect(route).toContain("vertical: 'MEDICAL_LAB_TEST'");
    expect(route).toContain('partnerAssignment.partnerAgreementId');
    expect(route).toContain('partnerAssignment.partnerAgreementVersion');
    expect(route).toContain('partnerAssignment.partnerPriceMinorSnapshot');
    expect(route).toContain('tx.partnerConnection.findFirst');
    expect(route).toContain('tx.partnerWorkLocationService.findFirst');
    expect(route).toContain('tx.partnerAgreement.findFirst');
    expect(route).toContain('partner-connection-lifecycle:');
    expect(route).toContain('partner-agreement-version:');
    expect(route).toContain('FOR SHARE OF work_location, service_mapping, lab_test');
    expect(route).toContain('MEDICAL_LAB_PARTNER_ASSIGNMENT_CHANGED');
  });

  it('derives the only permitted test from the verified service mapping, never from caller-supplied test ids', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders'");
    const end = routes.indexOf("medicalLabLifecycleRouter.get('/orders/:id'", start);
    const route = routes.slice(start, end);
    expect(route).toContain('const selectedTest = selectedMapping?.laboratoryTest');
    expect(route).toContain('selectedTest.id');
    expect(route).not.toContain('const requestedTests = Array.isArray(tests) ? tests : []');
  });

  it('stores assignment and tiyn snapshots in one transaction with the lifecycle event', () => {
    const start = routes.indexOf("medicalLabLifecycleRouter.post('/orders'");
    const end = routes.indexOf("medicalLabLifecycleRouter.get('/orders/:id'", start);
    const route = routes.slice(start, end);
    expect(route).toContain('await prisma.$transaction(async (tx) =>');
    expect(route).toContain('"partnerConnectionId"');
    expect(route).toContain('"partnerAgreementVersion"');
    expect(route).toContain('"partnerPriceMinorSnapshot"');
    expect(route).toContain('partnerPriceMinorSnapshot,');
    expect(route).toContain('await tx.$executeRawUnsafe');
    expect(route).toContain("publish('medicalLabOrder.created'");
    expect(route).toContain('clinicBranchId,');
    expect(route).toContain('partnerAgreementId: partnerAssignment.partnerAgreementId');
    expect(route).toContain('partnerAgreementVersion: partnerAssignment.partnerAgreementVersion');
    expect(route).toContain('partnerPriceMinorSnapshot: partnerPriceMinorSnapshot?.toString() ?? null');
    expect(migration).toContain('medical_lab_orders_partner_assignment_complete_check');
  });

  it('requires effective clinic lab.read and revalidates branch scope for both list and detail', () => {
    expect(routes).toContain('async function requireMedicalLabOrderReadContext(');
    expect(routes).toContain("medicalLabLifecycleRouter.get('/orders', requireMedicalLabOrderReadContext");
    expect(routes).toContain("medicalLabLifecycleRouter.get('/orders/:id', requireMedicalLabOrderReadContext");
    expect(routes).toContain("permissionsSatisfy(new Set(permissionPolicy.permissions), 'lab.read')");
    expect(routes).toContain('!permissionPolicy.denied.includes(\'billing.read\')');
    const start = routes.indexOf("medicalLabLifecycleRouter.get('/orders'");
    const end = routes.indexOf("medicalLabLifecycleRouter.post('/orders'", start);
    const listRoute = routes.slice(start, end);
    expect(listRoute).toContain('resolveClinicBranchAccess(branchInput)');
    expect(routes).toContain("permissionPolicy.denied.includes('lab.read')");
    const readContextStart = routes.indexOf('async function requireMedicalLabOrderReadContext(');
    const readContextEnd = routes.indexOf('const STATUSES', readContextStart);
    const readContext = routes.slice(readContextStart, readContextEnd);
    expect(readContext).toContain("permissionPolicy.denied.includes('lab.read')");
    expect(readContext).toContain("permissionsSatisfy(new Set(permissionPolicy.permissions), 'lab.read')");
    expect(readContext).toContain('assertClinicOrgAccess(req.user, clinicId)');
    expect(listRoute).not.toContain('req.user?.branchIds');
  });

  it('uses the clinic-selected branch and verified partner service in the UI', () => {
    expect(workspace).toContain('getPartnerReferralAssignmentOptions(clinicOrganizationId, clinicBranchId)');
    expect(workspace).toContain("service.vertical === 'MEDICAL_LAB_TEST'");
    expect(workspace).toContain('partnerConnectionId: String(selectedPartnerChoice.partner.connectionId)');
    expect(workspace).toContain('partnerWorkLocationId: String(selectedPartnerChoice.location.locationId)');
    expect(workspace).toContain('partnerServiceMappingId: String(selectedPartnerChoice.service.mappingId)');
    expect(workspace).toContain('(isLaboratoryWorkspace && canReadOperations) || isClinicWorkspace');
    expect(workspace).toContain('((isLaboratoryWorkspace && canReadOperations) || isClinicWorkspace) && !!selectedId');
    expect(workspace).not.toContain('setTestName');
    expect(api).toContain('clinicBranchId: string');
    expect(api).toContain('partnerServiceMappingId: string');
  });

  it('parses numeric agreement overrides as digit-only tiyn amounts', () => {
    expect(assignmentAccess).toContain('/^[0-9]{1,15}$/.test(agreementPriceRaw)');
    expect(assignmentAccess).not.toContain('/^\\d{1,15}$/.test(agreementPriceRaw)');
  });
});
