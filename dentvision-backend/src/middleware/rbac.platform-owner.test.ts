import { describe, expect, it, vi } from 'vitest';
import { requireBiDashboardAccess, requireMinRole, requirePlatformAdmin, requirePlatformOwner, requireSuperAdminOperator, requireSuperadmin } from './rbac.js';

function request(role: string, organizationId?: string) {
  return {
    method: 'GET',
    path: '/dashboard',
    user: { id: 'test-user', role, ...(organizationId ? { organizationId, clinicId: organizationId } : {}) },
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

  it('does not let PLATFORM_OWNER bypass the clinic BI dashboard permission boundary', async () => {
    // Legacy tenant context must not turn a platform owner into a clinic member.
    const req = request('PLATFORM_OWNER', 'clinic-legacy-assignment');
    const res = response();
    const next = vi.fn();

    await requireBiDashboardAccess(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('preserves clinic OWNER and SUPERADMIN access to the BI dashboard', async () => {
    for (const role of ['OWNER', 'SUPERADMIN']) {
      const req = request(role);
      const res = response();
      const next = vi.fn();

      await requireBiDashboardAccess(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    }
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

  it('does not let a clinic OWNER enter platform administration', () => {
    const req = request('OWNER');
    const res = response();
    const next = vi.fn();

    requireSuperadmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
