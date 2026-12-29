import { describe, expect, it, vi } from 'vitest';
vi.mock('../lib/resolvePermissions.js', () => ({
  resolveUserPermissionPolicy: vi.fn(async (_userId: string, _scopeId: string | undefined, fallbackRole?: string) => ({
    permissions: fallbackRole === 'OWNER' ? ['bi.read'] : [],
    denied: [],
  })),
}));

import { requireBiDashboardAccess, requireClinicBiAccess, requireMinRole, requirePlatformAdmin, requirePlatformOwner, requireSuperAdminOperator, requireSuperadmin } from './rbac.js';

function request(role: string, organizationId?: string) {
  return {
    method: 'GET',
    path: '/bi',
    body: {},
    user: {
      id: 'test-user',
      role,
      ...(organizationId ? { organizationId, clinicId: organizationId, organizationType: 'CLINIC' } : {}),
    },
  } as any;
}

function response() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  return { status, json } as any;
}

describe('platform owner / tenant role boundary', () => {
  it('does not inherit clinic OWNER, ADMIN or SUPERADMIN minimum-role checks', () => {
    for (const required of ['OWNER', 'ADMIN', 'SUPERADMIN'] as const) {
      const req = request('PLATFORM_OWNER');
      const res = response();
      const next = vi.fn();

      requireMinRole(required as any)(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('can satisfy only an explicit PLATFORM_OWNER minimum-role check', () => {
    const req = request('PLATFORM_OWNER');
    const res = response();
    const next = vi.fn();

    requireMinRole('PLATFORM_OWNER' as any)(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
  it.each(['SUPERADMIN', 'OWNER', 'ADMIN', 'MANAGER', 'DOCTOR', 'ASSISTANT'])(
    'does not let %s satisfy a PLATFORM_OWNER minimum-role check',
    (role) => {
      const req = request(role);
      const res = response();
      const next = vi.fn();

      requireMinRole('PLATFORM_OWNER' as any)(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    },
  );

  it('denies PLATFORM_OWNER from the clinic BI dashboard even with a legacy clinic assignment', async () => {
    const platformOwnerReq = request('PLATFORM_OWNER', 'clinic-legacy-assignment');

    const dashboardRes = response();
    const dashboardNext = vi.fn();
    await requireBiDashboardAccess(platformOwnerReq, dashboardRes, dashboardNext);
    expect(dashboardRes.status).toHaveBeenCalledWith(403);
    expect(dashboardNext).not.toHaveBeenCalled();

    const clinicBiRes = response();
    const clinicBiNext = vi.fn();
    await requireClinicBiAccess(platformOwnerReq, clinicBiRes, clinicBiNext);
    expect(clinicBiRes.status).toHaveBeenCalledWith(403);
    expect(clinicBiNext).not.toHaveBeenCalled();
  });

  it('preserves clinic OWNER and SUPERADMIN access to the shared BI dashboard', async () => {
    const clinicOwnerReq = request('OWNER', 'clinic-canonical-scope');
    const clinicOwnerRes = response();
    const clinicOwnerNext = vi.fn();
    await requireBiDashboardAccess(clinicOwnerReq, clinicOwnerRes, clinicOwnerNext);
    expect(clinicOwnerNext).toHaveBeenCalledTimes(1);
    expect(clinicOwnerRes.status).not.toHaveBeenCalled();

    const superAdminReq = request('SUPERADMIN');
    const superAdminRes = response();
    const superAdminNext = vi.fn();
    await requireBiDashboardAccess(superAdminReq, superAdminRes, superAdminNext);
    expect(superAdminNext).toHaveBeenCalledTimes(1);
    expect(superAdminRes.status).not.toHaveBeenCalled();
  });

  it('allows aggregate platform oversight but denies operational and owner-only boundaries', () => {
    const ownerReq = request('PLATFORM_OWNER');
    const overviewRes = response();
    const overviewNext = vi.fn();
    requirePlatformAdmin(ownerReq, overviewRes, overviewNext);
    expect(overviewNext).toHaveBeenCalledTimes(1);
    expect(overviewRes.status).not.toHaveBeenCalled();

    const operatorRes = response();
    const operatorNext = vi.fn();
    requireSuperAdminOperator(ownerReq, operatorRes, operatorNext);
    expect(operatorRes.status).toHaveBeenCalledWith(403);
    expect(operatorNext).not.toHaveBeenCalled();

    const superAdminReq = request('SUPERADMIN');
    const ownerOnlyRes = response();
    const ownerOnlyNext = vi.fn();
    requirePlatformOwner(superAdminReq, ownerOnlyRes, ownerOnlyNext);
    expect(ownerOnlyRes.status).toHaveBeenCalledWith(403);
    expect(ownerOnlyNext).not.toHaveBeenCalled();
  });

  it.each(['OWNER', 'PLATFORM_OWNER'])('does not let %s enter Super Admin operations', (role) => {
    const req = request(role);
    const res = response();
    const next = vi.fn();

    requireSuperadmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});