import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  userFindUnique, personFindFirst, personFindMany, organizationFindFirst,
  clinicMemberFindUnique, clinicMemberFindFirst, queryRaw,
  supplierMemberFindUnique, diagnosticMemberFindUnique, laboratoryMemberFindUnique, lecturerFindFirst,
} = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  personFindFirst: vi.fn(),
  personFindMany: vi.fn(),
  organizationFindFirst: vi.fn(),
  clinicMemberFindUnique: vi.fn(),
  clinicMemberFindFirst: vi.fn(),
  queryRaw: vi.fn(),
  supplierMemberFindUnique: vi.fn(),
  diagnosticMemberFindUnique: vi.fn(),
  laboratoryMemberFindUnique: vi.fn(),
  lecturerFindFirst: vi.fn(),
}));

vi.mock('./prisma.js', () => ({
  default: {
    user: { findUnique: userFindUnique },
    person: { findFirst: personFindFirst, findMany: personFindMany },
    organization: { findFirst: organizationFindFirst },
    clinicMember: { findUnique: clinicMemberFindUnique, findFirst: clinicMemberFindFirst },
    supplierMember: { findUnique: supplierMemberFindUnique },
    diagnosticCenterMember: { findUnique: diagnosticMemberFindUnique },
    laboratoryMember: { findUnique: laboratoryMemberFindUnique },
    lecturer: { findFirst: lecturerFindFirst },
    $queryRaw: queryRaw,
  },
}));

import { resolveAuthContext, selectEffectiveAuthRoleKey } from './authContext.js';

const USER_ID = 'user-1';
const CLINIC_ID = 'clinic-1';
const ORG_ID = 'org-1';
const clinicOrg = { id: ORG_ID, type: 'CLINIC', originalId: CLINIC_ID };
const activeClinicRole = [{ scopeType: 'organization', scopeId: ORG_ID, role: { key: 'doctor' } }];

beforeEach(() => {
  userFindUnique.mockReset().mockResolvedValue(null);
  personFindFirst.mockReset().mockResolvedValue(null);
  personFindMany.mockReset().mockResolvedValue([]);
  organizationFindFirst.mockReset().mockResolvedValue(null);
  clinicMemberFindUnique.mockReset().mockResolvedValue(null);
  clinicMemberFindFirst.mockReset().mockResolvedValue(null);
  supplierMemberFindUnique.mockReset().mockResolvedValue(null);
  diagnosticMemberFindUnique.mockReset().mockResolvedValue(null);
  laboratoryMemberFindUnique.mockReset().mockResolvedValue(null);
  lecturerFindFirst.mockReset().mockResolvedValue(null);
  queryRaw.mockReset().mockResolvedValue([]);
});

describe('selectEffectiveAuthRoleKey', () => {
  it('prefers a verified organization PersonRole over legacy clinic and global roles', () => {
    expect(selectEffectiveAuthRoleKey('ACCOUNTANT', 'STUDENT', 'STUDENT')).toBe('ACCOUNTANT');
    expect(selectEffectiveAuthRoleKey('DOCTOR', 'DOCTOR', 'OWNER')).toBe('DOCTOR');
  });

  it('preserves legacy clinic and global fallback when no canonical role exists', () => {
    expect(selectEffectiveAuthRoleKey(undefined, 'CASHIER', 'OWNER')).toBe('CASHIER');
    expect(selectEffectiveAuthRoleKey(undefined, undefined, 'STUDENT')).toBe('STUDENT');
    expect(selectEffectiveAuthRoleKey(null, null, null)).toBe('USER');
  });
});

