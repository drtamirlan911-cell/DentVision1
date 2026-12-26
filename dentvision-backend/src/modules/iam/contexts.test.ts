import { describe, expect, it } from 'vitest';

import { attachWorkspaceBranchHints, buildWorkspaceContexts, roleLabelFor, shouldAttachDefaultPartnerBranchHint, shouldAttachMemberPartnerBranchHint, userRoleForPartnerRole, type ContextSources } from './contexts.js';

const empty: ContextSources = { memberships: [], supplierMemberships: [], lecturer: null, diagnosticCenterMemberships: [], laboratoryMemberships: [], persons: [] };

describe('partner branch hint policy', () => {
  it('uses the organization default only for organization-level partner roles', () => {
    expect(shouldAttachDefaultPartnerBranchHint('diagnostic_owner')).toBe(true);
    expect(shouldAttachDefaultPartnerBranchHint('diagnostic_admin')).toBe(true);
    expect(shouldAttachDefaultPartnerBranchHint('diagnostic_operator')).toBe(false);
    expect(shouldAttachDefaultPartnerBranchHint('medical_lab_technician')).toBe(false);
    expect(shouldAttachDefaultPartnerBranchHint('diagnostic_radiologist')).toBe(false);
    expect(shouldAttachDefaultPartnerBranchHint('dental_technician')).toBe(false);
  });

  it('uses a real BranchMember for branch-scoped partner roles only', () => {
    expect(shouldAttachMemberPartnerBranchHint('diagnostic_operator')).toBe(true);
    expect(shouldAttachMemberPartnerBranchHint('medical_lab_technician')).toBe(true);
    expect(shouldAttachMemberPartnerBranchHint('diagnostic_owner')).toBe(false);
    expect(shouldAttachMemberPartnerBranchHint('diagnostic_radiologist')).toBe(false);
    expect(shouldAttachMemberPartnerBranchHint('dental_technician')).toBe(false);
  });

  it('keeps clinic and unregistered legacy roles on the existing default hint path', () => {
    expect(shouldAttachDefaultPartnerBranchHint('clinic.owner')).toBe(true);
    expect(shouldAttachMemberPartnerBranchHint('clinic.owner')).toBe(false);
  });
});

describe('canonical clinic branch hint scopes', () => {
  it('uses active BranchMember assignments for clinic BRANCH roles', () => {
    expect(shouldAttachMemberPartnerBranchHint('MANAGER')).toBe(true);
    expect(shouldAttachMemberPartnerBranchHint('CASHIER')).toBe(true);
    expect(shouldAttachMemberPartnerBranchHint('RECEPTIONIST')).toBe(true);
    expect(shouldAttachMemberPartnerBranchHint('DOCTOR')).toBe(false);
    expect(shouldAttachDefaultPartnerBranchHint('ACCOUNTANT')).toBe(true);
  });
});

