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

  it('hides out-of-branch assignment targets before checking staff write grants', () => {
    const start = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/assignees'");
    const end = source.indexOf("diagnosticsRouter.patch('/centers/:centerId/worklist/:referralId/modality'", start);
    const route = source.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(route.indexOf('resolveDiagnosticCenterReferralIds')).toBeGreaterThanOrEqual(0);
    expect(route.indexOf('resolveDiagnosticCenterReferralIds')).toBeLessThan(route.indexOf('hasCenterBookingStaffWriteAccess'));
    expect(route).toContain("return res.status(404).json({ ok: false, error: 'Исследование не найдено в активном филиале центра' })");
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
