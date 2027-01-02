import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const access = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/partner-network/partnerReferralAccess.ts`,
  'utf8',
);
const routes = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts`,
  'utf8',
);
const service = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/diagnostics/diagnostics.service.ts`,
  'utf8',
);
const schema = readFileSync(
  `${ROOT}/dentvision-backend/prisma/schema.prisma`,
  'utf8',
);
const referralForm = readFileSync(
  `${ROOT}/src/pages/diagnostics/ReferralForm.tsx`,
  'utf8',
);
const connectionRoutes = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/partner-network/partnerConnections.routes.ts`,
  'utf8',
);

describe('clinic referral partner-network assignment contract', () => {
  it('requires a canonical clinic and exactly one canonical partner vertical', () => {
    expect(access).toContain("type: 'CLINIC', originalType: 'Clinic'");
    expect(access).toContain("type: centerId ? 'DIAGNOSTIC_CENTER' : 'LABORATORY'");
    expect(access).toContain("originalType: centerId ? 'DiagnosticCenter' : 'Laboratory'");
    expect(access).toContain('Boolean(centerId) === Boolean(labId)');
    expect(access).toContain('canExchangeClinicalReferralData(clinicOrganization.settings)');
    expect(access).toContain('canExchangeClinicalReferralData(partnerOrganization.settings)');
    expect(access).toContain('CLINIC_VERIFICATION_REQUIRED');
    expect(access).toContain('PARTNER_VERIFICATION_REQUIRED');
  });

  it('requires explicit connection, published work location and selected service mapping', () => {
    expect(access).toContain('PARTNER_ASSIGNMENT_INCOMPLETE');
    expect(access).toContain('PARTNER_LOCATION_SELECTION_REQUIRED');
    expect(access).toContain('explicitAssignmentCount === 0');
    expect(access).toContain('partnerConnectionId');
    expect(access).toContain('partnerWorkLocationId');
    expect(access).toContain('partnerServiceMappingId');
    expect(access).toContain("publicationStatus: 'VERIFIED'");
    expect(access).toContain("hostApprovalStatus: 'APPROVED'");
  });

  it('checks active source service ownership and exact service identity', () => {
    expect(access).toContain('mapping.diagnosticStudy?.active === true');
    expect(access).toContain('mapping.diagnosticStudy.centerId === centerId');
    expect(access).toContain('mapping.laboratoryTest?.active === true');
    expect(access).toContain('mapping.laboratoryTest.labId === labId');
    expect(access).toContain('requestedName !== publishedName');
  });

  it('requires an active connection and a matching clinic branch/location/category scope', () => {
    expect(access).toContain("connection.status !== 'ACTIVE'");
    expect(access).toContain('connection.clinicOrganizationId !== clinicOrganization.id');
    expect(access).toContain('connection.partnerOrganizationId !== partnerOrganization.id');
    expect(access).toContain('scope.clinicBranchId === value.clinicBranchId');
    expect(access).toContain('scope.partnerWorkLocationId === value.locationId');
    expect(access).toContain('scope.serviceCategories');
    expect(access).toContain('PARTNER_CONNECTION_SCOPE_DENIED');
  });

  it('validates the assignment before creating a new clinic referral', () => {
    const start = routes.indexOf("diagnosticsRouter.post('/referrals'");
    const end = routes.indexOf("diagnosticsRouter.", start + 30);
    const route = routes.slice(start, end < 0 ? routes.length : end);
    expect(route).toContain('prisma.laboratory.findFirst');
    expect(route).toContain('where: { id: String(body.labId), active: true }');
    expect(route).not.toContain('svc.getLaboratory(String(body.labId))');
    expect(route).toContain('validatePartnerReferralAssignment');
    expect(route.indexOf('validatePartnerReferralAssignment')).toBeLessThan(route.indexOf('svc.createReferral'));
    expect(route).toContain('PARTNER_ASSIGNMENT_TARGET_REQUIRED');
    expect(route).toContain('partnerAssignment.partnerConnectionId');
    expect(route).toContain('partnerAssignment.partnerServiceMappingId');
  });

  it('persists partner relation and service mapping on the referral record', () => {
    expect(schema).toContain('partnerConnection PartnerConnection?');
    expect(schema).toContain('partnerWorkLocation PartnerWorkLocation?');
    expect(schema).toContain('partnerServiceMapping PartnerWorkLocationService?');
    expect(service).toContain('partnerConnectionId: data.partnerConnectionId');
    expect(service).toContain('partnerWorkLocationId: data.partnerWorkLocationId');
    expect(service).toContain('partnerServiceMappingId: data.partnerServiceMappingId');
    expect(service).toContain('partnerAgreementId: data.partnerAgreementId');
    expect(service).toContain('partnerAgreementVersion: data.partnerAgreementVersion');
    expect(service).toContain('BigInt(data.partnerPriceMinorSnapshot)');
    expect(routes).toContain('partnerAssignment.partnerAgreementId');
    expect(routes).toContain('partnerAssignment.partnerPriceMinorSnapshot');
  });

  it('uses the active network assignment options in the clinic referral form', () => {
    expect(referralForm).toContain('api.getPartnerReferralAssignmentOptions(clinicOrganizationId, clinicBranchId)');
    expect(referralForm).toContain('partnerConnectionId: selectedPartnerChoice?.partner.connectionId');
    expect(referralForm).toContain('partnerWorkLocationId: selectedPartnerChoice?.location.locationId');
    expect(referralForm).toContain('partnerServiceMappingId: selectedPartnerChoice?.service.mappingId');
    expect(referralForm).toContain('branchId: clinicBranchId');
    expect(referralForm).not.toContain('api.getDiagnosticCenters(undefined, clinicCity || undefined)');
  });

  it('returns only active agreements and exposes the effective price snapshot to the assignment selector', () => {
    expect(connectionRoutes).toContain("where: { status: 'ACTIVE' }");
    expect(connectionRoutes).toContain('legacyId: partner.originalId');
    expect(connectionRoutes).toContain('priceMinor,');
    expect(connectionRoutes).toContain('agreementVersion: activeAgreement?.version || null');
  });

  it('prevents changing the assigned partner through a generic referral update', () => {
    const start = routes.indexOf("diagnosticsRouter.patch('/referrals/:id'");
    const end = routes.indexOf("diagnosticsRouter.", start + 40);
    const route = routes.slice(start, end < 0 ? routes.length : end);
    expect(route).not.toContain("'centerId'");
    expect(route).not.toContain("'labId'");
  });
});
