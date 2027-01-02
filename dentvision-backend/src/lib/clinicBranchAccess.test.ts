import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  organizationFindFirst,
  personFindFirst,
  branchFindMany,
  branchFindFirst,
  clinicMemberFindUnique,
} = vi.hoisted(() => ({
  organizationFindFirst: vi.fn(),
  personFindFirst: vi.fn(),
  branchFindMany: vi.fn(),
  branchFindFirst: vi.fn(),
  clinicMemberFindUnique: vi.fn(),
}));

vi.mock('./prisma.js', () => ({
  default: {
    organization: { findFirst: organizationFindFirst },
    person: { findFirst: personFindFirst },
    branch: { findMany: branchFindMany, findFirst: branchFindFirst },
    clinicMember: { findUnique: clinicMemberFindUnique },
  },
}));

import {
  canonicalRoleMatchesEffectiveRole,
  resolveClinicBranchAccess,
  resolveUnambiguousWriteBranch,
} from './clinicBranchAccess.js';

const accessInput = (overrides: Record<string, unknown> = {}) => ({
  userId: 'user-1',
  clinicId: 'clinic-1',
  organizationId: 'org-1',
  role: 'DOCTOR',
  requestedBranchId: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  organizationFindFirst.mockResolvedValue({
    id: 'org-1', type: 'CLINIC', originalId: 'clinic-1', archivedAt: null,
  });
  personFindFirst.mockResolvedValue({
    id: 'person-1',
    personRoles: [{ role: { key: 'doctor' } }],
  });
  branchFindMany.mockResolvedValue([{ id: 'branch-1' }]);
  branchFindFirst.mockResolvedValue({ id: 'branch-legacy' });
  clinicMemberFindUnique.mockResolvedValue({ role: 'DOCTOR', branchId: 'branch-legacy' });
});

describe('canonical role normalization', () => {
  it.each([
    ['owner', 'OWNER'],
    ['org_owner', 'OWNER'],
    ['director', 'OWNER'],
    ['admin', 'ADMIN'],
    ['org_admin', 'ADMIN'],
    ['doctor', 'DOCTOR'],
    ['cashier', 'CASHIER'],
    ['receptionist', 'ASSISTANT'],
    ['accountant', 'STUDENT'],
  ])('maps %s to the authenticated %s role', (canonicalRole, effectiveRole) => {
    expect(canonicalRoleMatchesEffectiveRole(canonicalRole, effectiveRole)).toBe(true);
  });

  it('does not map unrelated canonical roles into owner or administrator scope', () => {
    expect(canonicalRoleMatchesEffectiveRole('manager', 'OWNER')).toBe(false);
    expect(canonicalRoleMatchesEffectiveRole('cashier', 'OWNER')).toBe(false);
    expect(canonicalRoleMatchesEffectiveRole('cashier', 'ADMIN')).toBe(false);
    expect(canonicalRoleMatchesEffectiveRole('org_admin', 'OWNER')).toBe(false);
  });
});

