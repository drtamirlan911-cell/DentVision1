import { describe, expect, it, vi } from 'vitest';
import { requireMinRole, requirePlatformOwner, requireSuperadmin } from './rbac.js';

function request(role: string) {
  return { user: { id: 'test-user', role } } as any;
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

  it('can operate the platform console but not owner-only governance endpoints', () => {
    const ownerReq = request('PLATFORM_OWNER');
    const ownerRes = response();
    const ownerNext = vi.fn();
    requireSuperadmin(ownerReq, ownerRes, ownerNext);
    expect(ownerNext).toHaveBeenCalledTimes(1);

    const superAdminReq = request('SUPERADMIN');
    const superAdminRes = response();
    const superAdminNext = vi.fn();
    requirePlatformOwner(superAdminReq, superAdminRes, superAdminNext);
    expect(superAdminRes.status).toHaveBeenCalledWith(403);
    expect(superAdminNext).not.toHaveBeenCalled();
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
