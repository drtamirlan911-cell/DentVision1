import { describe, expect, it } from 'vitest';
import {
  canManageDiagnosticCenterCatalogRoleKeys,
  canManageDiagnosticCenterTeamRoleKeys,
  resolveDiagnosticCenterTeamBranchId,
} from './diagnosticCenterTeamAccess.js';

describe('diagnostic-centre team management role aliases', () => {
  it.each([
    'owner', 'diagnostic_owner', 'diagnostic.owner',
    'diagnostic_admin', 'diagnostic.admin',
    'diagnostic_manager', 'diagnostic.manager',
    'diagnostic_director', 'diagnostic.director',
  ])('allows organization managers using the %s role key', (role) => {
    expect(canManageDiagnosticCenterTeamRoleKeys([role])).toBe(true);
  });

  it.each([
    'diagnostic_finance', 'diagnostic.finance',
    'diagnostic_radiologist', 'diagnostic.radiologist',
    'radiology_technician', 'diagnostic_reception', 'diagnostic.quality',
  ])('does not grant team administration to %s', (role) => {
    expect(canManageDiagnosticCenterTeamRoleKeys([role])).toBe(false);
  });

  it('evaluates only roles supplied by the active organization', () => {
    expect(canManageDiagnosticCenterTeamRoleKeys(['diagnostic_finance', 'diagnostic.manager'])).toBe(true);
    expect(canManageDiagnosticCenterTeamRoleKeys(['diagnostic_finance'])).toBe(false);
  });
  it.each([
    'medical_lab_admin',
    'medical_lab_manager',
    'dental_lab_admin',
    'dental_lab_manager',
    'supplier_admin',
    'employer_manager',
  ])('does not grant diagnostic team administration to another partner family: %s', (role) => {
    expect(canManageDiagnosticCenterTeamRoleKeys([role])).toBe(false);
  });
});

describe('diagnostic-centre team branch scope', () => {
  const selectedBranch = {
    branchId: 'branch-a',
    assignedBranchId: 'branch-a',
    branchIds: ['branch-a', 'branch-b'],
  };

  it('restricts diagnostic managers to the selected assigned branch', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager'], selectedBranch)).toBe('branch-a');
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic.manager'], selectedBranch)).toBe('branch-a');
    expect(resolveDiagnosticCenterTeamBranchId(['manager'], selectedBranch)).toBe('branch-a');
  });

  it('does not widen a branch manager when they also hold finance or quality roles', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager', 'diagnostic_finance'], selectedBranch)).toBe('branch-a');
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager', 'diagnostic_quality'], selectedBranch)).toBe('branch-a');
  });

  it('keeps branch scope for a manager who also has a resource-assigned radiologist role', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager', 'radiologist'], selectedBranch)).toBe('branch-a');
  });

  it('keeps organization leadership scope for an owner who also has a radiologist role', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_owner', 'radiologist'], selectedBranch)).toBeUndefined();
  });

  it('keeps organization-wide leadership at organization scope', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_owner'], selectedBranch)).toBeUndefined();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_admin'], selectedBranch)).toBeUndefined();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager', 'diagnostic_owner'], selectedBranch)).toBeUndefined();
    expect(resolveDiagnosticCenterTeamBranchId(['org_admin'], selectedBranch)).toBeUndefined();
  });

  it('fails closed for unknown roles and missing or unassigned branches', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_finance'], selectedBranch)).toBeNull();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager'], {
      branchIds: ['branch-a', 'branch-b'],
    })).toBeNull();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager'], {
      branchId: 'branch-c',
      branchIds: ['branch-a', 'branch-b'],
    })).toBeNull();
  });
});

describe('diagnostic-center catalog management roles', () => {
  it.each([
    'DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_DIRECTOR',
    'OWNER', 'ADMIN', 'DIRECTOR', 'ORG_OWNER', 'ORG_ADMIN', 'ORG_DIRECTOR',
  ])('allows organization-wide center leadership: %s', (role) => {
    expect(canManageDiagnosticCenterCatalogRoleKeys([role])).toBe(true);
  });

  it.each([
    'DIAGNOSTIC_MANAGER', 'MANAGER', 'ORG_MANAGER',
    'RADIOLOGIST', 'DIAGNOSTIC_QUALITY', 'DIAGNOSTIC_FINANCE',
    'DIAGNOSTIC_OPERATOR', 'PLATFORM_OWNER',
  ])('denies branch and specialist roles from the global catalogue: %s', (role) => {
    expect(canManageDiagnosticCenterCatalogRoleKeys([role])).toBe(false);
  });

  it('normalizes dotted legacy organization role aliases', () => {
    expect(canManageDiagnosticCenterCatalogRoleKeys(['diagnostic.owner'])).toBe(true);
    expect(canManageDiagnosticCenterCatalogRoleKeys(['diagnostic.manager'])).toBe(false);
  });

  it('does not let a branch manager widen access through a combined role set', () => {
    expect(canManageDiagnosticCenterCatalogRoleKeys(['DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_FINANCE'])).toBe(false);
    expect(canManageDiagnosticCenterCatalogRoleKeys(['DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_ADMIN'])).toBe(true);
  });
});