describe('resolveClinicBranchAccess — canonical IAM', () => {
  it('enumerates multiple assigned BRANCH entries without choosing one in directory mode', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'cashier' } }],
    });
    branchFindMany.mockResolvedValue([{ id: 'branch-a' }, { id: 'branch-b' }]);
    await expect(resolveClinicBranchAccess(accessInput({
      role: 'CASHIER',
      allowUnselectedBranchList: true,
    }))).resolves.toEqual({
      roleScope: 'BRANCH',
      branchId: null,
      allowedBranchIds: ['branch-a', 'branch-b'],
      canManageBranches: false,
    });
  });

  it('does not expose a general branch directory to ASSIGNED clinical roles', async () => {
    await expect(resolveClinicBranchAccess(accessInput({
      allowUnselectedBranchList: true,
    }))).resolves.toEqual({
      roleScope: 'ASSIGNED',
      branchId: null,
      allowedBranchIds: [],
      canManageBranches: false,
    });
  });

  it('distinguishes branch mutation capability from organization visibility', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'owner' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({
      role: 'OWNER',
      requestedBranchId: 'branch-1',
    }))).resolves.toMatchObject({ canManageBranches: true });

    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'accountant' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({
      role: 'STUDENT',
      allowUnselectedBranchList: true,
    }))).resolves.toMatchObject({ roleScope: 'ORGANIZATION', canManageBranches: false });
  });

  it('uses a verified legacy ClinicMember branch only when canonical BranchMember rows are absent', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      userId: 'user-1',
      personRoles: [{ role: { key: 'doctor' } }],
    });
    branchFindMany.mockResolvedValue([]);
    clinicMemberFindUnique.mockResolvedValue({ branchId: 'branch-legacy' });
    branchFindFirst.mockResolvedValue({ id: 'branch-legacy' });
    await expect(resolveClinicBranchAccess(accessInput({
      role: 'DOCTOR',
      requestedBranchId: 'branch-legacy',
    }))).resolves.toMatchObject({
      roleScope: 'ASSIGNED',
      branchId: 'branch-legacy',
      allowedBranchIds: ['branch-legacy'],
    });
    expect(branchFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'branch-legacy',
        active: true,
        OR: [
          { organizationId: 'org-1' },
          { organizationId: null, clinicId: 'clinic-1' },
        ],
      }),
    }));
  });

  it('includes null-organization clinic rows mapped by clinicId in canonical allow-lists', async () => {
    branchFindMany.mockResolvedValue([{ id: 'branch-legacy' }]);
    await resolveClinicBranchAccess(accessInput({
      role: 'DOCTOR',
      requestedBranchId: 'branch-legacy',
    }));
    expect(branchFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: [
          expect.objectContaining({ organizationId: 'org-1' }),
          expect.objectContaining({ organizationId: null, clinicId: 'clinic-1' }),
        ],
      }),
    }));
  });

  it('resolves one active BranchMember branch for a doctor without trusting JWT branchIds', async () => {
    await expect(resolveClinicBranchAccess(accessInput())).resolves.toEqual({
      roleScope: 'ASSIGNED',
      branchId: 'branch-1',
      allowedBranchIds: ['branch-1'],
      canManageBranches: false,
    });
    const branchFilter = branchFindMany.mock.calls[0][0].where
    expect(branchFilter.active).toBe(true)
    expect(branchFilter.OR).toEqual(expect.arrayContaining([
      expect.objectContaining({
        organizationId: 'org-1',
        members: { some: { personId: 'person-1', active: true } },
      }),
    ]))
    expect(clinicMemberFindUnique).not.toHaveBeenCalled();
  });

  it('uses an explicitly selected branch only when it is a current BranchMember assignment', async () => {
    branchFindMany.mockResolvedValue([{ id: 'branch-1' }, { id: 'branch-2' }]);
    await expect(resolveClinicBranchAccess(accessInput({ requestedBranchId: 'branch-2' }))).resolves.toMatchObject({
      roleScope: 'ASSIGNED',
      branchId: 'branch-2',
      allowedBranchIds: ['branch-1', 'branch-2'],
    });
    await expect(resolveClinicBranchAccess(accessInput({ requestedBranchId: 'branch-victim' }))).resolves.toBeNull();
  });

  it('fails closed when a narrow role has multiple branches but no selected context', async () => {
    branchFindMany.mockResolvedValue([{ id: 'branch-1' }, { id: 'branch-2' }]);
    await expect(resolveClinicBranchAccess(accessInput())).resolves.toBeNull();
  });

  it('allows an organization owner across all active branches when no branch is selected', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'owner' } }],
    });
    branchFindMany.mockResolvedValue([{ id: 'branch-1' }, { id: 'branch-2' }]);
    await expect(resolveClinicBranchAccess(accessInput({ role: 'OWNER' }))).resolves.toEqual({
      roleScope: 'ORGANIZATION',
      branchId: null,
      allowedBranchIds: ['branch-1', 'branch-2'],
      canManageBranches: true,
    });
  });

  it('narrows organization reads when an owner selects one verified branch', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'owner' } }],
    });
    branchFindMany.mockResolvedValue([{ id: 'branch-1' }, { id: 'branch-2' }]);
    await expect(resolveClinicBranchAccess(accessInput({
      role: 'OWNER', requestedBranchId: 'branch-2',
    }))).resolves.toMatchObject({ roleScope: 'ORGANIZATION', branchId: 'branch-2' });
  });

  it('maps canonical org_owner membership to the authenticated owner alias', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'org_owner' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({ role: 'OWNER' }))).resolves.toMatchObject({
      roleScope: 'ORGANIZATION',
    });
  });

  it('maps canonical director membership to the authenticated owner alias', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'director' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({ role: 'OWNER' }))).resolves.toMatchObject({
      roleScope: 'ORGANIZATION',
    });
  });

  it('does not promote the cashier alias to organization-wide ADMIN authority', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'cashier' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({ role: 'ADMIN' }))).resolves.toBeNull();
  });

  it('keeps canonical cashier access branch-scoped and separate from ADMIN', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'cashier' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({ role: 'CASHIER' }))).resolves.toEqual({
      roleScope: 'BRANCH',
      branchId: 'branch-1',
      allowedBranchIds: ['branch-1'],
      canManageBranches: false,
    });
    await expect(resolveClinicBranchAccess(accessInput({ role: 'ADMIN' }))).resolves.toBeNull();
  });

  it('resolves canonical receptionist through the least-privilege compatibility role', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'receptionist' } }],
    });
    await expect(resolveClinicBranchAccess(accessInput({ role: 'ASSISTANT' }))).resolves.toEqual({
      roleScope: 'BRANCH',
      branchId: 'branch-1',
      allowedBranchIds: ['branch-1'],
      canManageBranches: false,
    });
  });

  it('resolves accountant organization scope from the canonical role, not the STUDENT enum fallback', async () => {
    personFindFirst.mockResolvedValue({
      id: 'person-1',
      personRoles: [{ role: { key: 'accountant' } }],
    });
    branchFindMany.mockResolvedValue([{ id: 'branch-1' }, { id: 'branch-2' }]);
    await expect(resolveClinicBranchAccess(accessInput({ role: 'STUDENT' }))).resolves.toEqual({
      roleScope: 'ORGANIZATION',
      branchId: null,
      allowedBranchIds: ['branch-1', 'branch-2'],
      canManageBranches: false,
    });
  });

  it('rejects archived organizations and revoked organization roles', async () => {
    organizationFindFirst.mockResolvedValueOnce({
      id: 'org-1', type: 'CLINIC', originalId: 'clinic-1', archivedAt: new Date(),
    });
    await expect(resolveClinicBranchAccess(accessInput())).resolves.toBeNull();

    personFindFirst.mockResolvedValue({ id: 'person-1', personRoles: [] });
    await expect(resolveClinicBranchAccess(accessInput())).resolves.toBeNull();
  });

  it('rejects a foreign organization selector before reading memberships', async () => {
    await expect(resolveClinicBranchAccess(accessInput({ organizationId: 'org-victim' }))).resolves.toBeNull();
  });
});

