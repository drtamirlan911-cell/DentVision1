import { describe, expect, it } from 'vitest';
import { isMedicalLabAssignmentRole, medicalLabAssignmentRoleForWorkspaceRole, medicalLabRoleAllows, medicalLabCanManageFinance, medicalLabEffectiveCapabilities, medicalLabOrderAcceptsPayment, medicalLabRolesForWorkspace, resolveMedicalLabDirectIntakeScope, resolveMedicalLabOrderAccessScope, resolveMedicalLabTeamAccessScope, resolveMedicalLabFinanceAccessScope, selectUniqueMedicalLabMembershipId } from './medicalLabAccess.js';

describe('medical laboratory scoped role capabilities', () => {
  it('applies individual finance ALLOW and DENY overrides after the role baseline', () => {
    expect(medicalLabCanManageFinance(['medical_lab_owner'], { permissions: [], denied: [] })).toBe(true);
    expect(medicalLabCanManageFinance(['medical_lab_manager'], { permissions: ['billing.manage'], denied: [] })).toBe(true);
    expect(medicalLabCanManageFinance(['medical_lab_manager'], { permissions: ['billing.manage'], denied: ['billing.manage'] })).toBe(false);
    expect(medicalLabCanManageFinance(['medical_lab_finance'], { permissions: [], denied: ['billing.manage'] })).toBe(false);
    expect(medicalLabCanManageFinance(['medical_lab_technician'], { permissions: [], denied: [] })).toBe(false);
  });


  it('exposes effective finance capabilities to the workspace with DENY taking precedence', () => {
    expect(medicalLabEffectiveCapabilities(['medical_lab_manager'], {
      permissions: ['billing.manage'], denied: [],
    })).toEqual(expect.arrayContaining(['finance.manage', 'finance.read']));

    expect(medicalLabEffectiveCapabilities(['medical_lab_owner'], {
      permissions: [], denied: ['billing.manage'],
    })).not.toContain('finance.manage');

    expect(medicalLabEffectiveCapabilities(['medical_lab_technician'], {
      permissions: ['billing.manage'], denied: ['billing.read'],
    })).not.toContain('finance.read');
  });

  it('applies canonical organization DENY overrides to operational capabilities', () => {
    const roles = ['medical_lab_owner'];
    const baseline = {
      permissions: ['lab.read', 'lab.write', 'lab.manage', 'medical.read', 'staff.read', 'staff.write', 'staff.manage'],
      denied: [],
    };
    const deniedWrite = medicalLabEffectiveCapabilities(roles, {
      ...baseline,
      permissions: ['lab.read', 'staff.read', 'staff.write', 'staff.manage'],
      denied: ['lab.write', 'lab.manage'],
    });
    expect(deniedWrite).not.toContain('specimen.collect');
    expect(deniedWrite).not.toContain('order.assign');
    expect(deniedWrite).not.toContain('result.write');
    expect(deniedWrite).toContain('intake.read');

    const deniedClinical = medicalLabEffectiveCapabilities(roles, {
      ...baseline,
      permissions: ['lab.read', 'lab.write', 'staff.read', 'staff.write', 'staff.manage'],
      denied: ['medical.read', 'lab.manage'],
    });
    expect(deniedClinical).not.toContain('result.verify');
    expect(deniedClinical).not.toContain('result.interpret');
    expect(deniedClinical).not.toContain('quality.perform');
  });

  it('requires canonical permission keys for role-derived staff and intake capabilities', () => {
    expect(medicalLabEffectiveCapabilities(['medical_lab_owner'], {
      permissions: ['lab.read', 'lab.write', 'lab.manage', 'medical.read', 'billing.read', 'billing.manage'],
      denied: ['staff.read', 'staff.write', 'staff.manage'],
    })).not.toContain('staff.read');

    expect(medicalLabEffectiveCapabilities(['medical_lab_owner'], {
      permissions: ['lab.write', 'lab.manage', 'medical.read', 'billing.read', 'billing.manage'],
      denied: ['lab.read'],
    })).not.toContain('intake.read');
  });

  it('supports canonical billing ALLOW while preserving DENY precedence', () => {
    expect(medicalLabEffectiveCapabilities(['medical_lab_manager'], {
      permissions: ['lab.read', 'lab.write', 'billing.read', 'billing.manage'],
      denied: [],
    })).toEqual(expect.arrayContaining(['finance.read', 'finance.manage']));

    expect(medicalLabEffectiveCapabilities(['medical_lab_manager'], {
      permissions: ['lab.read', 'lab.write', 'billing.manage'],
      denied: ['billing.read', 'billing.manage'],
    })).not.toContain('finance.manage');
  });

  it('allows payment only for non-cancelled direct lab order states', () => {
    for (const status of ['ordered', 'sample_collected', 'received', 'processing', 'result_ready', 'verified']) {
      expect(medicalLabOrderAcceptsPayment(status)).toBe(true);
    }
    expect(medicalLabOrderAcceptsPayment('cancelled')).toBe(false);
    expect(medicalLabOrderAcceptsPayment('draft')).toBe(false);
    expect(medicalLabOrderAcceptsPayment('unknown')).toBe(false);
  });

  it('requires the canonical lab.read permission for every operational role and excludes finance-only roles', () => {
    for (const role of [
      'medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager', 'medical_lab_reception',
      'medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_quality',
    ]) {
      expect(medicalLabRoleAllows([role], 'order.read')).toBe(true);
    }
    expect(medicalLabRoleAllows(['medical_lab_finance'], 'order.read')).toBe(false);

    const ownerCapabilities = medicalLabEffectiveCapabilities(['medical_lab_owner'], {
      permissions: ['lab.read', 'lab.write', 'lab.manage', 'medical.read', 'staff.read', 'staff.write', 'staff.manage'],
      denied: [],
    });
    expect(ownerCapabilities).toContain('order.read');

    const deniedRead = medicalLabEffectiveCapabilities(['medical_lab_owner'], {
      permissions: ['lab.write', 'lab.manage', 'medical.read', 'staff.read', 'staff.write', 'staff.manage'],
      denied: ['lab.read'],
    });
    expect(deniedRead).not.toContain('order.read');
  });

  it('allows technicians to record results but not validate or perform quality sign-off', () => {
    const roles = ['medical_lab_technician'];
    expect(medicalLabRoleAllows(roles, 'result.write')).toBe(true);
    expect(medicalLabRoleAllows(roles, 'result.verify')).toBe(false);
    expect(medicalLabRoleAllows(roles, 'quality.perform')).toBe(false);
  });

  it('allows only the validator role to release validated results', () => {
    expect(medicalLabRoleAllows(['medical_lab_validator'], 'result.verify')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_owner'], 'result.verify')).toBe(false);
    expect(medicalLabRoleAllows(['medical_lab_admin'], 'result.verify')).toBe(false);
    expect(medicalLabRoleAllows(['medical_lab_doctor'], 'result.verify')).toBe(false);
  });

  it('keeps clinical interpretation separate from bench result entry', () => {
    expect(medicalLabRoleAllows(['medical_lab_doctor'], 'result.interpret')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_doctor'], 'result.write')).toBe(false);
    expect(medicalLabRoleAllows(['medical_lab_technician'], 'result.interpret')).toBe(false);
  });

  it('allows quality controllers to perform QC but not alter laboratory results', () => {
    expect(medicalLabRoleAllows(['medical_lab_quality'], 'quality.perform')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_quality'], 'result.write')).toBe(false);
    expect(medicalLabRoleAllows(['medical_lab_quality'], 'result.verify')).toBe(false);
  });

  it('allows finance visibility to owner, admin, manager, reception and finance roles only', () => {
    for (const role of ['medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager', 'medical_lab_reception', 'medical_lab_finance']) {
      expect(medicalLabRoleAllows([role], 'finance.read')).toBe(true);
    }
    expect(medicalLabRoleAllows(['medical_lab_owner'], 'finance.manage')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_finance'], 'finance.manage')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_admin'], 'finance.manage')).toBe(false);
    expect(medicalLabRoleAllows(['medical_lab_manager'], 'finance.manage')).toBe(false);
    for (const role of ['medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_quality']) {
      expect(medicalLabRoleAllows([role], 'finance.read')).toBe(false);
      expect(medicalLabRoleAllows([role], 'finance.manage')).toBe(false);
    }
  });

  it('matches the canonical organization staff permissions', () => {
    expect(medicalLabRoleAllows(['medical_lab_owner'], 'staff.read')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_owner'], 'staff.write')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_owner'], 'staff.manage')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_admin'], 'staff.read')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_admin'], 'staff.write')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_manager'], 'staff.read')).toBe(true);
    for (const role of ['medical_lab_technician', 'medical_lab_validator', 'medical_lab_quality', 'medical_lab_finance']) {
      expect(medicalLabRoleAllows([role], 'staff.read')).toBe(false);
      expect(medicalLabRoleAllows([role], 'staff.write')).toBe(false);
      expect(medicalLabRoleAllows([role], 'staff.manage')).toBe(false);
    }
  });

  it('supports union of multiple explicit roles in the same organization', () => {
    const roles = ['medical_lab_technician', 'medical_lab_validator'];
    expect(medicalLabRoleAllows(roles, 'result.write')).toBe(true);
    expect(medicalLabRoleAllows(roles, 'result.verify')).toBe(true);
  });

  it('fails closed for generic or unrelated roles', () => {
    expect(medicalLabRoleAllows(['OWNER', 'LAB', 'doctor'], 'result.verify')).toBe(false);
    expect(medicalLabRolesForWorkspace(['MEDICAL_LAB_TECHNICIAN', 'doctor', 'medical_lab_technician']))
      .toEqual(['medical_lab_technician']);
  });
});

