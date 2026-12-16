import { describe, expect, it } from 'vitest';
import { canManageDiagnosticCenterTeamRoleKeys } from './diagnosticCenterTeamAccess.js';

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
