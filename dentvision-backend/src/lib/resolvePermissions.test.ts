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

import { permissionAllowedWithOverrides, resolveUserPermissionOverrides, resolveUserPermissionPolicy, resolveUserPermissions } from './resolvePermissions.js';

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

  it('does not import stale platform PersonRole grants into SUPPORT accounts', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'SUPPORT' });
    const result = await resolveUserPermissions('support-user');
    expect(result).toEqual([]);
    expect(personFindFirst).not.toHaveBeenCalled();
    expect(permissionOverrideFindMany).not.toHaveBeenCalled();
  });

  it('does not merge unrelated tenant or partner PersonRole grants into PLATFORM_OWNER', async () => {
    userFindUnique.mockResolvedValueOnce({ role: 'PLATFORM_OWNER' });
    const result = await resolveUserPermissions('platform-owner-user');
    expect(result).toContain('admin.read');
    expect(result).toContain('audit.read');
    expect(result).not.toContain('patients.read');
    expect(result).not.toContain('academy.manage');
    expect(personFindFirst).not.toHaveBeenCalled();
    expect(permissionOverrideFindMany).not.toHaveBeenCalled();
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
  it('keeps an Academy lecturer read-only within the active Academy organization', async () => {
    personFindFirst.mockResolvedValueOnce(makePerson(['academy.read'], 'academy-org-1'));
    const result = await resolveUserPermissions('lecturer-user', 'academy-org-1');
    expect(result).toContain('academy.read');
    expect(result).not.toContain('academy.manage');
  });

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





describe('partner role grants with personal permission overrides', () => {
  beforeEach(() => {
    personFindFirst.mockReset();
    permissionOverrideFindMany.mockReset();
    permissionOverrideFindMany.mockResolvedValue([]);
  });

  it('loads active ALLOW and DENY overrides only for the selected organization', async () => {
    personFindFirst.mockResolvedValueOnce({ id: 'person-partner-1' });
    permissionOverrideFindMany.mockResolvedValueOnce([
      { effect: 'ALLOW', permission: { key: 'billing.manage' } },
      { effect: 'DENY', permission: { key: 'billing.read' } },
    ]);
    const overrides = await resolveUserPermissionOverrides('user-1', 'lab-org-1');
    expect(overrides).toEqual({
      allowed: ['billing.manage'],
      denied: ['billing.read'],
    });
    expect(personFindFirst).toHaveBeenCalledWith({
      where: { userId: 'user-1', organizationId: 'lab-org-1' },
      select: { id: true },
    });
    expect(permissionOverrideFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        personId: 'person-partner-1',
        scopeType: 'organization',
        scopeId: 'lab-org-1',
        scopeKey: 'organization:lab-org-1',
      }),
    }));
  });

  it('lets an explicit ALLOW grant an additional partner capability', () => {
    expect(permissionAllowedWithOverrides('billing.manage', false, {
      allowed: ['billing.manage'],
      denied: [],
    })).toBe(true);
  });

  it('lets a DENY override revoke a role-granted billing capability', () => {
    expect(permissionAllowedWithOverrides('billing.manage', true, {
      allowed: [],
      denied: ['billing.manage'],
    })).toBe(false);
  });

  it('preserves the permission action hierarchy for ALLOW without granting upward escalation', () => {
    expect(permissionAllowedWithOverrides('billing.read', false, {
      allowed: ['billing.manage'],
      denied: [],
    })).toBe(true);
    expect(permissionAllowedWithOverrides('billing.manage', false, {
      allowed: ['billing.read'],
      denied: [],
    })).toBe(false);
  });

  it('makes DENY win over an ALLOW and blocks inherited higher actions', () => {
    expect(permissionAllowedWithOverrides('billing.manage', true, {
      allowed: ['billing.manage'],
      denied: ['billing.read'],
    })).toBe(false);
  });

  it('fails closed for missing person scope and never reads overrides for another org', async () => {
    personFindFirst.mockResolvedValueOnce(null);
    expect(await resolveUserPermissionOverrides('user-1', 'other-org')).toEqual({ allowed: [], denied: [] });
    expect(permissionOverrideFindMany).not.toHaveBeenCalled();
  });
});

describe('personal organization permission overrides', () => {
  beforeEach(() => {
    permissionOverrideFindMany.mockReset();
    permissionOverrideFindMany.mockResolvedValue([]);
    personFindFirst.mockReset();
    userFindUnique.mockReset();
  });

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
