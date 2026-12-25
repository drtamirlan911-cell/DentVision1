import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const networkRoutes = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/partner-network/partnerNetwork.routes.ts`,
  'utf8',
);
const connectionRoutes = readFileSync(
  `${ROOT}/dentvision-backend/src/modules/partner-network/partnerConnections.routes.ts`,
  'utf8',
);
const schema = readFileSync(
  `${ROOT}/dentvision-backend/prisma/schema.prisma`,
  'utf8',
);
const app = readFileSync(`${ROOT}/dentvision-backend/src/app.ts`, 'utf8');

describe('partner network architecture contracts', () => {
  it('uses Organization and existing Branch rather than a parallel tenant/branch registry', () => {
    expect(schema).toContain('model PartnerWorkLocation {');
    expect(schema).toContain('@relation("PartnerWorkLocationOwner"');
    expect(schema).toContain('@relation("PartnerWorkLocationBranch"');
    expect(schema).toContain('model PartnerConnection {');
    expect(schema).not.toContain('model PartnerOrganization {');
  });

  it('never lists unpublished, archived, host-unapproved or archived-host work locations', () => {
    const start = networkRoutes.indexOf("partnerNetworkRouter.get('/directory'");
    const end = networkRoutes.indexOf("partnerNetworkRouter.get('/locations'", start);
    const route = networkRoutes.slice(start, end);
    expect(route).toContain("publicationStatus: 'VERIFIED'");
    expect(route).toContain("hostApprovalStatus: { in: ['NOT_REQUIRED', 'APPROVED'] }");
    expect(route).toContain('organization: { archivedAt: null');
    expect(route).toContain('canPublishPartnerWorkLocation(row)');
    expect(route).toContain('row.hostOrganization && !row.hostOrganization.archivedAt');
    expect(route).toContain('row.hostBranch?.active');
  });

  it('requires clinic opt-in before clinic records appear in the partner directory', () => {
    const start = networkRoutes.indexOf("partnerNetworkRouter.get('/clinic-directory'");
    const end = networkRoutes.indexOf('// Public business data only', start);
    const route = networkRoutes.slice(start, end);
    expect(route).toContain("settings: { path: ['partnerDiscoveryVisible'], equals: true }");
    expect(route).toContain("type: 'CLINIC'");
    expect(route).toContain('active: true');
    expect(route).not.toContain('phone: true');
  });

  it('requires an organization settings permission to enable clinic discovery', () => {
    const start = networkRoutes.indexOf("partnerNetworkRouter.patch('/clinic-discovery-visibility'");
    const end = networkRoutes.indexOf("partnerNetworkRouter.get('/clinic-directory'", start);
    const route = networkRoutes.slice(start, end);
    expect(route).toContain("'settings.manage'");
    expect(route).toContain('partnerDiscoveryVisible: enabled');
    expect(route).toContain('auditFromReq');
  });

  it('keeps connection lifecycle independent of organization membership records', () => {
    expect(connectionRoutes).toContain('partnerConnection.create');
    expect(connectionRoutes).toContain('clinicOrganizationId');
    expect(connectionRoutes).toContain('partnerOrganizationId');
    expect(connectionRoutes).toContain('requestedByOrganizationId');
    expect(connectionRoutes).toContain('requestedToOrganizationId');
    expect(connectionRoutes).toContain('actorCanAccessConnection');
    expect(connectionRoutes).toContain('PARTNER_CONNECTION_EXISTS');
    expect(connectionRoutes).not.toContain('clinicMember.create');
    expect(connectionRoutes).not.toContain('supplierMember.create');
  });

  it('allows only clinic-to-diagnostic/laboratory relationships and receiver-side acceptance', () => {
    expect(connectionRoutes).toContain('isSupportedPartnerPair(first, second)');
    expect(connectionRoutes).toContain('actorOrganizationId !== current.requestedToOrganizationId');
    expect(connectionRoutes).toContain("decision === 'ACCEPT' ? 'ACTIVE' : 'REJECTED'");
  });

  it('exposes only referral assignment choices for an active authorized clinic branch', () => {
    const start = connectionRoutes.indexOf("partnerConnectionsRouter.get('/assignment-options'");
    const end = connectionRoutes.indexOf('// Initiator can be a clinic', start);
    const route = connectionRoutes.slice(start, end);
    expect(route).toContain("organizationAccess(req.user!.id, organizationId, 'staff.read')");
    expect(route).toContain("access.organization.type !== 'CLINIC'");
    expect(route).toContain('organizationId, active: true');
    expect(route).toContain("status: 'ACTIVE'");
    expect(route).toContain('clinicBranchId: null');
    expect(route).toContain('partnerWorkLocation');
    expect(route).toContain('services: {');
    expect(route).toContain('where: { isActive: true }');
    expect(route).toContain('diagnosticStudy: { select:');
    expect(route).toContain('laboratoryTest: { select:');
    expect(route).toContain('dentalLabService: { select:');
    expect(route).toContain("mapping.vertical !== 'DENTAL_LAB_SERVICE'");
    expect(route).toContain("publicationStatus !== 'VERIFIED'");
    expect(route).toContain("hostApprovalStatus !== 'APPROVED'");
    expect(route).toContain("mapping.vertical !== 'DIAGNOSTIC_STUDY'");
    expect(route).toContain("mapping.vertical !== 'MEDICAL_LAB_TEST'");
    expect(route).toContain('connectionId: connection.id');
    expect(route).toContain('mappingId: mapping.id');
  });

  it('returns scope choices only inside an existing authorized clinic-partner connection', () => {
    expect(connectionRoutes).toContain("get('/:id/scope-options'");
    expect(connectionRoutes).toContain("actorCanAccessConnection(req.user!.id, organizationId, connection, 'staff.read')");
    expect(connectionRoutes).toContain('organizationId: connection.clinicOrganizationId, active: true');
    expect(connectionRoutes).toContain("publicationStatus: 'VERIFIED'");
    expect(connectionRoutes).toContain("hostApprovalStatus: { in: ['NOT_REQUIRED', 'APPROVED'] }");
    expect(connectionRoutes).toContain('partnerLocations: partnerLocations.map');
  });

  it('requires the other organization to approve changes to branch/location/service scopes', () => {
    expect(connectionRoutes).toContain("post('/:id/scopes/propose'");
    expect(connectionRoutes).toContain("post('/:id/scopes/:proposalId/decision'");
    expect(connectionRoutes).toContain('expectedCounterparty');
    expect(connectionRoutes).toContain('proposal.proposedByOrganizationId');
    expect(connectionRoutes).toContain("status: 'PENDING'");
    expect(connectionRoutes).toContain("action: decision === 'APPROVE' ? 'SCOPES_APPROVED' : 'SCOPES_REJECTED'");
  });

  it('does not allow a connection to widen patient or referral access by itself', () => {
    expect(connectionRoutes).not.toContain('prisma.referral');
    expect(connectionRoutes).not.toContain('prisma.patient');
    expect(connectionRoutes).not.toContain('patientId');
    expect(connectionRoutes).toContain('No PHI or transaction data is exposed');
  });

  it('restricts partner work-location edits to the owner and always requires a new platform review', () => {
    const start = networkRoutes.indexOf("partnerNetworkRouter.patch('/locations/:id'");
    const end = networkRoutes.indexOf("partnerNetworkRouter.post('/locations/:id/submit'", start);
    const route = networkRoutes.slice(start, end);
    expect(route).toContain('parsePartnerWorkLocationPatch(req.body)');
    expect(route).toContain("authorizeLocationOwner(req.user!.id, current.id, 'staff.write')");
    expect(route).toContain("publicationStatus: 'DRAFT'");
    expect(route).toContain('reviewedAt: null');
    expect(route).toContain('reviewedByUserId: null');
    expect(route).toContain("current.locationType === 'HOSTED_AT_CLINIC'");
    expect(route).toContain("['city', 'address', 'latitude', 'longitude']");
    expect(route).toContain("hostApprovalStatus: 'PENDING'");
    expect(route).not.toContain('hostOrganizationId:');
    expect(route).not.toContain('branchId:');
  });

  it('requires host-clinic consent, exposes its inbox and supports revocation', () => {
    expect(networkRoutes).toContain("partnerNetworkRouter.get('/host-requests'");
    expect(networkRoutes).toContain("partnerNetworkRouter.post('/locations/:id/host-decision'");
    expect(networkRoutes).toContain("partnerNetworkRouter.post('/locations/:id/host-request'");
    const decisionStart = networkRoutes.indexOf("partnerNetworkRouter.post('/locations/:id/host-decision'");
    const archiveStart = networkRoutes.indexOf("partnerNetworkRouter.post('/locations/:id/archive'", decisionStart);
    const decisionRoute = networkRoutes.slice(decisionStart, archiveStart);
    expect(decisionRoute).toContain("'APPROVE', 'REJECT', 'REVOKE'");
    expect(decisionRoute).toContain("current.hostApprovalStatus !== 'APPROVED'");
    expect(decisionRoute).toContain("publicationStatus: 'SUSPENDED'");
    expect(decisionRoute).toContain('authorizeHostDecision');
  });

  it('mounts partner network under its own authenticated API namespace', () => {
    expect(app).toContain("app.use('/api/partner-network', partnerNetworkRouter)");
    expect(networkRoutes).toContain('partnerNetworkRouter.use(authenticate)');
  });
});