describe('workspace branch display hints', () => {
  const clinicOwner = {
    id: 'CLINIC:clinic-1',
    scopeType: 'CLINIC' as const,
    scopeId: 'clinic-1',
    organizationId: 'org-1',
    name: 'Улыбка',
    roleKey: 'clinic.owner',
    roleLabel: 'Владелец',
  };

  it('keeps the active branch label without returning the full branch inventory', () => {
    const contexts = attachWorkspaceBranchHints(
      [clinicOwner],
      [
        { organizationId: 'org-1', branchId: 'branch-default', branchName: 'Центральный', branchCode: 'CTR', isDefault: true },
        { organizationId: 'org-1', branchId: 'branch-east', branchName: 'Восточный', branchCode: 'EAST', isDefault: false },
      ],
      { organizationId: 'org-1', branchId: 'branch-east' },
    );
    expect(contexts[0]).toMatchObject({ branchId: 'branch-east', branchName: 'Восточный', branchCode: 'EAST' });
  });

  it('uses the default branch label for a non-active organization workspace', () => {
    const contexts = attachWorkspaceBranchHints(
      [clinicOwner],
      [{ organizationId: 'org-1', branchId: 'branch-default', branchName: 'Центральный', branchCode: 'CTR', isDefault: true }],
      { organizationId: 'org-2', branchId: 'branch-other' },
    );
    expect(contexts[0]).toMatchObject({ branchId: 'branch-default', branchName: 'Центральный', branchCode: 'CTR' });
  });

  it('clears a pending branch selection once the authenticated token names a valid branch', () => {
    const pending = {
      id: 'DIAGNOSTIC_CENTER:center-1',
      scopeType: 'DIAGNOSTIC_CENTER' as const,
      scopeId: 'center-1',
      organizationId: 'center-org',
      name: 'Center',
      roleKey: 'diagnostic_operator',
      roleLabel: 'Оператор',
      branchSelectionRequired: true,
    };
    const contexts = attachWorkspaceBranchHints(
      [pending],
      [{ organizationId: 'center-org', branchId: 'branch-b', branchName: 'Северный участок', isDefault: false }],
      { organizationId: 'center-org', branchId: 'branch-b' },
    );

    expect(contexts[0]).toMatchObject({ branchId: 'branch-b', branchName: 'Северный участок' });
    expect(contexts[0].branchSelectionRequired).toBeUndefined();
  });

  it('keeps branch-scoped partner users on an actually assigned branch', () => {
    const technician = {
      id: 'LABORATORY:lab-1',
      scopeType: 'LABORATORY' as const,
      scopeId: 'lab-1',
      organizationId: 'lab-org',
      name: 'Lab',
      roleKey: 'medical_lab_technician',
      roleLabel: 'Лаборант',
      branchId: 'lab-branch-1',
    };
    const contexts = attachWorkspaceBranchHints(
      [technician],
      [
        { organizationId: 'lab-org', branchId: 'lab-default', branchName: 'Основной', isDefault: true },
        { organizationId: 'lab-org', branchId: 'lab-branch-1', branchName: 'Лабораторный участок 1', branchCode: 'LAB-1', isDefault: false },
        { organizationId: 'lab-org', branchId: 'lab-branch-2', branchName: 'Лабораторный участок 2', branchCode: 'LAB-2', isDefault: false },
      ],
      { organizationId: 'lab-org', branchId: 'lab-branch-2' },
    );
    expect(contexts[0]).toMatchObject({ branchId: 'lab-branch-2', branchName: 'Лабораторный участок 2', branchCode: 'LAB-2' });
  });

  it('does not attach a default branch to an OWN/ASSIGNED partner role', () => {
    const validator = { ...clinicOwner, roleKey: 'medical_lab_validator', branchId: 'branch-default' };
    const contexts = attachWorkspaceBranchHints(
      [validator],
      [{ organizationId: 'org-1', branchId: 'branch-default', branchName: 'Центральный', isDefault: true }],
      { organizationId: 'org-1', branchId: 'branch-default' },
    );
    expect(contexts[0].branchId).toBeUndefined();
    expect(contexts[0].branchName).toBeUndefined();
    expect(contexts[0].branchCode).toBeUndefined();
  });

  it('never leaks a branch label across organizations', () => {
    const contexts = attachWorkspaceBranchHints(
      [{ ...clinicOwner, branchId: 'foreign-branch' }],
      [{ organizationId: 'org-2', branchId: 'foreign-branch', branchName: 'Чужой филиал', branchCode: 'OTHER', isDefault: true }],
    );
    expect(contexts[0].branchName).toBeUndefined();
    expect(contexts[0].branchCode).toBeUndefined();
  });
});