describe('PLATFORM_OWNER global context isolation', () => {
  beforeEach(() => {
    userFindUnique.mockReset().mockResolvedValue({ role: 'PLATFORM_OWNER' });
  });

  it('rejects legacy clinic and canonical organization claims before reading memberships', async () => {
    expect(await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID })).toEqual({});
    expect(await resolveAuthContext(USER_ID, { organizationId: ORG_ID })).toEqual({});
    expect(personFindFirst).not.toHaveBeenCalled();
    expect(personFindMany).not.toHaveBeenCalled();
    expect(organizationFindFirst).not.toHaveBeenCalled();
    expect(clinicMemberFindUnique).not.toHaveBeenCalled();
  });

  it('does not select an implicit default tenant for a global platform owner', async () => {
    expect(await resolveAuthContext(USER_ID)).toEqual({});
    expect(personFindMany).not.toHaveBeenCalled();
    expect(clinicMemberFindFirst).not.toHaveBeenCalled();
  });
});

describe('resolveAuthContext — preferred organization', () => {
  it('maps a clinic organization to the clinic id, not the organization id', async () => {
    personFindFirst.mockResolvedValueOnce({ personType: 'CLINIC_STAFF', organizationId: ORG_ID, organization: clinicOrg, personRoles: activeClinicRole });
    const ctx = await resolveAuthContext(USER_ID, { organizationId: ORG_ID });
    expect(ctx).toEqual({ organizationId: ORG_ID, organizationOriginalId: CLINIC_ID, organizationType: 'CLINIC', personType: 'CLINIC_STAFF', clinicId: CLINIC_ID });
  });

  it('leaves clinicId unset for a non-clinic organization', async () => {
    personFindFirst.mockResolvedValueOnce({ personType: 'SUPPLIER_REP', organizationId: 'org-2', organization: { id: 'org-2', type: 'SUPPLIER_COMPANY', originalId: 'supplier-1' }, personRoles: [{ scopeType: 'organization', scopeId: 'org-2', role: { key: 'seller' } }] });
    const ctx = await resolveAuthContext(USER_ID, { organizationId: 'org-2' });
    expect(ctx.clinicId).toBeUndefined();
    expect(ctx.organizationType).toBe('SUPPLIER_COMPANY');
  });

  it('ignores an organization the user has no Person link to', async () => {
    const ctx = await resolveAuthContext(USER_ID, { organizationId: 'someone-elses-org' });
    expect(ctx).toEqual({});
  });

  it('does not resolve an archived organization for an existing member', async () => {
    personFindFirst.mockResolvedValueOnce({ personType: 'CLINIC_STAFF', organizationId: ORG_ID, organization: { ...clinicOrg, archivedAt: new Date() }, personRoles: activeClinicRole });
    personFindFirst.mockResolvedValueOnce({ id: 'person-1' });
    const ctx = await resolveAuthContext(USER_ID, { organizationId: ORG_ID });
    expect(ctx).toEqual({});
  });

  it('fails closed when the unified Person remains but its organization role is revoked', async () => {
    personFindFirst.mockResolvedValueOnce({ personType: 'CLINIC_STAFF', organizationId: ORG_ID, organization: clinicOrg, personRoles: [] });
    personFindFirst.mockResolvedValueOnce({ id: 'person-1' });
    const ctx = await resolveAuthContext(USER_ID, { organizationId: ORG_ID });
    expect(ctx).toEqual({});
  });
});