describe('resolveClinicBranchAccess — legacy ClinicMember compatibility', () => {
  it('keeps legacy clinic branch access with a verified ClinicMember role and active branch', async () => {
    organizationFindFirst.mockResolvedValue(null);
    await expect(resolveClinicBranchAccess(accessInput({ organizationId: 'clinic-1' }))).resolves.toEqual({
      roleScope: 'ASSIGNED',
      branchId: 'branch-legacy',
      allowedBranchIds: ['branch-legacy'],
      canManageBranches: false,
    });
    expect(branchFindFirst).toHaveBeenCalledWith({
      where: { id: 'branch-legacy', clinicId: 'clinic-1', active: true },
      select: { id: true },
    });
  });

  it('rejects a stale or mismatched legacy role', async () => {
    organizationFindFirst.mockResolvedValue(null);
    clinicMemberFindUnique.mockResolvedValue({ role: 'DOCTOR', branchId: 'branch-legacy' });
    await expect(resolveClinicBranchAccess(accessInput({
      organizationId: 'clinic-1', role: 'MANAGER',
    }))).resolves.toBeNull();
  });

  it('does not let a cashier be interpreted as organization-wide admin', async () => {
    organizationFindFirst.mockResolvedValue(null);
    clinicMemberFindUnique.mockResolvedValue({ role: 'CASHIER', branchId: 'branch-legacy' });
    await expect(resolveClinicBranchAccess(accessInput({
      organizationId: 'clinic-1', role: 'ADMIN',
    }))).resolves.toBeNull();
  });
});


describe('resolveUnambiguousWriteBranch', () => {
  it('uses the only active branch already present in the verified allow-list', async () => {
    await expect(resolveUnambiguousWriteBranch(['branch-only'])).resolves.toBe('branch-only');
    expect(branchFindMany).not.toHaveBeenCalled();
  });

  it('uses an explicitly configured default when several authorized branches exist', async () => {
    branchFindMany.mockResolvedValueOnce([{ id: 'branch-main' }]);

    await expect(resolveUnambiguousWriteBranch(['branch-secondary', 'branch-main']))
      .resolves.toBe('branch-main');
    expect(branchFindMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['branch-secondary', 'branch-main'] },
        active: true,
        isDefault: true,
      },
      select: { id: true },
    });
  });

  it('fails closed when multiple authorized branches have zero or multiple defaults', async () => {
    branchFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'branch-a' }, { id: 'branch-b' }]);

    await expect(resolveUnambiguousWriteBranch(['branch-a', 'branch-b'])).resolves.toBeNull();
    await expect(resolveUnambiguousWriteBranch(['branch-a', 'branch-b'])).resolves.toBeNull();
  });
});