describe('branch-scoped partner workspace contexts', () => {
  it('returns only an active branch membership belonging to the same organization', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [{
        id: 'center-person',
        personType: 'OPERATOR',
        organization: { id: 'center-org', name: 'Center', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1' },
        personRoles: [{ scopeType: 'organization', scopeId: 'center-org', role: { key: 'diagnostic_operator' } }],
        branchMemberships: [
          { branchId: 'inactive-branch', branch: { organizationId: 'center-org', active: false } },
          { branchId: 'foreign-branch', branch: { organizationId: 'other-org', active: true } },
          { branchId: 'assigned-branch', branch: { organizationId: 'center-org', active: true } },
        ],
      }],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].branchId).toBe('assigned-branch');
  });

  it('requires explicit branch selection when a branch-scoped role has multiple active assignments', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [{
        id: 'center-person',
        personType: 'OPERATOR',
        organization: { id: 'center-org', name: 'Center', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1' },
        personRoles: [{ scopeType: 'organization', scopeId: 'center-org', role: { key: 'diagnostic_operator' } }],
        branchMemberships: [
          { branchId: 'branch-a', branch: { organizationId: 'center-org', active: true } },
          { branchId: 'branch-b', branch: { organizationId: 'center-org', active: true } },
        ],
      }],
    });

    expect(contexts[0].branchId).toBeUndefined();
    expect(contexts[0].branchSelectionRequired).toBe(true);
  });

  it('requires branch assignment rather than inventing a workspace branch when no assignment exists', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [{
        id: 'center-person',
        personType: 'OPERATOR',
        organization: { id: 'center-org', name: 'Center', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1' },
        personRoles: [{ scopeType: 'organization', scopeId: 'center-org', role: { key: 'diagnostic_operator' } }],
        branchMemberships: [],
      }],
    });

    expect(contexts[0].branchId).toBeUndefined();
    expect(contexts[0].branchSelectionRequired).toBe(true);
  });

  it('does not invent a branch for a branch-scoped role without membership', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [{
        id: 'center-person',
        personType: 'OPERATOR',
        organization: { id: 'center-org', name: 'Center', type: 'DIAGNOSTIC_CENTER', originalId: 'center-1' },
        personRoles: [{ scopeType: 'organization', scopeId: 'center-org', role: { key: 'diagnostic_operator' } }],
        branchMemberships: [],
      }],
    });

    expect(contexts[0].branchId).toBeUndefined();
  });
});

describe('canonical supplier workspaces preserve operational membership roles', () => {
  it.each([
    ['owner', 'supplier.owner,seller', 'Владелец'],
    ['manager', 'supplier.manager,seller', 'Управляющий'],
    ['seller', 'seller', 'Продавец'],
  ])('combines SupplierMember %s with canonical seller permissions', (membershipRole, expectedRoleKey, expectedLabel) => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      supplierMemberships: [{
        id: 'supplier-member-1',
        role: membershipRole,
        supplierId: 'supplier-1',
        supplier: { id: 'supplier-1', name: 'Dental Supply' },
      }],
      persons: [{
        id: 'supplier-person',
        personType: 'STAFF',
        organization: {
          id: 'supplier-org',
          name: 'Dental Supply',
          type: 'SUPPLIER_COMPANY',
          originalId: 'supplier-1',
        },
        personRoles: [{
          scopeType: 'organization',
          scopeId: 'supplier-org',
          role: { key: 'seller' },
        }],
      }],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].scopeType).toBe('SUPPLIER');
    expect(contexts[0].roleKey).toBe(expectedRoleKey);
    expect(contexts[0].roleLabel).toBe(expectedLabel);
  });

  it('does not invent an owner role when only canonical seller access exists', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [{
        id: 'supplier-person',
        personType: 'STAFF',
        organization: {
          id: 'supplier-org',
          name: 'Dental Supply',
          type: 'SUPPLIER_COMPANY',
          originalId: 'supplier-1',
        },
        personRoles: [{
          scopeType: 'organization',
          scopeId: 'supplier-org',
          role: { key: 'seller' },
        }],
      }],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].roleKey).toBe('seller');
    expect(contexts[0].roleLabel).toBe('Продавец');
  });
});

