import { describe, expect, it, vi } from 'vitest';

const { resolveUserPermissionPolicy } = vi.hoisted(() => ({ resolveUserPermissionPolicy: vi.fn() }));

vi.mock('../lib/resolvePermissions.js', () => ({ resolveUserPermissionPolicy }));
vi.mock('../lib/prisma.js', () => ({ default: {} }));

import { requirePermission } from './rbac.js';

function makeResponse() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
}

describe('partner permission baseline isolation', () => {
  it('does not pass the global OWNER/ASSISTANT role as a baseline for partner scopes', async () => {
    resolveUserPermissionPolicy.mockResolvedValueOnce({ permissions: ['supplier.manage'], denied: [] });

    const req = {
      user: {
        id: 'user-1',
        role: 'OWNER',
        organizationId: 'org-supplier',
        organizationType: 'SUPPLIER_COMPANY',
      },
      method: 'GET',
      path: '/supplier',
    } as any;
    const res = makeResponse();
    const next = vi.fn();

    await requirePermission('supplier.manage')(req, res as any, next);

    expect(resolveUserPermissionPolicy).toHaveBeenCalledWith('user-1', 'org-supplier', undefined);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('fails closed when a partner scoped policy has no grants', async () => {
    resolveUserPermissionPolicy.mockResolvedValueOnce({ permissions: [], denied: [] });

    const req = {
      user: {
        id: 'user-1',
        role: 'OWNER',
        organizationId: 'org-diagnostic',
        organizationType: 'DIAGNOSTIC_CENTER',
      },
      method: 'GET',
      path: '/patients',
    } as any;
    const res = makeResponse();
    const next = vi.fn();

    await requirePermission('patients.read')(req, res as any, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('keeps the role baseline for a canonical clinic scope', async () => {
    resolveUserPermissionPolicy.mockResolvedValueOnce({ permissions: ['patients.read'], denied: [] });

    const req = {
      user: {
        id: 'user-1',
        role: 'OWNER',
        organizationId: 'org-clinic',
        organizationType: 'CLINIC',
      },
      method: 'GET',
      path: '/patients',
    } as any;
    const res = makeResponse();
    const next = vi.fn();

    await requirePermission('patients.read')(req, res as any, next);

    expect(resolveUserPermissionPolicy).toHaveBeenCalledWith('user-1', 'org-clinic', 'OWNER');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