describe('medical laboratory finance scope', () => {
  it('keeps owner, admin and finance roles at organization level', () => {
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_owner'], 'branch-a')).toEqual({ kind: 'organization' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_admin'], null)).toEqual({ kind: 'organization' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_finance'], 'branch-a')).toEqual({ kind: 'organization' });
  });

  it('restricts manager and reception finance to their active branch', () => {
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_manager'], 'branch-a')).toEqual({ kind: 'branch', branchId: 'branch-a' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_reception'], 'branch-b')).toEqual({ kind: 'branch', branchId: 'branch-b' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_technician'], 'branch-c')).toEqual({ kind: 'branch', branchId: 'branch-c' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_manager'], null)).toEqual({ kind: 'denied' });
  });

  it('does not grant organization payouts through branch or clinical roles', () => {
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_manager', 'medical_lab_finance'], 'branch-a')).toEqual({ kind: 'organization' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_technician'], 'branch-a')).toEqual({ kind: 'branch', branchId: 'branch-a' });
    expect(resolveMedicalLabFinanceAccessScope(['medical_lab_validator'], 'branch-a')).toEqual({ kind: 'denied' });
  });
});

describe('medical laboratory team directory scope', () => {
  it('grants the full roster only to owner and admin roles', () => {
    expect(resolveMedicalLabTeamAccessScope(['medical_lab_owner'], null)).toEqual({ kind: 'organization' });
    expect(resolveMedicalLabTeamAccessScope(['medical_lab_admin'], 'branch-a')).toEqual({ kind: 'organization' });
  });

  it('limits a manager to the selected active branch', () => {
    expect(resolveMedicalLabTeamAccessScope(['medical_lab_manager'], 'branch-a'))
      .toEqual({ kind: 'branch', branchId: 'branch-a' });
    expect(resolveMedicalLabTeamAccessScope(['medical_lab_manager'], null)).toEqual({ kind: 'denied' });
  });

  it('does not let a quality role widen a branch manager roster', () => {
    expect(resolveMedicalLabTeamAccessScope(['medical_lab_manager', 'medical_lab_quality'], 'branch-a'))
      .toEqual({ kind: 'branch', branchId: 'branch-a' });
  });

  it('keeps assigned specialists and non-manager roles out of the team directory', () => {
    for (const role of ['medical_lab_quality', 'medical_lab_finance', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_technician']) {
      expect(resolveMedicalLabTeamAccessScope([role], 'branch-a')).toEqual({ kind: 'denied' });
    }
  });

  it('normalizes dotted role aliases before resolving team scope', () => {
    expect(medicalLabRolesForWorkspace(['MEDICAL_LAB.MANAGER', 'medical_lab.quality']))
      .toEqual(['medical_lab_manager', 'medical_lab_quality']);
    expect(resolveMedicalLabTeamAccessScope(['medical_lab.manager'], 'branch-a'))
      .toEqual({ kind: 'branch', branchId: 'branch-a' });
  });
});

describe('medical laboratory membership fallback', () => {
  it('accepts exactly one legacy membership', () => {
    expect(selectUniqueMedicalLabMembershipId([{ labId: 'lab-a' }])).toBe('lab-a');
  });

  it('fails closed when there is no membership or more than one', () => {
    expect(selectUniqueMedicalLabMembershipId([])).toBeNull();
    expect(selectUniqueMedicalLabMembershipId([{ labId: 'lab-a' }, { labId: 'lab-b' }])).toBeNull();
  });

  it('rejects a blank membership identifier', () => {
    expect(selectUniqueMedicalLabMembershipId([{ labId: ' ' }])).toBeNull();
  });
});


describe('medical laboratory work-item scope enforcement', () => {
  it('requires an active branch for branch-scoped roles', () => {
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_manager'], null)).toEqual({ kind: 'denied' });
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_manager'], 'branch-1')).toEqual({ kind: 'branch', branchId: 'branch-1' });
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_technician'], 'branch-2')).toEqual({ kind: 'branch', branchId: 'branch-2' });
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_reception'], 'branch-3')).toEqual({ kind: 'branch', branchId: 'branch-3' });
  });

  it('keeps owner, admin and quality roles organization-scoped', () => {
    for (const role of ['medical_lab_owner', 'medical_lab_admin', 'medical_lab_quality']) {
      expect(resolveMedicalLabOrderAccessScope([role], null)).toEqual({ kind: 'organization' });
    }
  });

  it('requires explicit work-item assignments for validators and laboratory doctors', () => {
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_validator'], 'branch-1')).toEqual({
      kind: 'assigned',
      assignmentRoles: ['validator'],
    });
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_doctor'], null)).toEqual({
      kind: 'assigned',
      assignmentRoles: ['doctor'],
    });
  });

  it('honors the broadest scope only when an explicit broader role is also assigned', () => {
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_validator', 'medical_lab_manager'], 'branch-1'))
      .toEqual({ kind: 'branch', branchId: 'branch-1' });
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_validator', 'medical_lab_admin'], null))
      .toEqual({ kind: 'organization' });
  });

  it('does not let finance-only or generic roles read operational orders', () => {
    expect(resolveMedicalLabOrderAccessScope(['medical_lab_finance'], 'branch-1')).toEqual({ kind: 'denied' });
    expect(resolveMedicalLabOrderAccessScope(['OWNER', 'LAB', 'doctor'], null)).toEqual({ kind: 'denied' });
  });

  it('maps assignment role names to canonical IAM keys and rejects unknown assignment roles', () => {
    expect(medicalLabAssignmentRoleForWorkspaceRole('medical_lab_validator')).toBe('validator');
    expect(medicalLabAssignmentRoleForWorkspaceRole('medical_lab_doctor')).toBe('doctor');
    expect(medicalLabAssignmentRoleForWorkspaceRole('medical_lab_technician')).toBeNull();
    expect(isMedicalLabAssignmentRole('validator')).toBe(true);
    expect(isMedicalLabAssignmentRole('doctor')).toBe(true);
    expect(isMedicalLabAssignmentRole('owner')).toBe(false);
  });

  it('grants assignment administration only to owner, admin and manager', () => {
    for (const role of ['medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager']) {
      expect(medicalLabRoleAllows([role], 'order.assign')).toBe(true);
    }
    for (const role of ['medical_lab_reception', 'medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_quality', 'medical_lab_finance']) {
      expect(medicalLabRoleAllows([role], 'order.assign')).toBe(false);
    }
  });
});