describe('workspace contexts', () => {
  it('returns one row for a clinic that exists in both halves', () => {
    // The #174/#175 backfill mirrors every ClinicMember into a Person, so this
    // is the ordinary case, not an edge one — and it used to produce two rows.
    const contexts = buildWorkspaceContexts({
      ...empty,
      memberships: [
        { id: 'cm1', role: 'OWNER', clinicId: 'clinic-1', clinic: { id: 'clinic-1', name: 'Улыбка' } },
      ],
      persons: [
        {
          id: 'p1',
          personType: 'STAFF',
          organization: { id: 'org-uuid-1', name: 'Улыбка', type: 'CLINIC', originalId: 'clinic-1' },
          personRoles: [{ role: { key: 'owner' } }],
        },
      ],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].scopeId).toBe('clinic-1');
    expect(contexts[0].organizationId).toBe('org-uuid-1');
  });

  it('uses canonical PersonRole instead of stale legacy clinic role', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      memberships: [
        { id: 'cm1', role: 'DOCTOR', clinicId: 'clinic-1', clinic: { id: 'clinic-1', name: 'Улыбка' } },
      ],
      persons: [
        {
          id: 'p1',
          personType: 'STAFF',
          organization: { id: 'org-uuid-1', name: 'Улыбка', type: 'CLINIC', originalId: 'clinic-1' },
          personRoles: [{ scopeType: 'organization', scopeId: 'org-uuid-1', role: { key: 'owner' } }],
        },
      ],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].roleKey).toBe('owner');
    expect(contexts[0].roleLabel).toBe('Владелец');
    expect(contexts[0].organizationId).toBe('org-uuid-1');
  });

  it('keys a clinic by its own id, never by Organization.id', () => {
    // `Organization.id` is a fresh uuid; the clinic's id lives in originalId.
    // Handing the former to a clinic-scoped call resolves to nothing.
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [
        {
          id: 'p1',
          personType: 'STAFF',
          organization: { id: 'org-uuid-1', name: 'Улыбка', type: 'CLINIC', originalId: 'clinic-1' },
          personRoles: [{ role: { key: 'doctor' } }],
        },
      ],
    });

    expect(contexts[0].scopeId).toBe('clinic-1');
    expect(contexts[0].scopeId).not.toBe('org-uuid-1');
  });

  it('speaks one vocabulary: a supplier organisation is SUPPLIER, not SUPPLIER_COMPANY', () => {
    // Every consumer filters on the legacy name, so a unified-only supplier was
    // invisible to all of them.
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [
        {
          id: 'p1',
          personType: 'SUPPLIER_REP',
          organization: { id: 'org-2', name: 'МедТорг', type: 'SUPPLIER_COMPANY', originalId: 'sup-1' },
          personRoles: [{ role: { key: 'seller' } }],
        },
      ],
    });

    expect(contexts[0].scopeType).toBe('SUPPLIER');
    expect(contexts[0].scopeId).toBe('sup-1');
  });

  it('uses the canonical supplier role when it is organization-scoped', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [
        {
          id: 'p1',
          personType: 'SUPPLIER_REP',
          organization: { id: 'org-2', name: 'МедТорг', type: 'SUPPLIER_COMPANY', originalId: 'sup-1' },
          personRoles: [{ scopeType: 'organization', scopeId: 'org-2', role: { key: 'seller' } }],
        },
      ],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].roleKey).toBe('seller');
    expect(contexts[0].organizationId).toBe('org-2');
  });

  it('merges a supplier reached from both halves', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      supplierMemberships: [
        { id: 'sm1', role: 'seller', supplierId: 'sup-1', supplier: { id: 'sup-1', name: 'МедТорг' } },
      ],
      persons: [
        {
          id: 'p1',
          personType: 'SUPPLIER_REP',
          organization: { id: 'org-2', name: 'МедТорг', type: 'SUPPLIER_COMPANY', originalId: 'sup-1' },
          personRoles: [{ scopeType: 'organization', scopeId: 'org-2', role: { key: 'seller' } }],
        },
      ],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].organizationId).toBe('org-2');
    expect(contexts[0].role).toBe('seller');
  });

  it('files a lecturer under LECTURER even though the Person hangs off the academy', () => {
    // Going by organisation type alone would file this as ACADEMY and leave it
    // beside the legacy LECTURER row as a second copy of one membership.
    const contexts = buildWorkspaceContexts({
      ...empty,
      lecturer: { id: 'lec-1', level: 'SENIOR', academy: { id: 'ac-1', name: 'DentAcademy' } },
      persons: [
        {
          id: 'p1',
          personType: 'LECTURER',
          originalId: 'lec-1',
          organization: { id: 'org-3', name: 'DentAcademy', type: 'ACADEMY', originalId: 'ac-1' },
          personRoles: [{ role: { key: 'lecturer' } }],
        },
      ],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].scopeType).toBe('LECTURER');
    expect(contexts[0].scopeId).toBe('lec-1');
  });


  it('fails closed for an orphan lecturer without an academy scope', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      lecturer: { id: 'orphan-lec', level: 'new', academy: null },
    });

    expect(contexts).toEqual([]);
  });

  it('includes a legacy laboratory membership as a laboratory workspace', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      laboratoryMemberships: [
        { id: 'lm1', role: 'manager', labId: 'lab-1', lab: { id: 'lab-1', name: 'Dental Lab' } },
      ],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0].scopeType).toBe('LABORATORY');
    expect(contexts[0].scopeId).toBe('lab-1');
    expect(contexts[0].roleLabel).toBe('Управляющий');
  });


  it('includes every legacy diagnostic-center role as a workspace', () => {
    const roles = ['owner', 'admin', 'manager', 'radiologist', 'operator'];
    const contexts = buildWorkspaceContexts({
      ...empty,
      diagnosticCenterMemberships: roles.map((role, index) => ({
        id: 'dm-' + index,
        role,
        centerId: 'center-' + index,
        center: { id: 'center-' + index, name: 'Center ' + index },
      })),
    });
    expect(contexts.map((c) => c.roleLabel)).toEqual([
      'Владелец',
      'Администратор',
      'Управляющий',
      'Рентгенолог',
      'Оператор',
    ]);
  });

  it('builds a clinic accountant workspace from canonical PersonRole over a legacy STUDENT membership', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      memberships: [{
        id: 'cm-accountant',
        role: 'STUDENT',
        clinicId: 'clinic-1',
        clinic: { id: 'clinic-1', name: 'Улыбка' },
      }],
      persons: [{
        id: 'p-accountant',
        personType: 'STAFF',
        organization: {
          id: 'org-accountant',
          name: 'Улыбка',
          type: 'CLINIC',
          originalId: 'clinic-1',
        },
        personRoles: [{
          scopeType: 'organization',
          scopeId: 'org-accountant',
          role: { key: 'accountant' },
        }],
      }],
    });

    expect(contexts).toHaveLength(1);
    expect(contexts[0]).toMatchObject({
      id: 'CLINIC:clinic-1',
      scopeType: 'CLINIC',
      scopeId: 'clinic-1',
      organizationId: 'org-accountant',
      roleKey: 'accountant',
      roleLabel: 'Бухгалтер',
    });
  });

  it('labels all partner roles without falling back to Участник', () => {
    const roles = [
      'diagnostic_owner', 'diagnostic_admin', 'diagnostic_manager', 'diagnostic_operator',
      'diagnostic_radiologist', 'diagnostic_reception', 'diagnostic_finance', 'diagnostic_quality',
      'medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager', 'medical_lab_reception',
      'medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_finance',
      'medical_lab_quality', 'dental_lab_owner', 'dental_lab_admin', 'dental_lab_manager',
      'lab_coordinator', 'dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician',
      'qc_specialist', 'lab_finance', 'accountant', 'academy_owner',
    ];
    for (const role of roles) expect(roleLabelFor(role)).not.toBe('Участник');
  });

  it('keeps distinct workspaces distinct', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      memberships: [
        { id: 'cm1', role: 'OWNER', clinicId: 'clinic-1', clinic: { id: 'clinic-1', name: 'Улыбка' } },
        { id: 'cm2', role: 'DOCTOR', clinicId: 'clinic-2', clinic: { id: 'clinic-2', name: 'Дента' } },
      ],
    });

    expect(contexts.map((c) => c.scopeId)).toEqual(['clinic-1', 'clinic-2']);
  });

  it('drops a Person with no organisation rather than inventing a workspace', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      persons: [{ id: 'p1', personType: 'PLATFORM_ADMIN', organization: null, personRoles: [] }],
    });

    expect(contexts).toEqual([]);
  });

  it('never returns a raw enum or a dotted key as the role label', () => {
    const contexts = buildWorkspaceContexts({
      ...empty,
      memberships: [
        { id: 'cm1', role: 'OWNER', clinicId: 'clinic-1', clinic: { id: 'clinic-1', name: 'Улыбка' } },
      ],
    });

    expect(contexts[0].roleLabel).toBe('Владелец');
    expect(contexts[0].roleLabel).not.toMatch(/^[A-Z_]+$/);
  });
});

