import { describe, expect, it } from 'vitest';
import {
  canChangeOrganizationMemberRoles,
  canManageOrganizationBranches,
  canRemoveOrganizationMembers,
  resolveBranchManagementRoleKey,
} from './branchManagementAccess';

describe('canManageOrganizationBranches', () => {
  it.each([
    'SUPERADMIN', 'owner', 'org_owner', 'admin', 'org_admin',
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN',
    'MEDICAL_LAB_ADMIN', 'DENTAL_LAB_ADMIN',
    'diagnostic_finance,diagnostic_admin',
  ])('allows organization owner/admin roles with staff management permission: %s', (role) => {
    expect(canManageOrganizationBranches(role, true)).toBe(true);
  });

  it.each([
    'diagnostic_manager', 'DIAGNOSTIC_MANAGER', 'manager', 'radiologist',
    'medical_lab_manager', 'dental_lab_manager', 'diagnostic_finance',
    'diagnostic_finance,diagnostic_manager', 'PLATFORM_OWNER', 'PLATFORM_ADMIN', '', null, undefined,
  ])('denies non-owner/admin roles even when a permission is present: %s', (role) => {
    expect(canManageOrganizationBranches(role, true)).toBe(false);
  });

  it.each(['OWNER', 'ADMIN', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_OWNER'])('denies role-compatible identities without staff management permission: %s', (role) => {
    expect(canManageOrganizationBranches(role, false)).toBe(false);
  });
});

describe('resolveBranchManagementRoleKey', () => {
  it('uses the active workspace role instead of a broader global compatibility role', () => {
    expect(resolveBranchManagementRoleKey('diagnostic_finance', 'ADMIN')).toBe('diagnostic_finance');
  });

  it('fails closed when the active workspace role has not loaded', () => {
    expect(resolveBranchManagementRoleKey(undefined, 'ADMIN')).toBe('');
    expect(resolveBranchManagementRoleKey(null, 'PLATFORM_OWNER')).toBe('');
  });

  it('preserves the dedicated Super Admin platform context', () => {
    expect(resolveBranchManagementRoleKey(undefined, 'SUPERADMIN')).toBe('SUPERADMIN');
  });
});

describe('canChangeOrganizationMemberRoles', () => {
  it.each([
    'owner', 'org_owner', 'diagnostic_owner', 'medical_lab_owner', 'dental_lab_owner',
  ])('allows the owner role to change partner member roles: %s', (role) => {
    expect(canChangeOrganizationMemberRoles(role)).toBe(true);
  });

  it.each([
    'diagnostic_admin', 'medical_lab_admin', 'dental_lab_admin',
    'diagnostic_manager', 'diagnostic_finance', 'SUPERADMIN', 'PLATFORM_OWNER', '', null, undefined,
  ])('denies non-owner roles from changing partner member roles: %s', (role) => {
    expect(canChangeOrganizationMemberRoles(role)).toBe(false);
  });
});

describe('canRemoveOrganizationMembers', () => {
  it.each([
    'owner', 'org_owner', 'admin', 'org_admin',
    'diagnostic_owner', 'diagnostic_admin',
    'medical_lab_owner', 'medical_lab_admin',
    'dental_lab_owner', 'dental_lab_admin',
  ])('allows organization owners and admins to remove team members: %s', (role) => {
    expect(canRemoveOrganizationMembers(role)).toBe(true);
  });

  it.each([
    'diagnostic_manager', 'diagnostic_finance', 'diagnostic_radiologist',
    'SUPERADMIN', 'PLATFORM_OWNER', '', null, undefined,
  ])('does not grant team removal to non-member/platform roles: %s', (role) => {
    expect(canRemoveOrganizationMembers(role)).toBe(false);
  });
});
