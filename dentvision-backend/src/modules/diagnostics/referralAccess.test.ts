import { beforeEach, describe, expect, it, vi } from 'vitest';

const { referralFindUnique, assertOrgAccess, assertClinicOrgAccess, queryRaw, resolveClinicBranchAccess, resolveClinicAccess, resolveOrganizationIdForClinic, resolveUserPermissions, resolveUserPermissionOverrides, permissionAllowedWithOverrides, personRoleFindMany, resolveCenterBookingAccess } = vi.hoisted(() => ({
  referralFindUnique: vi.fn(),
  assertOrgAccess: vi.fn(),
  assertClinicOrgAccess: vi.fn(),
  queryRaw: vi.fn(),
  resolveClinicBranchAccess: vi.fn(),
  resolveClinicAccess: vi.fn(),
  resolveOrganizationIdForClinic: vi.fn(),
  resolveUserPermissions: vi.fn(),
  resolveUserPermissionOverrides: vi.fn(),
  permissionAllowedWithOverrides: vi.fn(),
  personRoleFindMany: vi.fn(),
  resolveCenterBookingAccess: vi.fn(),
}));

vi.mock('../../lib/prisma.js', () => ({
  default: {
    referral: { findUnique: referralFindUnique },
    personRole: { findMany: personRoleFindMany },
    $queryRaw: queryRaw,
  },
}));
vi.mock('../../lib/orgContext.js', () => ({ assertOrgAccess, assertClinicOrgAccess, resolveClinicAccess, resolveOrganizationIdForClinic }));
vi.mock('../../lib/clinicBranchAccess.js', () => ({ resolveClinicBranchAccess }));
vi.mock('../../lib/resolvePermissions.js', () => ({ resolveUserPermissions, resolveUserPermissionOverrides, permissionAllowedWithOverrides }));
vi.mock('../public/diagnosticCenterBookingAccess.js', () => ({ resolveCenterBookingAccess }));

import { authorizeReferralListScope, redactPartnerDashboardStats, redactPartnerReferralForList, requireReferralAccess } from './diagnostics.routes.js';

beforeEach(() => {
  vi.clearAllMocks();
  queryRaw.mockResolvedValue([{ branch_id: 'branch-1', id: 'branch-1' }]);
  resolveClinicAccess.mockResolvedValue({ role: 'DOCTOR' });
  resolveOrganizationIdForClinic.mockResolvedValue('org-1');
  resolveUserPermissions.mockResolvedValue(['diagnostics.read']);
  resolveUserPermissionOverrides.mockResolvedValue({ allowed: [], denied: [] });
  permissionAllowedWithOverrides.mockImplementation((_permission: string, baseAllowed: boolean, overrides: { allowed: string[]; denied: string[] }) => {
    if (overrides.denied.includes(_permission)) return false;
    return baseAllowed || overrides.allowed.includes(_permission);
  });
  personRoleFindMany.mockResolvedValue([]);
  resolveCenterBookingAccess.mockResolvedValue({
    scope: 'organization',
    organizationId: 'center-1',
    roleKeys: ['DIAGNOSTIC_OWNER'],
    permissions: ['diagnostics.read'],
  });
  resolveClinicBranchAccess.mockResolvedValue({
    roleScope: 'ASSIGNED',
    branchId: 'branch-1',
    allowedBranchIds: ['branch-1'],
  });
});

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

function clinicUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'u1', role: 'DOCTOR', clinicId: 'clinic-1',
    organizationId: 'org-1', organizationType: 'CLINIC', organizationOriginalId: 'clinic-1',
    branchId: 'branch-1', branchIds: ['branch-1'], assignedBranchId: 'branch-1',
    ...overrides,
  };
}