describe('userRoleForPartnerRole', () => {
  it('maps every legacy partner role to a valid scoped application role', () => {
    const cases: Array<[string, string]> = [
      ['diagnostic_owner', 'OWNER'], ['diagnostic_admin', 'ADMIN'], ['diagnostic_manager', 'MANAGER'],
      ['diagnostic_operator', 'ASSISTANT'], ['diagnostic_radiologist', 'DOCTOR'], ['diagnostic_reception', 'ASSISTANT'], ['diagnostic_finance', 'ADMIN'], ['diagnostic_quality', 'ADMIN'],
      ['medical_lab_owner', 'OWNER'], ['medical_lab_admin', 'ADMIN'], ['medical_lab_manager', 'MANAGER'], ['medical_lab_reception', 'ASSISTANT'],
      ['medical_lab_technician', 'LAB'], ['medical_lab_validator', 'DOCTOR'], ['medical_lab_doctor', 'DOCTOR'], ['medical_lab_finance', 'ADMIN'], ['medical_lab_quality', 'ADMIN'],
      ['dental_lab_owner', 'OWNER'], ['dental_lab_admin', 'ADMIN'], ['dental_lab_manager', 'MANAGER'], ['lab_coordinator', 'ASSISTANT'],
      ['dental_technician', 'LAB'], ['cad_designer', 'LAB'], ['ceramist', 'LAB'], ['orthodontic_technician', 'LAB'], ['qc_specialist', 'ADMIN'], ['lab_finance', 'ADMIN'],
    ];
    for (const [key, expected] of cases) expect(userRoleForPartnerRole(key, 'PATIENT')).toBe(expected);
  });

  it('maps supplier roles to scoped application roles', () => {
    expect(userRoleForPartnerRole('owner', 'PATIENT')).toBe('OWNER');
    expect(userRoleForPartnerRole('admin', 'PATIENT')).toBe('ADMIN');
    expect(userRoleForPartnerRole('manager', 'PATIENT')).toBe('MANAGER');
    expect(userRoleForPartnerRole('seller', 'OWNER')).toBe('ASSISTANT');
    expect(userRoleForPartnerRole('cashier', 'OWNER')).toBe('CASHIER');
    expect(userRoleForPartnerRole('supplier_rep', 'OWNER')).toBe('ASSISTANT');
    expect(userRoleForPartnerRole('support', 'OWNER')).toBe('SUPPORT');
    expect(userRoleForPartnerRole('student', 'OWNER')).toBe('STUDENT');
    expect(userRoleForPartnerRole('member', 'OWNER')).toBe('PATIENT');
    expect(userRoleForPartnerRole('academy_owner', 'OWNER')).toBe('STUDENT');
  });

  it('fails closed to the current role for an unknown partner role', () => {
    expect(userRoleForPartnerRole('future_partner_role', 'PATIENT')).toBe('PATIENT');
  });
});

