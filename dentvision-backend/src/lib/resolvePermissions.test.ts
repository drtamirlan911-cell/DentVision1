import { beforeEach, describe, expect, it, vi } from 'vitest';

const { personFindFirst, userFindUnique, permissionOverrideFindMany } = vi.hoisted(() => ({
  personFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  permissionOverrideFindMany: vi.fn(),
}));

vi.mock('./prisma.js', () => ({
  default: {
    person: { findFirst: personFindFirst },
    personPermissionOverride: { findMany: permissionOverrideFindMany },
    user: { findUnique: userFindUnique },
  },
}));

import { resolveUserPermissionPolicy, resolveUserPermissions } from './resolvePermissions.js';

function makePerson(keys: string[], scopeId = 'org-1', scopedRoles: Array<{ scopeId?: string | null; keys: string[] }> = []) {
  return {
    id: 'person-1',
    personRoles: [
      {
        scopeType: scopeId ? 'organization' : null,
        scopeId,
        role: { permissions: keys.map((key) => ({ permission: { key } })) },
      },
      ...scopedRoles.map(({ scopeId: roleScopeId = null, keys: roleKeys }) => ({
        scopeType: roleScopeId ? 'organization' : null,
        scopeId: roleScopeId,
        role: { permissions: roleKeys.map((key) => ({ permission: { key } })) },
      })),
    ],
  };
}

describe('resolveUserPermissions', () => {
  beforeEach(() => {
    personFindFirst.mockReset();
    userFindUnique.mockReset();
    permissionOverrideFindMany.mockReset();
    permissionOverrideFindMany.mockResolvedValue([]);
  });

  it('returns DB-granted permissions for a scoped person', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson(['patients.read', 'billing.manage']));
    const result = await resolveUserPermissions('user-1', 'org-1');
    expect(personFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1', organizationId: 'org-1' } })
    );
    expect(result).toEqual(['patients.read', 'billing.manage']);
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it('deduplicates permission keys across roles', async () => {
    personFindFirst.mockResolvedValueOnce(
      makePerson(['patients.read', 'patients.read', 'bi.read'])
    );
    const result = await resolveUserPermissions('user-1', 'org-1');
    expect(result).toEqual(['patients.read', 'bi.read']);
  });

  it('does not infer a partner scope from the legacy global role when no Person exists', async () => {
    personFindFirst.mockResolvedValueOnce(null);
    const result = await resolveUserPermissions('user-1', 'org-1');
    expect(result).toEqual([]);
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it('uses only an explicitly resolved clinic role as a scoped fallback', async () => {
    personFindFirst.mockResolvedValueOnce(null);
    const result = await resolveUserPermissions('user-1', 'org-1', 'OWNER');
    expect(result).toContain('billing.manage');
    expect(result).toContain('patients.read');
    expect(result).not.toContain('admin.read');
  });

  it('uses the global role baseline for an unscoped person with sparse DB grants', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'OWNER' });
    personFindFirst.mockResolvedValueOnce(makePerson(['patients.read']));
    const result = await resolveUserPermissions('user-1');
    expect(result).toContain('patients.read');
    expect(result).toContain('billing.manage');
    expect(result).toContain('staff.manage');
  });

  it('falls back to role matrix for SUPERADMIN (wildcard)', async () => {
    personFindFirst.mockResolvedValueOnce(null);
    userFindUnique.mockResolvedValueOnce({ role: 'SUPERADMIN' });
    const result = await resolveUserPermissions('user-1');
    expect(result).toEqual(['*']);
    expect(result.length).toBeGreaterThan(0);
  });

  it('fails closed when a scoped identity lookup throws', async () => {
    personFindFirst.mockRejectedValueOnce(new Error('db down'));
    await expect(resolveUserPermissions('user-1', 'org-1', 'DOCTOR')).rejects.toThrow('db down');
  });

  it('falls back to the role matrix only for an unscoped compatibility read', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'DOCTOR' });
    personFindFirst.mockRejectedValueOnce(new Error('db down'));
    const result = await resolveUserPermissions('user-1');
    expect(result).toContain('patients.write');
    expect(result).not.toContain('billing.manage');
  });

  it('keeps an empty partner permission set empty instead of importing the global role', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson([]));
    const result = await resolveUserPermissions('user-1', 'org-1');
    expect(result).toEqual([]);
    expect(userFindUnique).not.toHaveBeenCalled();
  });
});