describe('requireReferralAccess middleware', () => {
  const referral = { clinicId: 'clinic-1', branchId: 'branch-1', doctorId: 'doc-1', centerId: 'center-1', labId: null };

  it('admits SUPERADMIN unconditionally', async () => {
    referralFindUnique.mockResolvedValueOnce(referral);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: { id: 'someone', role: 'SUPERADMIN' } };
    const res = mockRes(); const next = vi.fn();
    await requireReferralAccess()(req, res, next);
    expect(next).toHaveBeenCalledOnce(); expect(assertOrgAccess).not.toHaveBeenCalled(); expect(res.status).not.toHaveBeenCalled();
  });
  it('admits the referring doctor within the assigned branch', async () => {
    referralFindUnique.mockResolvedValueOnce(referral);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: clinicUser({ id: 'doc-1' }) };
    const res = mockRes(); const next = vi.fn();
    await requireReferralAccess()(req, res, next);
    expect(next).toHaveBeenCalledOnce(); expect(assertOrgAccess).not.toHaveBeenCalled();
  });
  it('admits a member of the referring clinic within the assigned branch', async () => {
    referralFindUnique.mockResolvedValueOnce(referral); assertClinicOrgAccess.mockResolvedValueOnce(true);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: clinicUser({ id: 'staff-1', role: 'ASSISTANT' }) };
    const res = mockRes(); const next = vi.fn();
    await requireReferralAccess()(req, res, next);
    expect(next).toHaveBeenCalledOnce(); expect(assertClinicOrgAccess).toHaveBeenCalledWith(req.user, 'clinic-1');
  });
  it('rejects an unrelated user with 403 when includeCenterLab is false', async () => {
    referralFindUnique.mockResolvedValueOnce(referral); assertClinicOrgAccess.mockResolvedValueOnce(false);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: { id: 'center-staff', role: 'DOCTOR', organizationType: 'DIAGNOSTIC_CENTER', organizationId: 'center-1' } };
    const res = mockRes(); const next = vi.fn(); await requireReferralAccess()(req, res, next);
    expect(next).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(403);
  });
  it('admits the executing center staff when includeCenterLab is true', async () => {
    referralFindUnique.mockResolvedValueOnce(referral); assertOrgAccess.mockResolvedValueOnce(false);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: { id: 'center-staff', role: 'DOCTOR', organizationType: 'DIAGNOSTIC_CENTER', organizationId: 'center-1' } };
    const res = mockRes(); const next = vi.fn(); await requireReferralAccess(true)(req, res, next);
    expect(next).toHaveBeenCalledOnce();
  });
  it('rejects staff of a DIFFERENT center even with includeCenterLab true', async () => {
    referralFindUnique.mockResolvedValueOnce(referral); assertOrgAccess.mockResolvedValueOnce(false);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: { id: 'other-center-staff', role: 'DOCTOR', organizationType: 'DIAGNOSTIC_CENTER', organizationId: 'center-99' } };
    const res = mockRes(); const next = vi.fn(); await requireReferralAccess(true)(req, res, next);
    expect(next).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(403);
  });

  it('denies center staff when the effective scoped policy lacks diagnostics.read', async () => {
    referralFindUnique.mockResolvedValueOnce(referral);
    resolveCenterBookingAccess.mockResolvedValueOnce({
      scope: 'organization',
      organizationId: 'center-1',
      roleKeys: ['DIAGNOSTIC_OWNER'],
      permissions: [],
    });
    const req: any = { method: 'GET', params: { id: 'r1' }, user: { id: 'center-staff', role: 'DOCTOR', organizationType: 'DIAGNOSTIC_CENTER', organizationId: 'center-1' } };
    const res = mockRes(); const next = vi.fn();
    await requireReferralAccess(true)(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
  it('admits the executing lab staff when includeCenterLab is true', async () => {
    referralFindUnique.mockResolvedValueOnce({ ...referral, centerId: null, labId: 'lab-1' });
    personRoleFindMany.mockResolvedValueOnce([{ role: { key: 'MEDICAL_LAB_TECHNICIAN' } }]);
    assertClinicOrgAccess.mockResolvedValueOnce(false);
    const req: any = { method: 'GET', params: { id: 'r1' }, user: { id: 'lab-staff', role: 'LAB', organizationType: 'LABORATORY', organizationId: 'lab-1' } };
    const res = mockRes(); const next = vi.fn(); await requireReferralAccess(true)(req, res, next);
    expect(next).toHaveBeenCalledOnce();
  });
  it('returns 404 for a non-existent referral', async () => {
    referralFindUnique.mockResolvedValueOnce(null); const req: any = { method: 'GET', params: { id: 'missing' }, user: { id: 'u1', role: 'DOCTOR' } };
    const res = mockRes(); const next = vi.fn(); await requireReferralAccess()(req, res, next); expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('authorizeReferralListScope', () => {
  it('allows SUPERADMIN with no scope at all', async () => { expect(await authorizeReferralListScope({ id: 'admin', role: 'SUPERADMIN' } as any, {})).toEqual({ ok: true }); });
  it('rejects a non-superadmin query with no scope', async () => { const result = await authorizeReferralListScope({ id: 'u1', role: 'DOCTOR' } as any, {}); expect(result.ok).toBe(false); if (!result.ok) expect(result.status).toBe(400); });
  it('allows a clinicId the caller is a member of', async () => {
    assertClinicOrgAccess.mockResolvedValueOnce(true); const user = clinicUser();
    expect(await authorizeReferralListScope(user, { clinicId: 'clinic-1' })).toEqual({ ok: true }); expect(assertClinicOrgAccess).toHaveBeenCalledWith(user, 'clinic-1');
  });
  it('rejects a clinicId the caller is NOT a member of', async () => { assertClinicOrgAccess.mockResolvedValueOnce(false); const result = await authorizeReferralListScope({ id: 'u1', role: 'DOCTOR' } as any, { clinicId: 'someone-elses-clinic' }); expect(result.ok).toBe(false); if (!result.ok) expect(result.status).toBe(403); });
  it('allows a centerId matching the caller\'s organization context', async () => { const user = { id: 'u1', role: 'DOCTOR', organizationType: 'DIAGNOSTIC_CENTER', organizationId: 'center-1' } as any; expect(await authorizeReferralListScope(user, { centerId: 'center-1' })).toEqual({ ok: true }); });
  it('rejects a centerId that does not match the caller\'s organization', async () => { const result = await authorizeReferralListScope({ id: 'u1', role: 'DOCTOR', organizationType: 'DIAGNOSTIC_CENTER', organizationId: 'center-1' } as any, { centerId: 'center-99' }); expect(result.ok).toBe(false); if (!result.ok) expect(result.status).toBe(403); });
  it('rejects a labId that does not match the caller\'s organization', async () => { const result = await authorizeReferralListScope({ id: 'u1', role: 'LAB', organizationType: 'LABORATORY', organizationId: 'lab-1' } as any, { labId: 'lab-99' }); expect(result.ok).toBe(false); if (!result.ok) expect(result.status).toBe(403); });
});

describe('clinic diagnostics projections', () => {
  const referral = {
    id: 'referral-1',
    status: 'SENT',
    patientId: 'patient-1',
    patientName: 'Patient One',
    patient: { id: 'patient-1', firstName: 'Patient', lastName: 'One' },
    patientIin: '990101123456',
    patientBirth: '1999-01-01',
    patientPhone: '+77010000000',
    allergies: 'penicillin',
    specialNotes: 'clinical note',
    result: 'clinical result',
    files: [{ id: 'file-1' }],
    cost: 25000,
    platformFee: 2500,
    paid: true,
    commissionMinor: '250000',
  };

  it('removes clinical, financial and file data when the active clinic role lacks those permissions', () => {
    const visible = redactPartnerReferralForList(referral, {
      canReadClinical: false,
      canReadFinance: false,
      canReadFiles: false,
      canReadPatient: false,
    });

    expect(visible).toMatchObject({ id: 'referral-1', status: 'SENT' });
    expect(visible.paid).toBe(true);
    for (const key of ['patientId', 'patientName', 'patient', 'patientIin', 'patientBirth', 'patientPhone', 'allergies', 'specialNotes', 'result', 'files', 'cost', 'platformFee', 'commissionMinor']) {
      expect(visible).not.toHaveProperty(key);
    }
  });

  it('preserves authorized clinical, financial and file fields', () => {
    const visible = redactPartnerReferralForList(referral, {
      canReadClinical: true,
      canReadFinance: true,
      canReadFiles: true,
      canReadPatient: true,
    });
    expect(visible).toMatchObject({
      patientId: 'patient-1',
      patientName: 'Patient One',
      patient: { id: 'patient-1', firstName: 'Patient', lastName: 'One' },
      patientIin: '990101123456',
      allergies: 'penicillin',
      result: 'clinical result',
      cost: 25000,
      paid: true,
      files: [{ id: 'file-1' }],
    });
  });


  it('does not expose the linked clinic patient record in a partner operational queue', () => {
    const visible = redactPartnerReferralForList(referral, {
      canReadClinical: false,
      canReadFinance: false,
      canReadFiles: false,
    });

    expect(visible.patientName).toBe('Patient One');
    expect(visible).not.toHaveProperty('patientId');
    expect(visible).not.toHaveProperty('patient');
  });

  it('allows receptionist identity and operational payment state without clinical or monetary details', () => {
    const visible = redactPartnerReferralForList(referral, {
      canReadClinical: false,
      canReadFinance: false,
      canReadFiles: false,
      canReadPatient: true,
    });

    expect(visible).toMatchObject({
      patientId: 'patient-1',
      patientName: 'Patient One',
      patient: { firstName: 'Patient', lastName: 'One' },
      status: 'SENT',
      paid: true,
    });
    for (const key of ['patientIin', 'patientBirth', 'patientPhone', 'allergies', 'specialNotes', 'result', 'files', 'cost', 'platformFee']) {
      expect(visible).not.toHaveProperty(key);
    }
  });

  it('does not return recent referral records in a dashboard without medical.read', () => {
    const visible = redactPartnerDashboardStats(
      { total: 1, recent: [referral] },
      { canReadClinical: false, canReadFinance: false, canReadFiles: false },
    );
    expect(visible.total).toBe(1);
    expect(visible.recent).toEqual([]);
  });
});
