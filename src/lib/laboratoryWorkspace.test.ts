import { describe, expect, it } from 'vitest';
import { resolveLaboratoryWorkspaceKind } from './laboratoryWorkspace';

describe('resolveLaboratoryWorkspaceKind', () => {
  it('uses the scoped medical-lab role instead of the legacy OWNER JWT role', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'medical_lab_owner',
      effectiveRole: 'owner',
      organizationType: 'LABORATORY',
    })).toBe('medical');
  });

  it('keeps a dental-lab owner in the dental production workspace', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'dental_lab_owner',
      effectiveRole: 'owner',
      organizationType: 'LABORATORY',
    })).toBe('dental');
  });

  it('keeps legacy dental-lab staff in dental production despite a mixed fallback role list', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'laboratory_technician,medical_lab_technician,dental_technician',
      organizationType: 'LABORATORY',
    })).toBe('dental');
  });

  it('accepts a role list and recognizes a medical-lab capability within it', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'laboratory_manager,medical_lab_validator',
      organizationType: 'LABORATORY',
    })).toBe('medical');
  });

  it('preserves the legacy lab_diagnostic role as a medical-laboratory context', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'lab_diagnostic',
      organizationType: 'LABORATORY',
    })).toBe('medical');
  })

  it('normalizes dotted medical and dental laboratory scoped role keys', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'medical_lab.owner',
      organizationType: 'LABORATORY',
    })).toBe('medical')
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'dental_lab.technician',
      organizationType: 'LABORATORY',
    })).toBe('dental')
  });

  it('uses the route hint only when no scoped lab role is available', () => {
    expect(resolveLaboratoryWorkspaceKind({
      workspaceParam: 'medical-lab',
      effectiveRole: 'owner',
      organizationType: 'LABORATORY',
    })).toBe('medical');
  });

  it('uses MEDICAL_LAB organization type when only a generic owner role is available', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'owner',
      organizationType: 'MEDICAL_LAB',
    })).toBe('medical');
  });

  it('uses DENTAL_LAB organization type when only a generic owner role is available', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'owner',
      organizationType: 'DENTAL_LAB',
    })).toBe('dental');
  });

  it('does not infer a laboratory vertical from shared legacy owner, admin, or manager roles', () => {
    for (const roleKey of ['laboratory_owner', 'laboratory_admin', 'laboratory_manager']) {
      expect(resolveLaboratoryWorkspaceKind({
        roleKey,
        organizationType: 'LABORATORY',
      })).toBe('generic');
    }
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'laboratory_manager,medical_lab_validator',
      organizationType: 'LABORATORY',
    })).toBe('medical');
  });

  it('uses the explicit dental route hint when a legacy shared lab scope has a generic role', () => {
    expect(resolveLaboratoryWorkspaceKind({
      workspaceParam: 'dental-lab',
      effectiveRole: 'owner',
      organizationType: 'LABORATORY',
    })).toBe('dental');
  });

  it('does not guess a vertical from the shared LABORATORY organization type and generic role', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'owner',
      organizationType: 'LABORATORY',
    })).toBe('generic');
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'manager',
      organizationType: 'LABORATORY',
    })).toBe('generic');
  });

  it('does not classify unrelated organizations as a laboratory cabinet', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'employer_owner',
      organizationType: 'EMPLOYER',
    })).toBe('generic');
  });
});


describe('laboratory workspace identity priority', () => {
  it('does not infer a shared legacy laboratory vertical from a stale global specialist role', () => {
    expect(resolveLaboratoryWorkspaceKind({
      effectiveRole: 'medical_lab_technician',
      organizationType: 'LABORATORY',
    })).toBe('generic');
    expect(resolveLaboratoryWorkspaceKind({
      effectiveRole: 'dental_technician',
      organizationType: 'LABORATORY',
    })).toBe('generic');
  });


  it('does not allow a legacy global dental role to override the selected medical-lab membership', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'medical_lab_owner',
      effectiveRole: 'dental_technician',
      organizationType: 'LABORATORY',
    })).toBe('medical');
  });

  it('does not allow a legacy global medical role to override the selected dental-lab membership', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'dental_lab_owner',
      effectiveRole: 'medical_lab_technician',
      organizationType: 'LABORATORY',
    })).toBe('dental');
  });

  it('does not let a query parameter override a generic active membership role', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'owner',
      workspaceParam: 'medical-lab',
      effectiveRole: 'medical_lab_technician',
      organizationType: 'LABORATORY',
    })).toBe('generic');
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'manager',
      workspaceParam: 'dental-lab',
      effectiveRole: 'dental_technician',
      organizationType: 'LABORATORY',
    })).toBe('generic');
  });

  it('prefers the canonical organization vertical over an incompatible query hint', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'owner',
      workspaceParam: 'dental-lab',
      organizationType: 'MEDICAL_LABORATORY',
    })).toBe('medical');
  });

  it('routes the canonical scoped lab_finance role to dental-lab finance despite stale global roles and URL hints', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'lab_finance',
      effectiveRole: 'medical_lab_technician',
      workspaceParam: 'medical-lab',
      organizationType: 'LABORATORY',
    })).toBe('dental');
  });

  it('does not let a stale global lab_finance role or dental URL hint override a generic active membership', () => {
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'owner',
      effectiveRole: 'lab_finance',
      workspaceParam: 'dental-lab',
      organizationType: 'LABORATORY',
    })).toBe('generic');
    expect(resolveLaboratoryWorkspaceKind({
      roleKey: 'finance',
      effectiveRole: 'lab_finance',
      organizationType: 'LABORATORY',
    })).toBe('generic');
  });


});