describe('medical laboratory direct customer intake access', () => {
  it('grants read/manage to owners, admins, managers and reception only', () => {
    for (const role of ['medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager', 'medical_lab_reception']) {
      expect(medicalLabRoleAllows([role], 'intake.read')).toBe(true);
      expect(medicalLabRoleAllows([role], 'intake.manage')).toBe(true);
    }
    for (const role of ['medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_quality', 'medical_lab_finance']) {
      expect(medicalLabRoleAllows([role], 'intake.read')).toBe(false);
      expect(medicalLabRoleAllows([role], 'intake.manage')).toBe(false);
    }
  });

  it('keeps owners/admins organization-scoped and manager/reception branch-scoped', () => {
    expect(resolveMedicalLabDirectIntakeScope(['medical_lab_owner'], null)).toEqual({ kind: 'organization' });
    expect(resolveMedicalLabDirectIntakeScope(['medical_lab_admin'], 'branch-a')).toEqual({ kind: 'organization' });
    expect(resolveMedicalLabDirectIntakeScope(['medical_lab_manager'], 'branch-a')).toEqual({ kind: 'branch', branchId: 'branch-a' });
    expect(resolveMedicalLabDirectIntakeScope(['medical_lab_reception'], 'branch-b')).toEqual({ kind: 'branch', branchId: 'branch-b' });
    expect(resolveMedicalLabDirectIntakeScope(['medical_lab_reception'], null)).toEqual({ kind: 'denied' });
  });

  it('does not grant direct-intake access to finance, production or clinical roles', () => {
    for (const role of ['medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_quality', 'medical_lab_finance', 'OWNER', 'LAB']) {
      expect(resolveMedicalLabDirectIntakeScope([role], 'branch-a')).toEqual({ kind: 'denied' });
    }
  });

  it('honors explicit owner/admin scope when a user also has a branch role', () => {
    expect(resolveMedicalLabDirectIntakeScope(['medical_lab_reception', 'medical_lab_admin'], 'branch-a'))
      .toEqual({ kind: 'organization' });
  });
});


describe('medical laboratory direct-order governance', () => {
  it('allows only owner and admin to configure clinical direct-order eligibility', () => {
    expect(medicalLabRoleAllows(['medical_lab_owner'], 'intake.configure')).toBe(true);
    expect(medicalLabRoleAllows(['medical_lab_admin'], 'intake.configure')).toBe(true);
    for (const role of ['medical_lab_manager', 'medical_lab_reception', 'medical_lab_technician', 'medical_lab_validator', 'medical_lab_doctor', 'medical_lab_finance']) {
      expect(medicalLabRoleAllows([role], 'intake.configure')).toBe(false);
    }
  });
});

