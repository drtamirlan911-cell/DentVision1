import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/src/modules/diagnostics/diagnostics.routes.ts'), 'utf8');

describe('diagnostics referral branch enforcement', () => {
  it('loads and applies the shared branch policy to direct referral access', () => {
    expect(source).toContain("diagnosticReferralBranchPolicy.js");
    expect(source).toContain('canAccessReferralBranch');
    expect(source).toContain('branchId: true');
    expect(source).toContain('referralBranchAllowed');
  });

  it('does not allow unauthenticated laboratory creation', () => {
    expect(source).toContain("diagnosticsRouter.post('/laboratories', requireSuperadmin");
  });

  it('passes branch scope into referral list queries', () => {
    expect(source).toContain('referralListBranchIds');
    expect(source).toContain('branchIds');
    expect(source).toContain('Нет доступа к филиалам клиники');
    expect(source).toContain('Нет доступа к активному контексту клиники');
  });

  it('uses the authenticated allow-list plus an exact active legacy clinic assignment', () => {
    const start = source.indexOf('async function referralListBranchIds');
    const end = source.indexOf('export function requireReferralAccess', start);
    const resolver = source.slice(start, end);
    expect(resolver).toContain('resolveTrustedReferralBranchIds(user, clinicId)');
    expect(resolver).toContain('isActiveClinicContext(user, clinicId!)');
    expect(resolver).toContain('assertClinicOrgAccess(user, clinicId!)');
    expect(resolver).toContain('cm."userId" = ${user.id} AND cm."clinicId" = ${clinicId}');
    expect(resolver).toContain('COALESCE(b."active", false)');
    expect(resolver).toContain('WHERE "clinic_id" = ${clinicId} AND "active" = true');
  });


  it('requires active clinic diagnostics permission before returning referral or dashboard data', () => {
    expect(source).toContain("hasClinicScopedPermission(req.user, scope.clinicId, 'diagnostics.read')");
    expect(source).toContain("hasClinicScopedPermission(req.user, requestedScope.clinicId, 'diagnostics.read')");
  });

  it('requires active clinic diagnostics permission for direct referral detail access', () => {
    const start = source.indexOf('export function requireReferralAccess');
    const end = source.indexOf('export async function authorizeReferralListScope', start);
    const guard = source.slice(start, end);
    expect(guard).toContain("hasClinicScopedPermission(req.user!, referral.clinicId, 'diagnostics.read')");
    expect(guard).toContain('Доступ к направлениям диагностики требует diagnostics.read.');
  });

  it('keeps signed diagnostic results behind referral access', () => {
    expect(source).toContain("/referrals/:id/results/sign");
    expect(source).toContain('requireReferralAccess()');
    expect(source).toContain('saveAndSignResult');
  });
  it('uses the original laboratory/diagnostic entity id for partner organization scope', () => {
    expect(source).toContain('organizationOriginalId || user.organizationId');
  });
});


describe('diagnostics dashboard branch scope', () => {
  it('uses the same active branch list as the referral catalog and denies an empty clinic branch scope', () => {
    const start = source.indexOf("diagnosticsRouter.get('/dashboard'");
    const end = source.indexOf("diagnosticsRouter.post('/referrals/:id/ai-result'", start);
    const dashboard = source.slice(start, end);
    expect(dashboard).toContain('const requestedScope = { clinicId: q.clinicId, centerId: q.centerId, labId: q.labId }');
    expect(dashboard).toContain('authorizeReferralListScope(req.user, requestedScope)');
    expect(dashboard).toContain('referralListBranchIds(req.user, requestedScope.clinicId)');
    expect(dashboard).toContain('branchIds !== undefined && branchIds.length === 0');
    expect(dashboard).toContain('svc.getDashboardStats({');
    expect(dashboard).toContain('...(branchIds !== undefined ? { branchIds } : {})');
  });
});


describe('diagnostic referral creation branch binding', () => {
  const start = source.indexOf("diagnosticsRouter.post('/referrals'");
  const end = source.indexOf("diagnosticsRouter.get('/referrals/:id'", start);
  const route = source.slice(start, end);

  it('derives the referral branch from the persisted patient and rejects a client branch pivot', () => {
    expect(route).toContain('const patientBranchId = await patientBranch(patientId, clinicId)');
    expect(route).toContain('resolveReferralBranchId({');
    expect(route).toContain('requestedBranchId: body.branchId ? String(body.branchId) : null');
    expect(route).toContain('branchId: targetBranchId');
  });

  it('validates an explicitly assigned doctor against the patient branch', () => {
    expect(route).toContain('resolveClinicBranchAccess({');
    expect(route).toContain('requestedBranchId: targetBranchId');
    expect(route).toContain('doctorBranchAccess.allowedBranchIds.includes(targetBranchId)');
    expect(route).toContain('Указанный врач не имеет доступа к филиалу пациента');
  });
});