describe('resolveAuthContext — preferred clinic', () => {
  it('resolves the organization behind a clinic id', async () => {
    organizationFindFirst.mockResolvedValueOnce({ id: ORG_ID });
    personFindFirst.mockResolvedValueOnce({ personType: 'CLINIC_STAFF', organizationId: ORG_ID, organization: clinicOrg, personRoles: activeClinicRole });
    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID });
    expect(organizationFindFirst).toHaveBeenCalledWith({ where: { originalType: 'Clinic', originalId: CLINIC_ID }, select: { id: true, archivedAt: true } });
    expect(ctx.organizationId).toBe(ORG_ID);
    expect(ctx.clinicId).toBe(CLINIC_ID);
  });

  it('accepts an organization-scoped accountant PersonRole without a global accountant UserRole', async () => {
    organizationFindFirst.mockResolvedValueOnce({ id: ORG_ID });
    personFindFirst.mockResolvedValueOnce({
      personType: 'STAFF',
      organizationId: ORG_ID,
      organization: clinicOrg,
      personRoles: [{
        scopeType: 'organization',
        scopeId: ORG_ID,
        role: { key: 'accountant' },
      }],
    });

    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID });

    expect(ctx).toMatchObject({
      organizationId: ORG_ID,
      organizationOriginalId: CLINIC_ID,
      organizationType: 'CLINIC',
      personType: 'STAFF',
      clinicId: CLINIC_ID,
    });
    expect(clinicMemberFindUnique).not.toHaveBeenCalled();
  });

  it('accepts an organization-scoped receptionist PersonRole with the ASSISTANT compatibility enum', async () => {
    organizationFindFirst.mockResolvedValueOnce({ id: ORG_ID });
    personFindFirst.mockResolvedValueOnce({
      personType: 'STAFF',
      organizationId: ORG_ID,
      organization: clinicOrg,
      personRoles: [{
        scopeType: 'organization',
        scopeId: ORG_ID,
        role: { key: 'receptionist' },
      }],
    });

    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID });

    expect(ctx).toMatchObject({
      organizationId: ORG_ID,
      organizationOriginalId: CLINIC_ID,
      organizationType: 'CLINIC',
      clinicId: CLINIC_ID,
    });
    expect(clinicMemberFindUnique).not.toHaveBeenCalled();
  });

  it('does not fall back to a legacy membership for an archived organization', async () => {
    organizationFindFirst.mockResolvedValueOnce({ id: ORG_ID, archivedAt: new Date() });
    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID });
    expect(ctx).toEqual({});
    expect(clinicMemberFindUnique).not.toHaveBeenCalled();
  });

  it('falls back to a legacy membership when no Person exists yet', async () => {
    clinicMemberFindUnique.mockResolvedValueOnce({ id: 'cm-1' });
    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID });
    expect(ctx).toEqual({ clinicId: CLINIC_ID });
  });

  it('refuses a clinic the user does not belong to', async () => {
    const ctx = await resolveAuthContext(USER_ID, { clinicId: 'other-clinic' });
    expect(ctx).toEqual({});
  });

  it('does not resurrect a revoked unified Person through a legacy ClinicMember', async () => {
    organizationFindFirst.mockResolvedValueOnce({ id: ORG_ID });
    personFindFirst.mockResolvedValueOnce({ personType: 'CLINIC_STAFF', organizationId: ORG_ID, organization: clinicOrg, personRoles: [] });
    personFindFirst.mockResolvedValueOnce({ id: 'person-1' });
    clinicMemberFindUnique.mockResolvedValueOnce({ id: 'legacy-1' });
    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID });
    expect(ctx).toEqual({});
  });
});

