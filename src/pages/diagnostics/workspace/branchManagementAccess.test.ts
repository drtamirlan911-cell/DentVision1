import { describe, expect, it } from 'vitest';
import { canManageOrganizationBranches } from './branchManagementAccess';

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

  it.each(['OWNER', 'ADMIN', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_OWNER'])
    ('denies role-compatible identities without staff management permission: %s', (role) => {
      expect(canManageOrganizationBranches(role, false)).toBe(false);
    });
});
