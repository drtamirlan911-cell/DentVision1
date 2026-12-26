import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLINIC_ROLE_BY_KEY } from '../../lib/clinicRoleAccessRegistry.js';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';

const source = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts'),
  'utf8',
);
const paymentCostSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/partnerReferralPayment.ts'),
  'utf8',
);
const serviceSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnostics.service.ts'),
  'utf8',
);
const roleMigration = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261122010000_diagnostic_center_clinical_roles/migration.sql'),
  'utf8',
);
const iamContexts = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/iam/contexts.ts'),
  'utf8',
);
const workflowSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnosticCenterWorkflow.ts'),
  'utf8',
);
const schemaSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/schema.prisma'),
  'utf8',
);
const staffMigration = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261121240000_diagnostic_center_staff_assignments/migration.sql'),
  'utf8',
);
const signedHistoryMigration = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261122020000_diagnostic_signed_result_history/migration.sql'),
  'utf8',
);
const dicomParserSource = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/dicomMetadata.ts'),
  'utf8',
);
const dicomParserTests = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/dicomMetadata.test.ts'),
  'utf8',
);
const dicomMigration = readFileSync(
  resolve(process.cwd(), 'dentvision-backend/prisma/migrations/20261122030000_diagnostic_dicom_metadata_index/migration.sql'),
  'utf8',
);
const worklistUi = readFileSync(
  resolve(process.cwd(), 'src/pages/diagnostics/workspace/WorklistTab.tsx'),
  'utf8',
);
const teamUi = readFileSync(
  resolve(process.cwd(), 'src/pages/diagnostics/workspace/TeamTab.tsx'),
  'utf8',
);

