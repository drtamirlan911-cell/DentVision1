import { describe, expect, it } from 'vitest';
import {
  canChangeOrganizationMemberRoles,
  canManageOrganizationBranches,
  canManageDiagnosticEquipmentCatalog,
  canRemoveOrganizationMembers,
  isOrganizationAdministratorRole,
  resolveBranchManagementRoleKey,
} from './branchManagementAccess';

describe('canManageOrganizationBranches', () => {
  it.each([
    'owner', 'org_owner', 'admin', 'org_admin',
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN',
    'MEDICAL_LAB_ADMIN', 'DENTAL_LAB_ADMIN',
    'diagnostic.owner', 'diagnostic.admin', 'medical_lab.admin', 'dental_lab.admin',
    'diagnostic_finance,diagnostic_admin', 'diagnostic.finance,diagnostic.admin',
  ])('allows organization owner/admin roles with staff management permission: %s', (role) => {
    expect(canManageOrganizationBranches(role, true)).toBe(true);
  });

  it.each([
    'diagnostic_manager', 'DIAGNOSTIC_MANAGER', 'manager', 'radiologist',
    'medical_lab_manager', 'dental_lab_manager', 'diagnostic_finance',
    'diagnostic_finance,diagnostic_manager', 'diagnostic.manager', 'medical_lab.manager',
    'SUPERADMIN', 'PLATFORM_OWNER', 'PLATFORM_ADMIN', 'platform.owner', 'platform.admin', '', null, undefined,
  ])('denies non-owner/admin roles even when a permission is present: %s', (role) => {
    expect(canManageOrganizationBranches(role, true)).toBe(false);
  });

  it.each(['OWNER', 'ADMIN', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_OWNER'])('denies role-compatible identities without staff management permission: %s', (role) => {
    expect(canManageOrganizationBranches(role, false)).toBe(false);
  });
});

describe('resolveBranchManagementRoleKey', () => {
  it('uses the active workspace role instead of a broader global compatibility role', () => {
    expect(resolveBranchManagementRoleKey('diagnostic_finance')).toBe('diagnostic_finance');
  });

  it('fails closed when the active workspace role has not loaded', () => {
    expect(resolveBranchManagementRoleKey(undefined)).toBe('');
    expect(resolveBranchManagementRoleKey(null)).toBe('');
  });

  it('does not convert global Super Admin into partner branch membership', () => {
    expect(resolveBranchManagementRoleKey(undefined)).toBe('');
  });

  it('preserves an explicit canonical partner role in a selected workspace', () => {
    expect(resolveBranchManagementRoleKey('diagnostic.owner')).toBe('diagnostic.owner');
  });
});

describe('canChangeOrganizationMemberRoles', () => {
  it.each([
    'owner', 'org_owner', 'diagnostic_owner', 'medical_lab_owner', 'dental_lab_owner',
    'diagnostic.owner', 'medical_lab.owner', 'dental_lab.owner',
  ])('allows the owner role to change partner member roles: %s', (role) => {
    expect(canChangeOrganizationMemberRoles(role)).toBe(true);
  });

  it.each([
    'diagnostic_admin', 'medical_lab_admin', 'dental_lab_admin',
    'diagnostic.admin', 'medical_lab.admin', 'dental_lab.admin',
    'diagnostic_manager', 'diagnostic.manager', 'diagnostic_finance', 'SUPERADMIN', 'PLATFORM_OWNER', '', null, undefined,
  ])('denies non-owner roles from changing partner member roles: %s', (role) => {
    expect(canChangeOrganizationMemberRoles(role)).toBe(false);
  });
});

describe('isOrganizationAdministratorRole', () => {
  it.each([
    'admin', 'org_admin', 'diagnostic_admin', 'medical_lab_admin', 'dental_lab_admin',
    'diagnostic.admin', 'medical_lab.admin', 'dental_lab.admin',
  ])('recognizes the canonical and legacy administrator alias: %s', (role) => {
    expect(isOrganizationAdministratorRole(role)).toBe(true);
  });

  it.each(['owner', 'manager', 'diagnostic_manager', 'medical_lab_manager', 'quality', 'SUPERADMIN', '', null, undefined])(
    'does not classify non-administrator roles as admin: %s',
    (role) => expect(isOrganizationAdministratorRole(role)).toBe(false),
  );
});

describe('canRemoveOrganizationMembers', () => {
  it.each([
    'owner', 'org_owner', 'admin', 'org_admin',
    'diagnostic_owner', 'diagnostic_admin',
    'medical_lab_owner', 'medical_lab_admin',
    'dental_lab_owner', 'dental_lab_admin',
    'diagnostic.owner', 'diagnostic.admin',
    'medical_lab.owner', 'medical_lab.admin',
    'dental_lab.owner', 'dental_lab.admin',
  ])('allows organization owners and admins to remove team members: %s', (role) => {
    expect(canRemoveOrganizationMembers(role)).toBe(true);
  });

  it.each([
    'diagnostic_manager', 'diagnostic.manager', 'diagnostic_finance', 'diagnostic_radiologist',
    'SUPERADMIN', 'PLATFORM_OWNER', '', null, undefined,
  ])('does not grant team removal to non-member/platform roles: %s', (role) => {
    expect(canRemoveOrganizationMembers(role)).toBe(false);
  });
});

describe('canManageDiagnosticEquipmentCatalog', () => {
  it.each([
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_DIRECTOR',
    'OWNER', 'ADMIN', 'DIRECTOR', 'ORG_OWNER', 'ORG_ADMIN',
  ])('allows an authorized center management role with diagnostics.manage: %s', (role) => {
    expect(canManageDiagnosticEquipmentCatalog(role, true)).toBe(true);
  });

  it.each([
    'DIAGNOSTIC_MANAGER', 'MANAGER', 'ORG_MANAGER',
    'RADIOLOGIST', 'DIAGNOSTIC_QUALITY', 'DIAGNOSTIC_FINANCE',
    'DIAGNOSTIC_OPERATOR', 'PLATFORM_OWNER', 'platform_admin', '', null, undefined,
  ])('denies clinical, finance and platform roles from catalog administration: %s', (role) => {
    expect(canManageDiagnosticEquipmentCatalog(role, true)).toBe(false);
  });

  it('requires the scoped diagnostics.manage permission for managers', () => {
    expect(canManageDiagnosticEquipmentCatalog('DIAGNOSTIC_OWNER', false)).toBe(false);
  });

  it('preserves the explicit Super Admin bypass', () => {
    expect(canManageDiagnosticEquipmentCatalog(undefined, false, true)).toBe(true);
  });
});