describe('clinic diagnostics response redaction', () => {
  it('redacts referral-list PHI separately from diagnostics.read and patients.read', () => {
    const start = source.indexOf("diagnosticsRouter.get('/referrals'");
    const end = source.indexOf("diagnosticsRouter.post('/referrals'", start);
    const route = source.slice(start, end);

    expect(route).toContain("hasClinicScopedPermission(req.user, scope.clinicId, 'diagnostics.read')");
    expect(route).toContain("hasClinicScopedPermission(req.user, scope.clinicId, 'patients.read')");
    expect(route).toContain('canReadClinical: await canReadClinicDiagnosticFiles(req.user, { clinicId: scope.clinicId! })');
    expect(route).toContain('redactPartnerReferralForList(item, access)');
  });

  it('redacts recent clinic dashboard referrals for roles without medical.read', () => {
    const start = source.indexOf("diagnosticsRouter.get('/dashboard'");
    const end = source.indexOf("diagnosticsRouter.post('/referrals/:id/ai-result'", start);
    const route = source.slice(start, end);

    expect(route).toContain('canReadClinical: await canReadClinicDiagnosticFiles(req.user, { clinicId: requestedScope.clinicId! })');
    expect(route).toContain('redactPartnerDashboardStats(stats, clinicAccess!)');
  });
});


describe('diagnostic-center referral branch isolation', () => {
  it('keeps the center branch separate from the clinic-owned referral branch', () => {
    const accessStart = source.indexOf('async function canAccessCenterReferralInScope');
    const accessEnd = source.indexOf('async function', accessStart + 20);
    const access = source.slice(accessStart, accessEnd);
    expect(source).toContain('centerBranchId: true');
    expect(access).toContain('resolveCenterReferralScopeForUser');
    expect(access).toContain('referral.centerBranchId === scopeWhere.centerBranchId');
    expect(access).toContain('radiologistScope.is.userId');
    expect(source).toContain('centerBranchId: true');
    expect(source).toContain('centerReferralScopeWhere');
    expect(source).toContain('centerBranchId: branchId');
  });

  it('uses one effective mixed-role resolver for queue, list, dashboard and direct referral access', () => {
    expect(source).toContain('async function resolveCenterReferralScopeForUser');
    expect(source).toContain('resolveDiagnosticCenterTeamBranchId(roleKeys');
    expect(source).toContain('canManageDiagnosticCenterTeamRoleKeys(roleKeys)');
    const queueStart = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist'");
    const queueEnd = source.indexOf("diagnosticsRouter.get('/centers/:id/worklist/staff'", queueStart);
    expect(source.slice(queueStart, queueEnd)).toContain('resolveCenterReferralScopeForUser');
    const listStart = source.indexOf("diagnosticsRouter.get('/referrals'");
    const listEnd = source.indexOf("diagnosticsRouter.post('/referrals'", listStart);
    expect(source.slice(listStart, listEnd)).toContain('resolveCenterReferralScopeForUser');
    const dashboardStart = source.indexOf("diagnosticsRouter.get('/dashboard'");
    const dashboardEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/ai-result'", dashboardStart);
    expect(source.slice(dashboardStart, dashboardEnd)).toContain('resolveCenterReferralScopeForUser');
    expect(source).toContain('canAccessCenterReferralInScope(req.user, referral)');
  });

  it('binds a new clinic referral to a validated receiving-center branch without overwriting the clinic branch', () => {
    const start = source.indexOf("diagnosticsRouter.post('/referrals'");
    const end = source.indexOf("diagnosticsRouter.get('/referrals/:id'", start);
    const createRoute = source.slice(start, end);
    expect(createRoute).toContain('resolvePublicCenterBookingBranch');
    expect(createRoute).toContain('body.centerBranchId');
    expect(createRoute).toContain('centerBranchId, doctorId');
    expect(createRoute).toContain('branchId: targetBranchId');
  });

  it('allows only safe one-time assignment of a legacy referral center branch', () => {
    const start = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/branch'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'", start);
    const route = source.slice(start, end);
    expect(route).toContain('resolvePublicCenterBookingBranch');
    expect(route).toContain('centerBranchId: null');
    expect(route).toContain("if (referral.centerBranchId) return { kind: 'already_assigned' as const }");
    expect(route).toContain('referral.operatorId || referral.radiologistId');
    expect(route).toContain('diagnostics.referral.center_branch.assign');
  });

  it('scopes cashier and file actions to effective financial or clinical permissions', () => {
    const cashierStart = source.indexOf("diagnosticsRouter.post('/centers/:id/cashier/collect'");
    const cashierEnd = source.indexOf("diagnosticsRouter.post('/laboratories/:id/cashier/collect'", cashierStart);
    const cashier = source.slice(cashierStart, cashierEnd);
    expect(cashier).toContain("centerAccess?.permissions.includes('billing.manage')");
    expect(cashier).not.toContain('canAccessCenterReferralInScope');
    const fileStart = source.indexOf("diagnosticsRouter.delete('/referral-files/:id'");
    const fileEnd = source.indexOf("diagnosticsRouter.post('/referrals/:id/comments'", fileStart);
    const file = source.slice(fileStart, fileEnd);
    expect(file).toContain('canAccessCenterReferralInScope(req.user, referral)');
    expect(file).toContain('canReadCenterClinicalFiles(req.user, referral.centerId)');
  });
});