describe('diagnostics route contract', () => {
  it('validates and rate-limits public partner registration before persistence', () => {
    const start = source.indexOf("diagnosticsRouter.post('/register'");
    const end = source.indexOf('diagnosticsRouter.use(authenticate)', start);
    const registerRoute = source.slice(start, end);
    expect(registerRoute).toContain('diagnosticRegistrationLimiter');
    expect(registerRoute).toContain('parseDiagnosticRegistrationRequest(req.body)');
    expect(registerRoute).toContain('if (!input)');
    expect(registerRoute).not.toContain('...req.body');
  });

  it('does not expose internal exceptions from the public partner registration endpoint', () => {
    const start = source.indexOf("diagnosticsRouter.post('/register'");
    const end = source.indexOf('diagnosticsRouter.use(authenticate)', start);
    const registerRoute = source.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(registerRoute).toContain('safeErrorKind(error)');
    expect(registerRoute).not.toContain('error: error.message');
    expect(registerRoute).not.toContain('error: e.message');
    expect(registerRoute).toContain('Не удалось отправить заявку на подключение диагностического центра');
  });

  it('has no shadowed duplicate HTTP method + path handlers', () => {
    const routes = [...source.matchAll(/diagnosticsRouter\.(get|post|patch|delete)\('([^']+)'/g)]
      .map((match) => `${match[1].toUpperCase()} ${match[2]}`);
    expect(new Set(routes).size).toBe(routes.length);
  });


  it('resolves referral Clinic.id through the canonical organization scope', () => {
    expect(source).toContain("import { assertClinicOrgAccess");
    expect(source).toContain("assertClinicOrgAccess(req.user!, referral.clinicId)");
    expect(source).toContain("assertClinicOrgAccess(req.user!, clinicId)");
  });

  it('does not calculate or publish commission before a paid settlement', () => {
    expect(serviceSource).not.toContain('diagnosticPlatformFee');
    expect(serviceSource).not.toContain('update.platformFee');
    expect(serviceSource).not.toContain('platformFee: updatedReferral.platformFee');
  });

  it('keeps operational dashboard and referral money fields behind their matching partner permissions', () => {
    const dashboardStart = source.indexOf("diagnosticsRouter.get('/dashboard'");
    const dashboardEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/ai-result'", dashboardStart);
    const dashboardRoute = source.slice(dashboardStart, dashboardEnd);
    expect(dashboardRoute).toContain('partnerReferralReadPermission({ centerId: q.centerId, labId: q.labId })');
    const dashboardGateEnd = dashboardRoute.indexOf('const branchIds');
    const dashboardGate = dashboardRoute.slice(0, dashboardGateEnd);
    expect(dashboardGate).not.toContain("'billing.read'");
    expect(dashboardRoute).toContain("canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read')");
    expect(dashboardRoute).toContain('redactPartnerDashboardStats');
    expect(dashboardRoute).toContain("canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read')");

    const referralsStart = source.indexOf("diagnosticsRouter.get('/referrals'");
    const referralsEnd = source.indexOf("diagnosticsRouter.post('/referrals'", referralsStart);
    const referralsRoute = source.slice(referralsStart, referralsEnd);
    expect(referralsRoute).toContain('partnerReferralReadPermission(scope)');
    expect(source).toContain("partnerCatalogReadPermission('DiagnosticCenter')");
    expect(source).toContain("partnerCatalogReadPermission('Laboratory')");
    expect(referralsRoute).toContain("hasPartnerScopedPermission(req.user, 'billing.read')");
    expect(referralsRoute).toContain('redactPartnerReferralForList(item, access)');
    expect(source).toContain('if (!access.canReadFinance) visible = redactPartnerReferralFinancials(visible)');

    expect(source).toContain('export function partnerRoleKeysHavePermission');
    expect(source).toContain('export function redactPartnerReferralFinancials');
  });

  it('protects the operational dashboard by workspace read permission, not billing permission', () => {
    const dashboardStart = source.indexOf("diagnosticsRouter.get('/dashboard'");
    const dashboardEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/ai-result'", dashboardStart);
    const dashboardRoute = source.slice(dashboardStart, dashboardEnd);
    expect(dashboardRoute).toContain('partnerReferralReadPermission({ centerId: q.centerId, labId: q.labId })');
    expect(dashboardRoute).toContain('redactPartnerDashboardStats');
    const dashboardGateEnd = dashboardRoute.indexOf('const branchIds');
    const dashboardGate = dashboardRoute.slice(0, dashboardGateEnd);
    expect(dashboardGate).not.toContain("hasPartnerScopedPermission(req.user, 'billing.read')");
    expect(dashboardRoute).toContain("canReadFinance: await hasPartnerScopedPermission(req.user, 'billing.read')");
  });

  it('separates settlement visibility from permission to issue a Kaspi invoice', () => {
    const readStart = source.indexOf("diagnosticsRouter.get('/settlements'");
    const payStart = source.indexOf("diagnosticsRouter.post('/settlements/:id/pay'");
    const readRoute = source.slice(readStart, payStart);
    const payRoute = source.slice(payStart, payStart + 1700);

    expect(readRoute).toContain('canReadPartnerSettlements(req.user)');
    const readHelperStart = source.indexOf('async function canReadPartnerSettlements');
    const readHelperEnd = source.indexOf('async function resolveLaboratoryCashierReferralIds', readHelperStart);
    expect(source.slice(readHelperStart, readHelperEnd)).toContain("hasPartnerScopedPermission(user, 'billing.read')");
    expect(readRoute).toContain('canRequestPayment: await canManagePartnerSettlement(req.user)');
    expect(readRoute).toContain('canReadSettlements');
    expect(payRoute).toContain('canManagePartnerSettlement(req.user)');
    expect(source).toContain("hasOrganizationFinanceRole && hasPartnerScopedPermission(user, 'billing.manage')");
  });

  it('records settlement payment audit once across retries and concurrent requests', () => {
    const auditStart = source.indexOf('async function auditSettlementPaymentRequestOnce');
    const auditEnd = source.indexOf("diagnosticsRouter.get('/settlements'", auditStart);
    const auditHelper = source.slice(auditStart, auditEnd);
    expect(auditHelper).toContain('tx.idempotencyRecord.create');
    expect(auditHelper).toContain('await auditFromReq(req');
    expect(auditHelper).toContain("code === 'P2002'");
    expect(auditHelper).toContain('await prisma.$transaction');
    expect(source).toContain('auditSettlementPaymentRequestOnce(req, settlement)');
  });

  it('never returns raw payment-provider or database errors from settlement invoice creation', () => {
    const payStart = source.indexOf("diagnosticsRouter.post('/settlements/:id/pay'");
    const payEnd = source.indexOf("diagnosticsRouter.get('/stats'", payStart);
    const payRoute = source.slice(payStart, payEnd);
    expect(payRoute).toContain('resolveSettlementPaymentPublicError(error');
    expect(payRoute).toContain('safeErrorKind(error)');
    expect(payRoute).not.toContain('error?.message');
  });

  it('exposes diagnostic partner settlements only inside the active organization context', () => {
    expect(source).toContain("diagnosticsRouter.get('/settlements'");
    expect(source).toContain("diagnosticsRouter.post('/settlements/:id/pay'");
    expect(source).toContain('resolveActivePartnerSettlementScope(req.user)');
    expect(source).toContain('settlementBelongsToActiveScope(activeScope, settlement)');
    expect(source).toContain('canManagePartnerSettlement(req.user)');
    expect(source).toContain("if (req.query.ownerType || req.query.ownerId)");
    expect(source).toContain("commissionMinor: settlement.commissionMinor.toString()");
  });

  it('uses effective scoped billing permissions for laboratory cashier guards', () => {
    const billingGuardStart = source.indexOf('async function canManagePartnerBilling');
    const billingGuardEnd = source.indexOf('async function canManagePartnerSettlement', billingGuardStart);
    const billingGuard = source.slice(billingGuardStart, billingGuardEnd);
    expect(billingGuard).toContain("hasPartnerScopedPermission(user, 'billing.manage')");
    expect(billingGuard).not.toContain('hasPartnerManagementSuffix');

    const partnerPermissionStart = source.indexOf('async function hasPartnerScopedPermission');
    const partnerPermissionEnd = source.indexOf('async function canManageDiagnosticCenterCatalog', partnerPermissionStart);
    const partnerPermission = source.slice(partnerPermissionStart, partnerPermissionEnd);
    expect(partnerPermission).toContain('resolveUserPermissionOverrides(user.id, organizationId)');
    expect(partnerPermission).toContain('permissionAllowedWithOverrides');
    expect(partnerPermission).toContain('partnerRoleKeysHavePermission(roleKeys, permission)');
  });

  it('scopes laboratory cashier and platform settlements by organization or active branch authority', () => {
    const labCashier = source.slice(
      source.indexOf("diagnosticsRouter.post('/laboratories/:id/cashier/collect'"),
      source.indexOf("diagnosticsRouter.delete('/referrals/:id'"),
    );
    expect(labCashier).toContain('resolveLaboratoryCashierReferralIds(String(req.params.id), req.user)');
    expect(labCashier).toContain('scopedReferralIds.includes(referralId)');

    const settlementList = source.slice(
      source.indexOf("diagnosticsRouter.get('/settlements'"),
      source.indexOf("diagnosticsRouter.post('/settlements/:id/pay'"),
    );
    const settlementPay = source.slice(
      source.indexOf("diagnosticsRouter.post('/settlements/:id/pay'"),
      source.indexOf("diagnosticsRouter.get('/stats'"),
    );
    expect(settlementList).toContain('canReadPartnerSettlements(req.user)');
    expect(settlementPay).toContain('canManagePartnerSettlement(req.user)');
    expect(source).toContain("definition?.defaultScope === 'ORGANIZATION'");
    expect(source).toContain("definition.defaultScope === 'BRANCH'");
  });

  it('validates diagnostic cashier amounts in exact tenge and tiyn units', () => {
    expect(source).toContain("import { parseTengeToMinor, serializeBigInt } from '../../lib/money.js'");
    expect(source).toContain('function minorUnitsToDecimalString(amountMinor: bigint)');
    expect(source).toContain('function parseReferralCost(value: unknown');
    expect(source).toContain('const amountMinor = parseTengeToMinor(value)');
    expect(source).toContain('absolute % 100n');
    expect(source).toContain('resolvePartnerReferralPaymentCost');
    expect(paymentCostSource).toContain('parseTengeToMinor(raw)');
    expect(paymentCostSource).toContain('не более двух знаков после запятой');
    expect(paymentCostSource).toContain('PARTNER_AGREED_PRICE_MISMATCH');
    expect(paymentCostSource).toContain('requested !== amountMinor');
  });

  it('keeps payment transition separate from referral status', () => {
    expect((source.match(/diagnosticsRouter\.post\('\/referrals\/:id\/mark-paid'/g) || [])).toHaveLength(1);
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/status'");
    expect(source).toContain("'REVIEWED', 'DELIVERED', 'CLOSED'");
    expect(source).not.toContain("status === 'PAID'");
  });

  it('assigns diagnostic referrals only to clinical clinic roles', () => {
    expect(source).toContain("['DOCTOR', 'OWNER', 'DIRECTOR'].includes(doctorAccess.role)");
    expect(source).not.toContain("['DOCTOR', 'OWNER', 'DIRECTOR', 'ADMIN'].includes(doctorAccess.role)");
  });


  it('combines diagnostic center management role and effective permission for catalog access', () => {
    const helperStart = source.indexOf('async function canManageDiagnosticCenterCatalog');
    const helperEnd = source.indexOf('async function hasDiagnosticCenterPermission', helperStart);
    const helper = source.slice(helperStart, helperEnd);
    expect(helper).toContain('canManageDiagnosticCenterCatalogRoleKeys(roleKeys)');
    expect(helper).toContain('activePartnerRoleKeys(user)');
    expect(helper).not.toContain('canManageDiagnosticCenterTeam(user)');
    expect(helper).toContain("hasDiagnosticCenterPermission(user, centerId, 'diagnostics.manage')");
    expect(helper.indexOf('canManageDiagnosticCenterTeam')).toBeLessThan(helper.indexOf('hasDiagnosticCenterPermission'));
  });

  it('requires a center management role plus scoped diagnostics.manage for catalog writes and partner billing roles for lab writes', () => {
    expect(source).toContain('function canManagePartnerCatalog');
    expect(source).not.toContain("if (!canManagePartnerCatalog(req.user)) return res.status(403).json({ ok: false, error: 'Недостаточно прав для приёма оплаты' })");
    const centerPricingSection = source.slice(
      source.indexOf("diagnosticsRouter.patch('/centers/:id/pricing'"),
      source.indexOf("diagnosticsRouter.patch('/laboratories/:id/pricing'"),
    );
    expect((centerPricingSection.match(/canManageDiagnosticCenterCatalog\(req\.user, String\(req\.params\.id\)\)/g) || [])).toHaveLength(2);

    const labPricingSection = source.slice(
      source.indexOf("diagnosticsRouter.patch('/laboratories/:id/pricing'"),
      source.indexOf("const DIAGNOSTIC_MODALITY_KINDS"),
    );
    expect((labPricingSection.match(/if \(!\(await canManagePartnerCatalog\(req\.user\)\)\)/g) || [])).toHaveLength(2);
    expect(source).toContain("hasPartnerScopedPermission(user, 'lab.write')");

    const billingSection = source.slice(source.indexOf("diagnosticsRouter.post('/referrals/:id/mark-paid'"), source.indexOf("diagnosticsRouter.delete('/referrals/:id'"));
    // Center collection uses the center's effective diagnostics/billing policy;
    // only the legacy partner billing fallbacks use this shared guard.
    expect((billingSection.match(/if \(!\(await canManagePartnerBilling\(req\.user\)\)\)/g) || [])).toHaveLength(2);
  });

  it('requires doctor-only clinical authorization on AI confirmation and clinic result signing', () => {
    expect(source).not.toContain("req.user!.role !== 'DOCTOR'");
    expect(source).toContain("await assertClinicDoctorSignoff({ userId: req.user!.id, clinicId: referral.clinicId, branchId: referral.branchId, assignedDoctorId: referral.doctorId })");
    expect(source).toContain("const signerScope = clinicAccess ? 'clinic' : diagnosticPartnerAccess ? 'diagnostic_center' : 'laboratory'");
    expect(source).toContain("const clinicAccess = req.user!.role !== 'SUPERADMIN' && await referralBranchAllowed(req.user!, referral)");
    expect(source).toContain("if (signerScope === 'clinic')");
  });

  it('keeps partner result signing distinct from clinic chart authorship', () => {
    expect(source).toContain("if (!clinicAccess && partnerAccess && !partnerCanSign)");
    expect(source).toContain("patientRecordUpdated: signerScope === 'clinic'");
    expect(source).toContain("hasScopedPartnerSignerRole(req.user!, DIAGNOSTIC_RESULT_SIGNER_ROLE_KEYS)");
    expect(source).toContain("hasScopedPartnerSignerRole(req.user!, LAB_RESULT_SIGNER_ROLE_KEYS)");
  });


  it('separates read-only modality visibility from scoped equipment management', () => {
    const modalityStart = source.indexOf("diagnosticsRouter.get('/centers/:id/modalities'");
    const createStart = source.indexOf("diagnosticsRouter.post('/centers/:id/modalities'", modalityStart);
    const worklistStart = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist'", createStart);
    const modalityReadRoute = source.slice(modalityStart, createStart);
    const modalityMutationRoutes = source.slice(createStart, worklistStart);
    expect(modalityReadRoute).toContain("sameOrgContext(req.user, 'DiagnosticCenter', centerId)");
    expect(modalityReadRoute).toContain("hasDiagnosticCenterPermission(req.user, centerId, 'diagnostics.read')");
    expect(modalityMutationRoutes).toContain('canManageDiagnosticCenterCatalog(req.user, centerId)');
    expect(modalityMutationRoutes).not.toContain("hasDiagnosticCenterPermission(req.user, centerId, 'diagnostics.manage')");
    expect(modalityMutationRoutes).not.toContain('canManagePartnerCatalog(req.user)');

    const routes = source.slice(worklistStart, source.indexOf("diagnosticsRouter.get('/referrals'"));
    expect(routes).toContain("diagnosticsRouter.get('/centers/:id/worklist'");
    expect(routes).toContain("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'");
    expect(routes).toContain("status: 'active'");
    expect(routes).toContain('auditFromReq');
  });

  it('accepts only DICOM AE Title metadata, never PACS credentials or endpoints', () => {
    expect(source).toContain('DIAGNOSTIC_MODALITY_KINDS');
    expect(source).toContain('aeTitle.length > 16');
    expect(source).not.toContain('pacsPassword');
    expect(source).not.toContain('dicomPassword');
  });

  it('keeps partner pricing and cashier handlers unique', () => {
    expect((source.match(/diagnosticsRouter\.patch\('\/centers\/:id\/pricing'/g) || [])).toHaveLength(1);
    expect((source.match(/diagnosticsRouter\.post\('\/centers\/:id\/pricing'/g) || [])).toHaveLength(1);
    expect((source.match(/diagnosticsRouter\.patch\('\/laboratories\/:id\/pricing'/g) || [])).toHaveLength(1);
    expect((source.match(/diagnosticsRouter\.post\('\/laboratories\/:id\/pricing'/g) || [])).toHaveLength(1);
    expect((source.match(/diagnosticsRouter\.post\('\/centers\/:id\/cashier\/collect'/g) || [])).toHaveLength(1);
    expect((source.match(/diagnosticsRouter\.post\('\/laboratories\/:id\/cashier\/collect'/g) || [])).toHaveLength(1);
  });

  it('restricts diagnostic-center status updates to the canonical role-aware workflow', () => {
    expect(source).toContain('authorizeDiagnosticCenterStatusTransition');
    expect(source).toContain('activePartnerRoleKeys(req.user)');
    expect(source).toContain("sameOrgContext(req.user, 'DiagnosticCenter', String(referral.centerId))");
    expect(source).toContain("code: 'DIAGNOSTIC_SCHEDULE_REQUIRED'");
    expect(source).toContain('expectedStatus: referral.status');
    expect(serviceSource).toContain('REFERRAL_STATUS_CONFLICT');
    expect(serviceSource).toContain('where: { id, status: options?.expectedStatus ?? referral.status }');
    expect(workflowSource).toContain("SENT: ['ACCEPTED']");
    expect(workflowSource).toContain("ACCEPTED: ['SCHEDULED']");
    expect(workflowSource).toContain("PATIENT_ARRIVED: ['IN_PROGRESS']");
    expect(workflowSource).toContain('DIAGNOSTIC_RESULT_SIGN_REQUIRED');
    expect(workflowSource).toContain('DIAGNOSTIC_RESULT_UNSIGNED');
  });

  it('exposes center-only detail cards with audit history, not a broad clinic query', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:centerId/worklist/:referralId'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'", start);
    const detailRoute = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(detailRoute).toContain("sameOrgContext(req.user, 'DiagnosticCenter', centerId)");
    expect(detailRoute).toContain('where: { id: referralId, centerId }');
    expect(detailRoute).toContain("where: { entity: 'referral', entityId: referralId }");
    expect(detailRoute).toContain('svc.getReferral(referralId)');
    expect(detailRoute).toContain('events');
  });

  it('minimizes patient names and finance fields using effective permissions in the worklist', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist'");
    const end = source.indexOf("diagnosticsRouter.get('/centers/:centerId/worklist/:referralId'", start);
    const worklistRoute = source.slice(start, end);
    expect(worklistRoute).toContain("hasPartnerScopedPermission(req.user, 'medical.read')");
    expect(worklistRoute).toContain("hasPartnerScopedPermission(req.user, 'billing.read')");
    expect(worklistRoute).toContain("patientName: 'Пациент'");
    expect(worklistRoute).toContain('redactPartnerReferralFinancials');
    expect(worklistRoute).not.toContain('partnerRoleKeysHavePermission(roleKeys,');
    expect(worklistRoute).not.toContain('canReadDiagnosticCenterClinicalDetail(roleKeys)');
  });

  it('checks the clinical-detail capability before fetching the full referral payload', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:centerId/worklist/:referralId'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'", start);
    const detailRoute = source.slice(start, end);
    expect(detailRoute).toContain('canReadDiagnosticCenterClinicalDetail(roleKeys)');
    expect(detailRoute.indexOf('canReadDiagnosticCenterClinicalDetail')).toBeLessThan(detailRoute.indexOf('svc.getReferral(referralId)'));
  });


  it('scopes diagnostic referral worklists, details and assignment mutations to the active branch', () => {
    const worklistStart = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist'");
    const detailStart = source.indexOf("diagnosticsRouter.get('/centers/:centerId/worklist/:referralId'");
    const assignStart = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'");
    const modalityStart = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'", assignStart);
    const worklistRoute = source.slice(worklistStart, detailStart);
    const detailRoute = source.slice(detailStart, assignStart);
    const assignRoute = source.slice(assignStart, modalityStart);

    expect(worklistRoute).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(worklistRoute).toContain('resolveDiagnosticCenterReferralIds(centerId, centerAccess)');
    expect(worklistRoute).toContain('referralIds');
    expect(detailRoute).toContain('resolveDiagnosticCenterReferralIds(centerId, centerAccess)');
    expect(detailRoute.indexOf('scopedReferralIds.includes(referralId)')).toBeLessThan(detailRoute.indexOf('svc.getReferral(referralId)'));
    expect(assignRoute).toContain('resolveDiagnosticCenterReferralIds(centerId, centerAccess)');
    expect(assignRoute.indexOf('scopedReferralIds.includes(referralId)')).toBeLessThan(assignRoute.indexOf('prisma.$transaction'));
    expect(source).toContain('booking."branch_id" = ${access.branchId}');
    expect(source).toContain('link."referral_id"');
    expect(source).toContain('FROM "operators" AS operator');
    expect(source).toContain('FROM "radiologists" AS radiologist');
    expect(source).toContain('member."branchId" = ${access.branchId}');
    expect(source).toContain('SELECT COUNT(*)');
    expect(source).toContain('NOT EXISTS (');
    expect(serviceSource).toContain('if (opts.referralIds !== undefined) where.id = { in: opts.referralIds };');
  });

  it('scopes center referral catalog and dashboard to the active referral allow-list', () => {
    const listStart = source.indexOf("diagnosticsRouter.get('/referrals'");
    const listEnd = source.indexOf("diagnosticsRouter.post('/referrals'", listStart);
    const listRoute = source.slice(listStart, listEnd);
    expect(listRoute).toContain('resolveCenterBookingAccess(req.user, scope.centerId)');
    expect(listRoute).toContain('resolveDiagnosticCenterReferralIds(scope.centerId, centerAccess)');
    expect(listRoute).toContain('referralIds: centerReferralIds');

    const dashboardStart = source.indexOf("diagnosticsRouter.get('/dashboard'");
    const dashboardEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/ai-result'", dashboardStart);
    const dashboardRoute = source.slice(dashboardStart, dashboardEnd);
    expect(dashboardRoute).toContain('resolveCenterBookingAccess(req.user, requestedScope.centerId)');
    expect(dashboardRoute).toContain('resolveDiagnosticCenterReferralIds(requestedScope.centerId, centerAccess)');
    expect(dashboardRoute).toContain('referralIds: centerReferralIds');

    const listServiceStart = serviceSource.indexOf('export async function listReferrals');
    const listServiceEnd = serviceSource.indexOf('export async function getReferral', listServiceStart);
    const listService = serviceSource.slice(listServiceStart, listServiceEnd);
    expect(listService).toContain('referralIds?: string[]');
    expect(listService).toContain('if (opts.referralIds !== undefined) where.id = { in: opts.referralIds };');
  });

  it('enforces effective permissions for diagnostic-center catalog, worklist equipment and payment mutations', () => {
    const pricingStart = source.indexOf("diagnosticsRouter.patch('/centers/:id/pricing'");
    const laboratoryPricingStart = source.indexOf("diagnosticsRouter.patch('/laboratories/:id/pricing'", pricingStart);
    const centerPricingRoutes = source.slice(pricingStart, laboratoryPricingStart);
    expect(centerPricingRoutes).toContain('canManageDiagnosticCenterCatalog(req.user, String(req.params.id))');

    const modalityCatalogStart = source.indexOf("diagnosticsRouter.post('/centers/:id/modalities'");
    const laboratoryTestsStart = source.indexOf("diagnosticsRouter.get('/laboratories/:id/tests'", modalityCatalogStart);
    const centerModalityCatalogRoutes = source.slice(modalityCatalogStart, laboratoryTestsStart);
    expect(centerModalityCatalogRoutes).toContain('canManageDiagnosticCenterCatalog(req.user, centerId)');
    const modalityReadStart = source.indexOf("diagnosticsRouter.get('/centers/:id/modalities'");
    const modalityReadEnd = source.indexOf("diagnosticsRouter.post('/centers/:id/modalities'", modalityReadStart);
    expect(source.slice(modalityReadStart, modalityReadEnd))
      .toContain("hasDiagnosticCenterPermission(req.user, centerId, 'diagnostics.read')");

    const worklistModalityStart = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'");
    const worklistModalityEnd = source.indexOf("diagnosticsRouter.get('/centers/:id/modalities'", worklistModalityStart);
    const worklistModalityRoute = source.slice(worklistModalityStart, worklistModalityEnd);
    expect(worklistModalityRoute).toContain('hasCenterBookingWriteAccess(centerAccess)');
    expect(worklistModalityRoute).toContain('hasPartnerManagementSuffix(worklistManagerRoles, false)');

    const paymentStart = source.indexOf("diagnosticsRouter.post('/centers/:id/cashier/collect'");
    const paymentEnd = source.indexOf("diagnosticsRouter.post('/laboratories/:id/cashier/collect'", paymentStart);
    const paymentRoute = source.slice(paymentStart, paymentEnd);
    expect(paymentRoute).toContain('hasCenterBookingClinicalReadAccess(centerAccess)');
    expect(paymentRoute).toContain('hasCenterBookingFinanceManageAccess(centerAccess)');
  });

  it('applies diagnostic-center branch scope to direct referral and file operations', () => {
    const accessStart = source.indexOf('export function requireReferralAccess');
    const accessEnd = source.indexOf('export async function authorizeReferralListScope', accessStart);
    const accessMiddleware = source.slice(accessStart, accessEnd);
    expect(accessMiddleware).toContain('resolveCenterBookingAccess(req.user, referral.centerId)');
    expect(accessMiddleware).toContain("centerAccess.permissions.includes('diagnostics.read')");
    const partnerPermissionStart = source.indexOf('async function hasPartnerScopedPermission');
    const partnerPermissionEnd = source.indexOf('async function hasDiagnosticCenterPermission', partnerPermissionStart);
    const partnerPermissionHelper = source.slice(partnerPermissionStart, partnerPermissionEnd);
    expect(partnerPermissionHelper).toContain("organizationType || '').toUpperCase() === 'DIAGNOSTIC_CENTER'");
    expect(partnerPermissionHelper).toContain('resolveCenterBookingAccess(user, centerId)');
    expect(partnerPermissionHelper).toContain('access.permissions.includes(permission)');
    expect(accessMiddleware).toContain("hasPartnerScopedPermission(req.user, 'lab.read')");
    expect(accessMiddleware).toContain('resolveDiagnosticCenterReferralIds(referral.centerId, centerAccess)');
    const scopedAccessCheck = accessMiddleware.indexOf('scopedReferralIds.includes(String(id))');
    const centerScopedNext = accessMiddleware.indexOf('return next();', scopedAccessCheck);
    expect(scopedAccessCheck).toBeGreaterThanOrEqual(0);
    expect(centerScopedNext).toBeGreaterThan(scopedAccessCheck);

    const modalityStart = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'");
    const modalityEnd = source.indexOf("diagnosticsRouter.get('/centers/:id/modalities'", modalityStart);
    const modalityRoute = source.slice(modalityStart, modalityEnd);
    expect(modalityRoute).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(modalityRoute).toContain('resolveDiagnosticCenterReferralIds(centerId, centerAccess)');
    expect(modalityRoute).toContain('hasCenterBookingWriteAccess(centerAccess)');
    expect(modalityRoute).toContain('hasPartnerManagementSuffix(worklistManagerRoles, false)');
    expect(modalityRoute.indexOf('scopedReferralIds.includes(referralId)')).toBeLessThan(modalityRoute.indexOf('prisma.referral.update'));

    const cashierStart = source.indexOf("diagnosticsRouter.post('/centers/:id/cashier/collect'");
    const cashierEnd = source.indexOf("diagnosticsRouter.delete('/referrals/:id'", cashierStart);
    const cashierRoute = source.slice(cashierStart, cashierEnd);
    expect(cashierRoute).toContain('hasCenterBookingClinicalReadAccess(centerAccess)');
    expect(cashierRoute).toContain('hasCenterBookingFinanceManageAccess(centerAccess)');
    expect(cashierRoute).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(cashierRoute).toContain('resolveDiagnosticCenterReferralIds(centerId, centerAccess)');
    expect(cashierRoute.indexOf('scopedReferralIds.includes(referralId)')).toBeLessThan(cashierRoute.indexOf('tx.referral.updateMany'));
    expect(cashierRoute).toContain("action: 'diagnostics.center.cashier.collect'");
    expect(cashierRoute).toContain('await auditFromReq(req');
    expect(cashierRoute).toContain('await prisma.$transaction');
    expect(cashierRoute).toContain("hasPartnerScopedPermission(req.user, 'patients.read')");
    expect(cashierRoute).toContain('return res.status(500)');
    expect(cashierRoute).toContain('safeErrorKind(error)');
    expect(cashierRoute).not.toContain('e.message');

    const labCashierStart = source.indexOf("diagnosticsRouter.post('/laboratories/:id/cashier/collect'");
    const labCashierEnd = source.indexOf("diagnosticsRouter.delete('/referrals/:id'", labCashierStart);
    const labCashierRoute = source.slice(labCashierStart, labCashierEnd);
    expect(labCashierRoute).toContain('where: { id: referralId, labId: req.params.id, paid: false }');
    expect(labCashierRoute).toContain("action: 'diagnostics.laboratory.cashier.collect'");
    expect(labCashierRoute).toContain('await auditFromReq(req');
    expect(labCashierRoute).toContain('redactPartnerReferralForList');
    expect(labCashierRoute).toContain('canReadClinical: false');
    expect(labCashierRoute).toContain("hasPartnerScopedPermission(req.user, 'patients.read')");
    expect(labCashierRoute).toContain('return res.status(500)');
    expect(labCashierRoute).toContain('safeErrorKind(error)');
    expect(labCashierRoute).not.toContain('e.message');

    const markPaidStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/mark-paid'");
    const markPaidEnd = source.indexOf("diagnosticsRouter.post('/centers/:id/cashier/collect'", markPaidStart);
    const markPaidRoute = source.slice(markPaidStart, markPaidEnd);
    expect(markPaidRoute).toContain('await prisma.$transaction');
    expect(markPaidRoute).toContain('tx.referral.updateMany');
    expect(markPaidRoute).toContain('clinicId: referralScope.clinicId');
    expect(markPaidRoute).toContain("action: 'diagnostics.referral.mark_paid'");
    expect(markPaidRoute).toContain("hasPartnerScopedPermission(req.user, 'patients.read')");
    expect(markPaidRoute).toContain("select: { clinicId: true, centerId: true, labId: true, cost: true, partnerPriceMinorSnapshot: true }");
    expect(markPaidRoute).toContain('const isClinicOnlyReferral = !referralScope.centerId && !referralScope.labId;');
    expect(markPaidRoute).toContain('isActiveClinicContext(req.user, clinicId)');
    expect(markPaidRoute).toContain("hasClinicScopedPermission(req.user, clinicId, 'billing.manage')");
    expect(markPaidRoute).toContain("hasClinicScopedPermission(req.user, clinicId, 'medical.read')");
    expect(markPaidRoute).toContain("hasClinicScopedPermission(req.user, clinicId, 'patients.read')");
    expect(markPaidRoute).toContain('redactPartnerReferralForList(data, access)');
    expect(markPaidRoute).not.toContain('canReadClinical: true, canReadFinance: true');
    expect(markPaidRoute).toContain('return res.status(500)');
    expect(markPaidRoute).toContain('safeErrorKind(error)');
    expect(markPaidRoute).not.toContain('e.message');

    const fileDeleteStart = source.indexOf("diagnosticsRouter.delete('/referral-files/:id'");
    const fileDeleteEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/comments'", fileDeleteStart);
    const fileDeleteRoute = source.slice(fileDeleteStart, fileDeleteEnd);
    expect(fileDeleteRoute).toContain('resolveCenterBookingAccess(req.user, String(referral.centerId))');
    expect(fileDeleteRoute).toContain('centerReferralIds.includes(file.referralId)');
    expect(fileDeleteRoute).toContain("hasPartnerScopedPermission(req.user, 'files.write')");
    expect(fileDeleteRoute).toContain('canManageOtherCenterFiles');

    const statusStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/status'");
    const statusEnd = source.indexOf("diagnosticsRouter.get('/referrals/:id/files/:fileId/download-url'", statusStart);
    const statusRoute = source.slice(statusStart, statusEnd);
    expect(statusRoute).toContain("hasPartnerScopedPermission(req.user, 'diagnostics.write')");

    const signStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/results/sign'");
    const signEnd = source.indexOf('\n});', signStart) + 4;
    const signRoute = source.slice(signStart, signEnd);
    expect(signRoute).toContain("hasPartnerScopedPermission(req.user, 'diagnostics.write')");
    expect(signRoute).toContain("hasPartnerScopedPermission(req.user, 'lab.write')");

    const amendStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/results/amend'");
    const amendEnd = source.indexOf('\n});', amendStart) + 4;
    const amendRoute = source.slice(amendStart, amendEnd);
    expect(amendRoute).toContain("hasPartnerScopedPermission(req.user, 'diagnostics.write')");

    const commentsStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/comments'");
    const commentsEnd = source.indexOf("diagnosticsRouter.get('/dashboard'", commentsStart);
    const commentsRoute = source.slice(commentsStart, commentsEnd);
    expect(commentsRoute).toContain("access.permissions.includes('diagnostics.write')");
    expect(commentsRoute).toContain("hasPartnerScopedPermission(req.user, 'lab.write')");
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/comments', requireReferralAccess(true)");
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/files/upload', requireReferralAccess(true)");
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/results/sign', requireReferralAccess(true)");
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/results/amend', requireReferralAccess(true)");
    expect(source).toContain("diagnosticsRouter.get('/referrals/:id', requireReferralAccess(true)");
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/status', requireReferralAccess(true)");
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/mark-paid', requireReferralAccess(true)");
  });

  it('lists center personnel only to managers in the active diagnostic-center context', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist/staff'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'", start);
    const route = source.slice(start, end);
    expect(route).toContain("sameOrgContext(req.user, 'DiagnosticCenter', centerId)");
    expect(route).toContain('activePartnerRoleKeys(req.user)');
    expect(route).toContain('canManageDiagnosticCenterTeamRoleKeys(roleKeys)');
    expect(route).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(route).toContain('scopeType: true');
    expect(route).toContain('scopeId: true');
    expect(route).not.toContain("centerAccess.scope === 'assigned'");
    expect(route).toContain('resolveDiagnosticCenterTeamBranchId(roleKeys');
    expect(route).toContain("if (branchId === null)");
    expect(route).toContain("centerAccess!.permissions.includes('staff.read')");
    expect(route).toContain('branchMemberships:');
    expect(route).toContain('branch: { is: { active: true, organizationId } }');
    expect(route).toContain('userId: { in: branchUserIds }');
    expect(route).toContain("role: { in: ['owner', 'operator', 'radiologist', 'manager', 'admin', 'diagnostic_reception', 'radiology_technician', 'diagnostic_finance', 'diagnostic_quality'] }");
    expect(route).toContain('firstName: member.user.firstName');
    expect(route).toContain('lastName: member.user.lastName');
  });

  it('lets Super Admin read the selected active center roster using its canonical organization scope', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist/staff'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'", start);
    const route = source.slice(start, end);
    expect(route).toContain("req.user?.role === 'SUPERADMIN'");
    expect(route).toContain("originalType: 'DiagnosticCenter'");
    expect(route).toContain('originalId: centerId');
    expect(route).toContain('archivedAt: null');
    expect(route).toContain('active: true');
    expect(route).toContain('organizationId = selectedOrganization.id');
    expect(route).toContain('scopeType: true');
    expect(route).toContain('scopeId: true');
    expect(route).toContain('person: { organizationId, userId: { in: memberUserIds } }');
    expect(route).toContain('scopeType: true');
    expect(route).toContain('scopeId: true');
    const queryStart = route.indexOf('const canonicalAssignments = await prisma.personRole.findMany');
    const queryEnd = route.indexOf('for (const assignment of canonicalAssignments)', queryStart);
    const assignmentQuery = route.slice(queryStart, queryEnd);
    expect(assignmentQuery).not.toContain("scopeType: 'organization'");
    expect(assignmentQuery).not.toContain('scopeId: organizationId');
  });

  it('assigns only center members with a matching organization-scoped IAM role', () => {
    const start = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'", start);
    const route = source.slice(start, end);
    expect(route).toContain("sameOrgContext(req.user, 'DiagnosticCenter', centerId)");
    expect(route).toContain('activePartnerRoleKeys(req.user)');
    expect(route).toContain('canManageDiagnosticCenterTeamRoleKeys(roleKeys)');
    expect(route).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(route).toContain('resolveDiagnosticCenterTeamBranchId(roleKeys');
    expect(route).toContain("if (branchId === null)");
    expect(route).toContain("centerAccess!.permissions.includes('staff.read')");
    expect(route).toContain("centerAccess!.permissions.includes('diagnostics.write')");
    expect(route).toContain('FOR UPDATE');
    expect(route).toContain('tx.diagnosticCenterMember.findFirst');
    expect(route).toContain('tx.personRole.findFirst');
    expect(route).toContain("role: { key: { in: ['operator', 'diagnostic_operator'] } }");
    expect(route).toContain("role: { key: { in: ['radiologist', 'diagnostic_radiologist'] } }");
    expect(route).toContain('centerId, userId: operatorUserId');
    expect(route).toContain('centerId, userId: radiologistUserId');
    expect(route).toContain('tx.operator.upsert');
    expect(route).toContain('tx.radiologist.upsert');
    expect(route).toContain("action: 'diagnostics.worklist.assignees.assign'");
    expect(route).toContain("if (!['SENT', 'ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED', 'IN_PROGRESS'].includes(String(referral.status)))");
  });

  it('keeps one operator and radiologist record per center and reflects assignments in the workflow UI', () => {
    expect(schemaSource).toContain('@@unique([centerId, userId])');
    expect(staffMigration).toContain('operators_centerId_userId_key');
    expect(staffMigration).toContain('radiologists_centerId_userId_key');
    expect(staffMigration).toContain('UPDATE "referrals" AS r');
    expect(worklistUi).toContain('getDiagnosticCenterWorklistStaff');
    expect(worklistUi).toContain('assignDiagnosticCenterWorklistStaff');
    expect(worklistUi).toContain('Оператор исследования');
    expect(worklistUi).toContain('Рентгенолог');
    expect(teamUi).toContain('Сотрудники центра');
    expect(teamUi).toContain("centerStaffQueryKey = ['diagnostics', 'center-worklist-staff', centerId || orgId]");
    expect(teamUi).toContain('queryKey: centerStaffQueryKey');
    expect(teamUi).toContain('invalidateQueries({ queryKey: centerStaffQueryKey })');
  });

  it('keeps team listing and staff assignment manager-only and center/role scoped', () => {
    const listStart = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist/staff'");
    const assignStart = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'");
    const modalityStart = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'", assignStart);
    const listRoute = source.slice(listStart, assignStart);
    const assignRoute = source.slice(assignStart, modalityStart);
    expect(listRoute).toContain("sameOrgContext(req.user, 'DiagnosticCenter', centerId)");
    expect(listRoute).toContain('canManageDiagnosticCenterTeamRoleKeys(roleKeys)');
    expect(listRoute).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(listRoute).toContain('resolveDiagnosticCenterTeamBranchId(roleKeys');
    expect(listRoute).toContain('branchMemberships:');
    expect(assignRoute).toContain("sameOrgContext(req.user, 'DiagnosticCenter', centerId)");
    expect(assignRoute).toContain('canManageDiagnosticCenterTeamRoleKeys(roleKeys)');
    expect(assignRoute).toContain('resolveCenterBookingAccess(req.user, centerId)');
    expect(assignRoute).toContain("centerAccess!.permissions.includes('staff.read')");
    expect(assignRoute).toContain("centerAccess!.permissions.includes('diagnostics.write')");
    expect(assignRoute).toContain('hasCenterBookingStaffWriteAccess(centerAccess!)');
    expect(assignRoute).toContain("эффективного права staff.write или staff.manage");
    expect(assignRoute).toContain('branchMemberships:');
    expect(assignRoute).toContain("role: 'operator'");
    expect(assignRoute).toContain("role: 'radiologist'");
    expect(assignRoute).toContain('tx.personRole.findFirst');
    expect(assignRoute).toContain('auditFromReq(req,');
    expect(assignRoute).toContain("action: 'diagnostics.worklist.assignees.assign'");
    expect(assignRoute).toContain('FOR UPDATE');
  });


  it('maps invited diagnostic specialists to canonical scoped IAM roles and correct person types', () => {
    expect(serviceSource).toContain("operator: 'diagnostic_operator'");
    expect(serviceSource).toContain("radiologist: 'radiologist'");
    expect(serviceSource).toContain("normalizedRole === 'operator' ? 'OPERATOR'");
    expect(serviceSource).toContain("normalizedRole === 'radiologist' ? 'RADIOLOGIST'");
    expect(roleMigration).toContain("'diagnostic_operator'");
    expect(roleMigration).toContain("'diagnostic_radiologist'");
    expect(iamContexts).toContain("diagnostic_radiologist: 'DOCTOR'");
    expect(iamContexts).toContain("diagnostic_operator: 'ASSISTANT'");
  });


  it('requires the assigned radiologist for signing and result release', () => {
    const statusStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/status'");
    const signStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/results/sign'");
    const statusRoute = source.slice(statusStart, signStart);
    const signRoute = source.slice(signStart);
    expect(statusRoute).toContain('isAssignedRadiologist');
    expect(statusRoute).toContain('referral.radiologistId');
    expect(statusRoute).toContain('userId: req.user!.id, active: true');
    expect(signRoute).toContain('referral.radiologistId');
    expect(signRoute).toContain('hasScopedPartnerSignerRole(req.user!, DIAGNOSTIC_RESULT_SIGNER_ROLE_KEYS)');
    expect(signRoute).toContain('userId: req.user!.id, active: true');
    expect(serviceSource).toContain("data.signerScope === 'diagnostic_center'");
    expect(serviceSource).toContain('assignedRadiologist');
    expect(serviceSource).toContain('hasSignerRole');
    expect(worklistUi).toContain('referral.radiologist.user.id === user?.id');
  });

  it('only allows a diagnostic-center radiologist to sign after acquisition and makes the first signature immutable', () => {
    expect(serviceSource).toContain('DIAGNOSTIC_RESULT_STAGE_INVALID');
    expect(serviceSource).toContain('DIAGNOSTIC_RESULT_ALREADY_SIGNED');
    expect(serviceSource).toContain("lockedReferral.status !== 'IN_PROGRESS'");
    expect(serviceSource).toContain('lockedReferral.result?.signedAt');
    expect(serviceSource).toContain('WHERE "id" = ${data.referralId} FOR UPDATE');
    expect(source).toContain('DIAGNOSTIC_RESULT_ALREADY_SIGNED');
    expect(source).toContain('DIAGNOSTIC_RESULT_STAGE_INVALID');
  });
  it('returns already-signed conflict before evaluating a completed referral stage', () => {
    const start = serviceSource.indexOf('export async function saveAndSignResult');
    const end = serviceSource.indexOf('export async function amendDiagnosticCenterResult', start);
    const signing = serviceSource.slice(start, end);
    const preflightSigned = signing.indexOf('if (referralSnapshot.result?.signedAt)');
    const preflightStage = signing.indexOf("if (referralSnapshot.status !== 'IN_PROGRESS')");
    const lockedSigned = signing.indexOf('if (lockedReferral.result?.signedAt)');
    const lockedStage = signing.indexOf("if (data.signerScope === 'diagnostic_center' && lockedReferral.status !== 'IN_PROGRESS')");
    expect(preflightSigned).toBeGreaterThanOrEqual(0);
    expect(preflightSigned).toBeLessThan(preflightStage);
    expect(lockedSigned).toBeGreaterThan(lockedStage === -1 ? 0 : -1);
    expect(lockedSigned).toBeLessThan(lockedStage);
  });


  it('separates clinic patient identity, medical detail, and billing access in referral lists', () => {
    const start = source.indexOf("diagnosticsRouter.get('/referrals'");
    const end = source.indexOf("diagnosticsRouter.post('/referrals'", start);
    const route = source.slice(start, end);

    expect(route).toContain("hasClinicScopedPermission(req.user, scope.clinicId, 'patients.read')");
    expect(route).toContain("if (scope.clinicId && !canReadPatient && (q.search || q.patientId))");
    expect(route).toContain('redactPartnerReferralForList(item, access)');
    expect(source).toContain("if (access.canReadPatient === false)");
    expect(source).toContain("delete visible.patient");
    expect(source).toContain("'paid'");
  });

  it('derives clinic and partner medical/file access from canonical scoped role permissions', () => {
    for (const roleKey of ['DOCTOR', 'ASSISTANT', 'OWNER', 'ADMIN', 'MANAGER']) {
      expect(CLINIC_ROLE_BY_KEY[roleKey].permissions).toContain('medical.read');
    }
    for (const roleKey of ['CASHIER', 'ACCOUNTANT', 'RECEPTIONIST']) {
      expect(CLINIC_ROLE_BY_KEY[roleKey].permissions).not.toContain('medical.read');
    }
    expect(CLINIC_ROLE_BY_KEY.RECEPTIONIST.permissions).toContain('patients.read');

    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_OWNER.permissions).toContain('files.read');
    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_OWNER.permissions).toContain('medical.read');
    expect(PARTNER_ROLE_BY_KEY.RADIOLOGIST.permissions).toContain('medical.read');
    expect(source).toContain("DIAGNOSTIC_RADIOLOGIST: 'RADIOLOGIST'");
    expect(source).toContain('canonicalRoleAliases[roleKey] || roleKey');
    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_OPERATOR.permissions).toContain('files.read');
    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_OPERATOR.permissions).not.toContain('medical.read');
    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_RECEPTION.permissions).toContain('files.read');
    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_RECEPTION.permissions).not.toContain('medical.read');
    expect(PARTNER_ROLE_BY_KEY.DIAGNOSTIC_FINANCE.permissions).not.toContain('files.read');
    expect(PARTNER_ROLE_BY_KEY.MEDICAL_LAB_TECHNICIAN.permissions).toContain('files.read');
    expect(PARTNER_ROLE_BY_KEY.MEDICAL_LAB_TECHNICIAN.permissions).not.toContain('medical.read');
    expect(PARTNER_ROLE_BY_KEY.MEDICAL_LAB_DOCTOR.permissions).toContain('medical.read');

    expect(source).toContain('async function hasPartnerScopedPermission');
    expect(source).toContain("permissions.includes(permission)");
    expect(source).toContain('async function canReadClinicDiagnosticFiles');
    expect(source).toContain("role?.permissions.includes('medical.read')");
    expect(source).toContain('async function canReadReferralClinicalFiles');
    expect(source).toContain("hasPartnerScopedPermission(user, 'files.read')");
    expect(source).toContain("hasPartnerScopedPermission(user, 'medical.read')");
    expect(source).toContain('async function canWriteReferralClinicalFiles');
    expect(source).toContain("hasPartnerScopedPermission(user, 'files.write')");
    expect(source).toContain('async function canDeleteClinicDiagnosticFiles');
  });

  it('keeps operational diagnostic-center cards redacted unless the scoped role has medical.read', () => {
    expect(source).toContain('canReadDiagnosticCenterClinicalDetail(roleKeys)');
    expect(source).toContain("await hasPartnerScopedPermission(req.user, 'medical.read')");
    expect(source).toContain('redactPartnerReferralForList(detail, { canReadClinical, canReadFinance, canReadFiles })');
    expect(source).toContain('for (const key of [');
    expect(source).toContain("'patientIin'");
    expect(source).toContain("'allergies'");
    expect(source).toContain("'result'");
    expect(source).toContain("Object.entries(event).filter(([key]) => key !== 'details')");
    expect(source).toContain('canReadReferralMedicalDetail(req.user, scope)');
  });

  it('separates operational detail, clinical detail and attachment permissions in the center worklist', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:centerId/worklist/:referralId'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'", start);
    const route = source.slice(start, end);
    expect(route).toContain('canReadDiagnosticCenterClinicalDetail(roleKeys)');
    expect(route).toContain("await hasPartnerScopedPermission(req.user, 'medical.read')");
    expect(route).toContain('redactPartnerReferralForList(detail, { canReadClinical, canReadFinance, canReadFiles })');
    expect(route).toContain("canReadFiles");
    expect(source).toContain("CENTER_RECEPTION: 'DIAGNOSTIC_RECEPTION'");
    expect(source).toContain("RECEPTION: 'DIAGNOSTIC_RECEPTION'");
    expect(source).toContain("DIAGNOSTIC_RADIOLOGIST: 'RADIOLOGIST'");
  });

  it('requires files.write for diagnostic attachment uploads and never returns internal S3 keys', () => {
    const uploadStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/files/upload'");
    const legacyStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/files'", uploadStart);
    const deleteStart = source.indexOf("diagnosticsRouter.delete('/referral-files/:id'", legacyStart);
    const multipartRoute = source.slice(uploadStart, legacyStart);
    const legacyRoute = source.slice(legacyStart, deleteStart);
    expect(multipartRoute).toContain('canWriteReferralClinicalFiles(req.user, referral)');
    expect(legacyRoute).toContain('canWriteReferralClinicalFiles(req.user, referral)');
    expect(multipartRoute).toContain('downloadAvailable: true');
    expect(legacyRoute).toContain('downloadAvailable: true');
    expect(multipartRoute).not.toContain('fileUrl: data.fileUrl');
    expect(legacyRoute).not.toContain('fileUrl: data.fileUrl');
  });

  it('issues fresh short-lived diagnostic attachment URLs only after scoped clinical access', () => {
    const start = source.indexOf("diagnosticsRouter.get('/referrals/:id/files/:fileId/download-url'");
    const end = source.indexOf("diagnosticsRouter.post('/referrals/:id/files/upload'", start);
    const route = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route).toContain('requireReferralAccess(true)');
    expect(route).toContain('canReadReferralClinicalFiles(req.user, referral)');
    expect(route).toContain('svc.getReferralFileDownloadUrl(referralId, fileId, req.user!.id)');
    expect(route).toContain("code === 'DIAGNOSTIC_STORAGE_UNAVAILABLE' ? 503");

    expect(serviceSource).toContain('export async function getReferralFileDownloadUrl');
    expect(serviceSource).toContain('where: { id: fileId, referralId }');
    expect(serviceSource).toContain('clinics/${referral.clinicId}/diagnostics/${referral.id}/');
    expect(serviceSource).toContain('const expiresInSeconds = 300');
    expect(serviceSource).toContain("action: 'DIAGNOSTIC_FILE_ACCESS_SIGNED'");
    expect(serviceSource).toContain('downloadAvailable: isStorageKey(file.fileUrl || \'\') && storageConfigured()');
    const detailStart = serviceSource.indexOf('export async function getReferral(id: string)');
    const detailEnd = serviceSource.indexOf('export async function createReferral', detailStart);
    expect(serviceSource.slice(detailStart, detailEnd)).not.toContain('signedDownloadUrl(');
    expect(worklistUi).toContain('getDiagnosticReferralFileDownloadUrl');
    expect(worklistUi).toContain('window.location.assign(target)');
  });

  it('parses DICOM Part 10 identifiers and indexes study, series and instances separately from stored pixel bytes', () => {
    expect(source).toContain("import { parseDicomPart10Metadata } from './dicomMetadata.js'");
    expect(source).toContain('dicomMetadata = parseDicomPart10Metadata(file.buffer)');
    expect(source).toContain('dicomMetadata ? { dicomMetadata }');
    expect(source).toContain('data.dicomIndex');
    expect(dicomParserSource).toContain('DICOM Part 10 preamble is missing');
    expect(dicomParserSource).toContain('DICOM file meta SOP identifiers do not match the dataset');
    expect(dicomParserSource).toContain('DICOM_TRANSFER_SYNTAX_UNSUPPORTED');
    expect(dicomParserSource).toContain('TAG.pixelData');
    expect(dicomParserTests).toContain('skips undefined-length metadata sequences');
    expect(dicomParserTests).toContain('supports the standard implicit-VR little-endian');
    expect(dicomParserTests).toContain('rejects media-storage identifiers that disagree with the dataset');
  });

  it('stores PHI-minimized DICOM study/series/SOP metadata against the exact referral file and center', () => {
    expect(schemaSource).toContain('model DiagnosticDicomStudy');
    expect(schemaSource).toContain('model DiagnosticDicomSeries');
    expect(schemaSource).toContain('model DiagnosticDicomInstance');
    expect(schemaSource).toContain('@@unique([centerId, studyInstanceUid])');
    expect(schemaSource).toContain('@@unique([dicomStudyId, seriesInstanceUid])');
    expect(schemaSource).toContain('sopInstanceUid           String   @unique');
    expect(schemaSource).toContain('referralFileId           String   @unique');
    expect(dicomMigration).toContain('CREATE TABLE IF NOT EXISTS "diagnostic_dicom_studies"');
    expect(dicomMigration).toContain('CREATE TABLE IF NOT EXISTS "diagnostic_dicom_series"');
    expect(dicomMigration).toContain('CREATE TABLE IF NOT EXISTS "diagnostic_dicom_instances"');
    expect(serviceSource).toContain('DICOM_STUDY_LINK_CONFLICT');
    expect(serviceSource).toContain('tx.diagnosticDicomSeries.upsert');
    expect(serviceSource).toContain('tx.diagnosticDicomInstance.create');
    expect(serviceSource).toContain('file.dicomInstance ?');
    expect(serviceSource).not.toContain('patientName: metadata.patientName');
    expect(serviceSource).not.toContain('patientId: metadata.patientId');
  });

  it('fails closed for duplicate SOP objects, cross-referral Study UID and final-instance cleanup', () => {
    const uploadStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/files/upload'");
    const legacyStart = source.indexOf("diagnosticsRouter.post('/referrals/:id/files'", uploadStart);
    const uploadRoute = source.slice(uploadStart, legacyStart);
    expect(uploadRoute).toContain("DICOM_STUDY_LINK_CONFLICT");
    expect(uploadRoute).toContain("DICOM_INSTANCE_ALREADY_EXISTS");
    expect(uploadRoute).toContain("const conflict = ['DICOM_STUDY_LINK_CONFLICT'");
    expect(serviceSource).toContain("code: 'DICOM_INSTANCE_ALREADY_EXISTS'");
    expect(serviceSource).toContain('study.referralId !== referral.id');
    expect(serviceSource).toContain('series: { none: {} }');
    expect(serviceSource).toContain('instances: { none: {} }');
    expect(serviceSource).toContain("await deleteObject(storageKey).catch");
  });

  it('deletes referral-file metadata and audit before best-effort object cleanup', () => {
    const start = serviceSource.indexOf('export async function deleteReferralFile');
    const end = serviceSource.indexOf('// ─── Comments ───', start);
    const remove = serviceSource.slice(start, end);
    expect(remove.indexOf('await tx.referralFile.delete')).toBeGreaterThanOrEqual(0);
    expect(remove.indexOf('await tx.referralFile.delete')).toBeLessThan(remove.indexOf('await deleteObject(storageKey)'));
    expect(remove).toContain('objectCleanupScheduled: Boolean(storageKey)');
    expect(remove).toContain('private orphaned S3 object after metadata deletion');
    expect(source).toContain("diagnosticsRouter.delete('/referral-files/:id'");
    const deleteStart = source.indexOf("diagnosticsRouter.delete('/referral-files/:id'");
    const deleteEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/comments'", deleteStart);
    const deleteRoute = source.slice(deleteStart, deleteEnd);
    expect(deleteRoute).toContain('file.uploadedBy === req.user!.id');
    expect(deleteRoute).toContain('canManageDiagnosticCenterTeam(req.user)');
    expect(deleteRoute).toContain('canReadCenterClinicalFiles(req.user, referral.centerId)');
    expect(deleteRoute).toContain('canManageDiagnosticCenterTeam(req.user)');
    expect(deleteRoute).toContain('canManagePartnerDiagnosticFiles(req.user)');
  });

  it('stores signed report versions, backfills legacy signatures and exposes controlled amendments', () => {
    expect(schemaSource).toContain('model DiagnosticResultVersion');
    expect(schemaSource).toContain('versions DiagnosticResultVersion[]');
    expect(schemaSource).toContain('@@unique([diagnosticResultId, version])');
    expect(signedHistoryMigration).toContain('INSERT INTO "diagnostic_result_versions"');
    expect(signedHistoryMigration).toContain('WHERE result."signedAt" IS NOT NULL');
    expect(serviceSource).toContain('tx.diagnosticResultVersion.create');
    expect(serviceSource).toContain('export async function amendDiagnosticCenterResult');
    expect(serviceSource).toContain('changeReason: reason');
    expect(serviceSource).toContain("action: 'DIAGNOSTIC_RESULT_AMENDED'");
    expect(serviceSource).toContain("data: { status: 'COMPLETED', completedAt: now }");
    expect(serviceSource).toContain('versions: { orderBy: { version: \'asc\' } }');
    expect(source).toContain("diagnosticsRouter.post('/referrals/:id/results/amend'");
    expect(source).toContain("sameOrgContext(req.user, 'DiagnosticCenter', referral.centerId)");
    expect(worklistUi).toContain('История подписанных версий');
    expect(worklistUi).toContain('Подписать новую версию и вернуть на повторную передачу');
    expect(worklistUi).toContain('amendDiagnosticResult');
  });


  it('exposes canonical diagnostic-center ownership in the scoped team roster', () => {
    const start = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist/staff'");
    const end = source.indexOf("\n});", start);
    const route = source.slice(start, end);
    expect(route).toContain("isPartnerOrganizationOwnerRole(assignment.role.key, 'DIAGNOSTIC_CENTER')");
    expect(route).toContain('canonicalAssignedUserIds.add(userId)');
    expect(route).toContain('person: { organizationId, userId: { in: memberUserIds } }');
    expect(route).toContain("assignment.scopeType === 'organization'");
    expect(route).toContain('assignment.scopeId === organizationId');
    expect(route).toContain('canonicalAssignedUserIds.has(member.userId)');
    expect(route).toContain('isOwner: canonicalAssignedUserIds.has(member.userId)');
    expect(route).toContain('? canonicalOwnerUserIds.has(member.userId)');
    expect(route).toContain(": String(member.role).toLowerCase() === 'owner'");
    expect(route).toContain('role: member.role');
    expect(teamUi).toContain("canManageInvitations && !member.isOwner && member.role !== 'owner'");
    expect(teamUi).toContain('canManageBranches && !member.isOwner');
    expect(teamUi).toContain("member.isOwner ? 'Владелец' : ROLE_LABELS[member.role] || member.role");
  });


  it('uses execute semantics for the global commission-rule advisory lock', () => {
    expect(source).toContain("await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('commission-rules:diagnostics:global'))`");
    expect(source).not.toContain("await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('commission-rules:diagnostics:global'))`");
  });

});
