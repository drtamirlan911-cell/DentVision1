import { describe, expect, it } from 'vitest';
import {
  canManageDiagnosticCenterTeamRoleKeys,
  resolveDiagnosticCenterTeamBranchId,
} from './diagnosticCenterTeamAccess.js';

describe('diagnostic-centre team management role aliases', () => {
  it.each([
    'owner',
    'diagnostic_owner',
    'diagnostic.owner',
    'diagnostic_admin',
    'diagnostic.admin',
    'diagnostic_manager',
    'diagnostic.manager',
    'diagnostic_director',
    'diagnostic.director',
  ])('allows organization managers using the %s role key', (role) => {
    expect(canManageDiagnosticCenterTeamRoleKeys([role])).toBe(true);
  });

  it.each([
    'diagnostic_finance',
    'diagnostic.finance',
    'diagnostic_radiologist',
    'diagnostic.radiologist',
    'radiology_technician',
    'diagnostic_reception',
    'diagnostic.quality',
  ])('does not grant team administration to %s', (role) => {
    expect(canManageDiagnosticCenterTeamRoleKeys([role])).toBe(false);
  });

  it('evaluates only the roles supplied by the active organization', () => {
    expect(canManageDiagnosticCenterTeamRoleKeys(['diagnostic_finance', 'diagnostic.manager'])).toBe(true);
    expect(canManageDiagnosticCenterTeamRoleKeys(['diagnostic_finance'])).toBe(false);
  });
});


describe('diagnostic-centre team branch scope', () => {
  const selectedBranch = {
    branchId: 'branch-a',
    assignedBranchId: 'branch-a',
    branchIds: ['branch-a', 'branch-b'],
  };

  it('restricts a diagnostic manager to the selected assigned branch', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager'], selectedBranch)).toBe('branch-a');
  });

  it('normalizes dotted diagnostic role aliases before checking scope', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic.manager'], selectedBranch)).toBe('branch-a');
  });

  it('fails closed when a branch-scoped manager has no valid branch context', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager'], {
      branchIds: ['branch-a', 'branch-b'],
    })).toBeNull();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager'], {
      branchId: 'branch-c',
      branchIds: ['branch-a', 'branch-b'],
    })).toBeNull();
  });

  it('keeps organization-scoped owners and administrators unrestricted', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_owner'], selectedBranch)).toBeUndefined();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_admin'], selectedBranch)).toBeUndefined();
    expect(resolveDiagnosticCenterTeamBranchId(['diagnostic_manager', 'diagnostic_owner'], selectedBranch)).toBeUndefined();
  });

  it('keeps legacy organization-wide manager aliases compatible', () => {
    expect(resolveDiagnosticCenterTeamBranchId(['manager'], selectedBranch)).toBeUndefined();
  });
});
