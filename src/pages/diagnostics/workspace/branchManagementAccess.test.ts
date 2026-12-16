import { describe, expect, it } from 'vitest';
import { canManageOrganizationBranches } from './branchManagementAccess';

describe('canManageOrganizationBranches', () => {
  it.each([
    'SUPERADMIN', 'owner', 'org_owner', 'admin', 'org_admin',
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN',
    'MEDICAL_LAB_ADMIN', 'DENTAL_LAB_ADMIN',
  ])('allows organization-level administrators: %s', (role) => {
    expect(canManageOrganizationBranches(role)).toBe(true);
  });

  it.each([
    'diagnostic_manager', 'DIAGNOSTIC_MANAGER', 'manager', 'radiologist',
    'medical_lab_manager', 'dental_lab_manager', 'diagnostic_finance',
    'PLATFORM_OWNER', '', null, undefined,
  ])('does not expose organization branch administration to %s', (role) => {
    expect(canManageOrganizationBranches(role)).toBe(false);
  });
});