describe('resolveAuthContext — archived preferred branch', () => {
  it('drops an archived preferred branch while retaining the authorized organization context', async () => {
    personFindFirst.mockResolvedValueOnce({
      personType: 'CLINIC_STAFF',
      organizationId: ORG_ID,
      organization: clinicOrg,
      personRoles: activeClinicRole,
    });
    queryRaw.mockResolvedValueOnce([{ id: 'branch-archived', organization_id: ORG_ID, clinic_id: CLINIC_ID, active: false }]);

    const ctx = await resolveAuthContext(USER_ID, { organizationId: ORG_ID, branchId: 'branch-archived' });

    expect(ctx).toMatchObject({
      organizationId: ORG_ID,
      organizationOriginalId: CLINIC_ID,
      organizationType: 'CLINIC',
      clinicId: CLINIC_ID,
    });
    expect(ctx).not.toHaveProperty('branchId');
    expect(personFindFirst).toHaveBeenCalledTimes(1);
  });

  it('drops a legacy archived clinic branch but preserves its clinic identity', async () => {
    organizationFindFirst.mockResolvedValueOnce(null);
    clinicMemberFindUnique.mockResolvedValueOnce({ id: 'membership-1' });
    queryRaw.mockResolvedValueOnce([{ id: 'legacy-branch', organization_id: null, clinic_id: CLINIC_ID, active: false }]);

    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID, branchId: 'legacy-branch' });

    expect(ctx).toEqual({ clinicId: CLINIC_ID });
  });

  it('retains a legacy active branch only for its exact clinic assignment', async () => {
    organizationFindFirst.mockResolvedValueOnce(null);
    clinicMemberFindUnique
      .mockResolvedValueOnce({ id: 'membership-1' })
      .mockResolvedValueOnce({ id: 'membership-1', branchId: 'legacy-branch' });
    queryRaw.mockResolvedValueOnce([{ id: 'legacy-branch', organization_id: null, clinic_id: CLINIC_ID, active: true }]);

    const ctx = await resolveAuthContext(USER_ID, { clinicId: CLINIC_ID, branchId: 'legacy-branch' });

    expect(ctx).toEqual({ clinicId: CLINIC_ID, branchId: 'legacy-branch' });
  });
});

describe('resolveAuthContext — legacy partner token claims', () => {
  it('refreshes a legacy supplier claim only through that exact supplier membership', async () => {
    supplierMemberFindUnique.mockResolvedValueOnce({ supplierId: 'supplier-1', role: 'owner' });
    const ctx = await resolveAuthContext(USER_ID, {
      supplierId: 'supplier-1',
      organizationOriginalId: 'supplier-1',
      organizationType: 'SUPPLIER',
    });
    expect(supplierMemberFindUnique).toHaveBeenCalledWith({
      where: { userId_supplierId: { userId: USER_ID, supplierId: 'supplier-1' } },
      select: { supplierId: true, role: true },
    });
    expect(ctx).toMatchObject({
      supplierId: 'supplier-1',
      supplierRole: 'owner',
      organizationOriginalId: 'supplier-1',
      organizationType: 'SUPPLIER',
    });
  });

  it('rejects a legacy supplier token after its exact membership is revoked', async () => {
    supplierMemberFindUnique.mockResolvedValueOnce(null);
    expect(await resolveAuthContext(USER_ID, {
      supplierId: 'supplier-1',
      organizationOriginalId: 'supplier-1',
      organizationType: 'SUPPLIER',
    })).toEqual({});
    expect(personFindMany).not.toHaveBeenCalled();
    expect(clinicMemberFindFirst).not.toHaveBeenCalled();
  });

  it('rejects supplier claims when supplierId and organizationOriginalId disagree', async () => {
    organizationFindFirst.mockResolvedValueOnce({ id: 'supplier-org' });
    personFindFirst.mockResolvedValueOnce({
      personType: 'SUPPLIER_REP',
      organizationId: 'supplier-org',
      originalType: 'Supplier',
      originalId: 'supplier-1',
      organization: {
        id: 'supplier-org',
        type: 'SUPPLIER_COMPANY',
        originalId: 'supplier-1',
        name: 'Supplier One',
        archivedAt: null,
      },
      personRoles: [{
        scopeType: 'organization',
        scopeId: 'supplier-org',
        role: { key: 'seller' },
      }],
    });

    const ctx = await resolveAuthContext(USER_ID, {
      supplierId: 'supplier-1',
      organizationOriginalId: 'different-supplier',
      organizationType: 'SUPPLIER',
    });

    expect(ctx).toEqual({});
    expect(supplierMemberFindUnique).not.toHaveBeenCalled();
  });

  it('resolves a legacy lecturer token only through the caller-owned lecturer record', async () => {
    lecturerFindFirst.mockResolvedValueOnce({ id: 'lecturer-1', academyId: 'academy-1' });
    const ctx = await resolveAuthContext(USER_ID, {
      lecturerId: 'lecturer-1',
      organizationOriginalId: 'academy-1',
      organizationType: 'LECTURER',
    });
    expect(lecturerFindFirst).toHaveBeenCalledWith({
      where: { id: 'lecturer-1', userId: USER_ID },
      select: { id: true, academyId: true },
    });
    expect(ctx).toMatchObject({
      lecturerId: 'lecturer-1',
      organizationOriginalId: 'academy-1',
      organizationType: 'LECTURER',
      personType: 'LECTURER',
    });
  });

  it('does not treat an old diagnostic-center claim as a global account', async () => {
    diagnosticMemberFindUnique.mockResolvedValueOnce({ centerId: 'center-1' });
    const ctx = await resolveAuthContext(USER_ID, {
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
    });
    expect(diagnosticMemberFindUnique).toHaveBeenCalledWith({
      where: { centerId_userId: { centerId: 'center-1', userId: USER_ID } },
      select: { centerId: true },
    });
    expect(ctx).toMatchObject({
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
    });
  });

  it('does not fall back to another organization when a typed original-id claim is stale', async () => {
    diagnosticMemberFindUnique.mockResolvedValueOnce(null);
    expect(await resolveAuthContext(USER_ID, {
      organizationOriginalId: 'center-1',
      organizationType: 'DIAGNOSTIC_CENTER',
    })).toEqual({});
    expect(personFindMany).not.toHaveBeenCalled();
    expect(clinicMemberFindFirst).not.toHaveBeenCalled();
  });
})