describe('organization scope isolation', () => {
  it('does not import platform permissions into an organization scope', async () => {
    personFindFirst.mockResolvedValueOnce({
      id: 'person-1',
      personRoles: [
        { scopeType: 'platform', scopeId: null, role: { permissions: [{ permission: { key: 'admin.read' } }] } },
        { scopeType: 'organization', scopeId: 'org-1', role: { permissions: [{ permission: { key: 'patients.read' } }] } },
      ],
    });
    const result = await resolveUserPermissions('user-1', 'org-1', 'DOCTOR');
    expect(result).toContain('patients.read');
    expect(result).not.toContain('admin.read');
    expect(result).toContain('medical.manage');
  });

  it('does not import permissions from another organization', async () => {
    personFindFirst.mockResolvedValueOnce(
      makePerson([], [
        { scopeId: 'org-1', keys: ['patients.read'] },
        { scopeId: 'org-2', keys: ['billing.manage'] },
      ])
    );
    const result = await resolveUserPermissions('user-1', 'org-1', 'DOCTOR');
    expect(result).toContain('patients.read');
    expect(result).not.toContain('billing.manage');
    expect(result).toContain('medical.manage');
  });
});


describe('personal organization permission overrides', () => {
  it('applies ALLOW and DENY after inherited role grants', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson([]));
    permissionOverrideFindMany.mockResolvedValueOnce([
      { effect: 'DENY', permission: { key: 'billing.manage' } },
      { effect: 'ALLOW', permission: { key: 'lab.write' } },
    ]);
    const result = await resolveUserPermissions('user-1', 'org-1', 'OWNER');
    expect(result).not.toContain('billing.manage');
    expect(result).toContain('lab.write');
    expect(permissionOverrideFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        personId: 'person-1',
        scopeType: 'organization',
        scopeId: 'org-1',
        scopeKey: 'organization:org-1',
      }),
    }));
  });

  it('does not load personal overrides for unscoped permission reads', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'OWNER' });
    personFindFirst.mockResolvedValueOnce(makePerson(['patients.read']));
    await resolveUserPermissions('user-1');
    expect(permissionOverrideFindMany).not.toHaveBeenCalled();
  });

  it('fails closed when the scoped personal access policy cannot be read', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson([]));
    permissionOverrideFindMany.mockRejectedValueOnce(new Error('policy table unavailable'));
    await expect(resolveUserPermissions('user-1', 'org-1', 'DOCTOR')).rejects.toThrow('policy table unavailable');
  });
});


describe('personal organization permission overrides', () => {
  it('applies ALLOW and DENY after inherited role grants', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson([]));
    permissionOverrideFindMany.mockResolvedValueOnce([
      { effect: 'ALLOW', permission: { key: 'lab.write' } },
      { effect: 'DENY', permission: { key: 'billing.manage' } },
    ]);
    const result = await resolveUserPermissions('user-1', 'org-1', 'OWNER');
    expect(result).toContain('lab.write');
    expect(result).not.toContain('billing.manage');
    expect(permissionOverrideFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ personId: 'person-1', scopeType: 'organization', scopeId: 'org-1', scopeKey: 'organization:org-1' }),
    }));
  });

  it('removes inherited and allowed higher actions when a lower action is denied', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson(['patients.read', 'patients.write', 'patients.delete', 'patients.manage']));
    permissionOverrideFindMany.mockResolvedValueOnce([
      { effect: 'ALLOW', permission: { key: 'patients.manage' } },
      { effect: 'DENY', permission: { key: 'patients.read' } },
    ]);
    const policy = await resolveUserPermissionPolicy('user-1', 'org-1');
    expect(policy.denied).toEqual(expect.arrayContaining(['patients.read', 'patients.write', 'patients.delete', 'patients.manage']));
    expect(policy.permissions).not.toContain('patients.read');
    expect(policy.permissions).not.toContain('patients.write');
    expect(policy.permissions).not.toContain('patients.delete');
    expect(policy.permissions).not.toContain('patients.manage');
  });

  it('does not load personal overrides for unscoped permission reads', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'OWNER' });
    personFindFirst.mockResolvedValueOnce(makePerson(['patients.read']));
    await resolveUserPermissions('user-1');
    expect(permissionOverrideFindMany).not.toHaveBeenCalled();
  });

  it('fails closed when the scoped personal access policy cannot be read', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson([]));
    permissionOverrideFindMany.mockRejectedValueOnce(new Error('policy table unavailable'));
    await expect(resolveUserPermissions('user-1', 'org-1', 'DOCTOR')).rejects.toThrow('policy table unavailable');
  });
});