describe('roleLabelFor', () => {
  it('reads a dotted key, a bare key and an upper-case enum the same way', () => {
    expect(roleLabelFor('clinic.owner')).toBe('Владелец');
    expect(roleLabelFor('owner')).toBe('Владелец');
    expect(roleLabelFor('OWNER')).toBe('Владелец');
  });

  it('labels every canonical clinic role instead of returning the generic participant label', () => {
    expect(roleLabelFor('clinic.receptionist')).toBe('Регистратор');
    expect(roleLabelFor('receptionist')).toBe('Регистратор');
    expect(roleLabelFor('clinic.accountant')).toBe('Бухгалтер');
    expect(roleLabelFor('accountant')).toBe('Бухгалтер');
    expect(roleLabelFor('academy_owner')).toBe('Владелец академии');
  });

  it('labels legacy roles and laboratory membership fallbacks without generic participant labels', () => {
    const cases: Array<[string, string]> = [
      ['nurse', 'Ассистент / медсестра'],
      ['intern', 'Стажёр'],
      ['lab', 'Лаборант'],
      ['laboratory', 'Лаборатория'],
      ['laboratory_owner', 'Владелец лаборатории'],
      ['laboratory_admin', 'Администратор лаборатории'],
      ['laboratory_manager', 'Управляющий лаборатории'],
      ['laboratory_technician', 'Лаборант'],
      ['lab_diagnostic', 'Диагностическая лаборатория'],
      ['developer', 'Разработчик'],
      ['patient', 'Пациент'],
    ];
    for (const [role, label] of cases) expect(roleLabelFor(role)).toBe(label);
  });

  it('takes the first of several roles', () => {
    expect(roleLabelFor('doctor,assistant')).toBe('Врач');
  });

  it('falls back to a word, never to nothing', () => {
    expect(roleLabelFor(undefined)).toBe('Участник');
    expect(roleLabelFor('something_new')).toBe('Участник');
  });
});