describe('resolveAuthContext — explicit context clearing', () => {
  it('does not fall back to a default clinic or partner when the active context is explicitly cleared', async () => {
    const ctx = await resolveAuthContext(USER_ID, { clearContext: true })
    expect(ctx).toEqual({})
    expect(personFindFirst).not.toHaveBeenCalled()
    expect(personFindMany).not.toHaveBeenCalled()
    expect(clinicMemberFindFirst).not.toHaveBeenCalled()
    expect(clinicMemberFindUnique).not.toHaveBeenCalled()
  })
})

describe('resolveAuthContext — default scope', () => {
  it('prefers a clinic organization over other org types', async () => {
    personFindMany.mockResolvedValueOnce([{ personType: 'CLINIC_STAFF', organizationId: ORG_ID, organization: clinicOrg, personRoles: activeClinicRole }]);
    const ctx = await resolveAuthContext(USER_ID);
    expect(ctx).toMatchObject({ organizationId: ORG_ID, organizationOriginalId: CLINIC_ID, organizationType: 'CLINIC', personType: 'CLINIC_STAFF', clinicId: CLINIC_ID });
  });

  it('falls back to the oldest legacy membership', async () => {
    clinicMemberFindFirst.mockResolvedValueOnce({ clinicId: CLINIC_ID });
    clinicMemberFindUnique.mockResolvedValueOnce({ id: 'cm-1' });
    const ctx = await resolveAuthContext(USER_ID);
    expect(clinicMemberFindFirst).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { joinedAt: 'asc' } }));
    expect(ctx).toEqual({ clinicId: CLINIC_ID });
  });

  it('falls back to a non-clinic organization for suppliers and lecturers', async () => {
    personFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ personType: 'LECTURER', organizationId: 'org-3', organization: { id: 'org-3', type: 'ACADEMY', originalId: 'academy-1' }, personRoles: [{ scopeType: 'organization', scopeId: 'org-3', role: { key: 'lecturer' } }] }]);
    const ctx = await resolveAuthContext(USER_ID);
    expect(ctx).toEqual({ organizationId: 'org-3', organizationOriginalId: 'academy-1', organizationType: 'ACADEMY', personType: 'LECTURER' });
  });

  it('returns an empty context for a user with no memberships at all', async () => {
    expect(await resolveAuthContext(USER_ID)).toEqual({});
  });
});
