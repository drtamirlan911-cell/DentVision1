import { describe, expect, it } from 'vitest';
import {
  centerBookingScopeWhere,
  chooseDefaultActiveCenterBranch,
  choosePublicCenterBranch,
  hasCenterBookingWriteAccess,
  hasCenterBookingClinicalReadAccess,
  hasCenterBookingStaffWriteAccess,
  hasCenterBookingFinanceReadAccess,
  hasCenterBookingFinanceManageAccess,
  resolveCenterBookingRoleScope,
  type CenterBookingAccess,
} from './diagnosticCenterBookingAccess.js';

describe('diagnostic center booking access scope', () => {
  it('keeps owners and admins at organization scope', () => {
    expect(resolveCenterBookingRoleScope(['DIAGNOSTIC_OWNER'])).toBe('organization');
    expect(resolveCenterBookingRoleScope(['DIAGNOSTIC_ADMIN'])).toBe('organization');
  });

  it('scopes managers, operators and reception to a branch', () => {
    for (const role of ['DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_OPERATOR', 'DIAGNOSTIC_RECEPTION']) {
      expect(resolveCenterBookingRoleScope([role])).toBe('branch');
    }
  });

  it('grants finance organization-level read access without granting booking administration', () => {
    expect(resolveCenterBookingRoleScope(['RADIOLOGIST'])).toBe('assigned');
    expect(resolveCenterBookingRoleScope(['DIAGNOSTIC_FINANCE'])).toBe('organization');
    expect(resolveCenterBookingRoleScope(['ORG_OWNER'])).toBeNull();
  });

  it('canonicalizes legacy diagnostic staff role aliases before applying scope rules', () => {
    expect(resolveCenterBookingRoleScope(['diagnostic_radiologist'])).toBe('assigned');
    expect(resolveCenterBookingRoleScope(['center_reception'])).toBe('branch');
    expect(resolveCenterBookingRoleScope(['receptionist'])).toBe('branch');
    expect(resolveCenterBookingRoleScope(['modality_technician'])).toBe('branch');
    expect(resolveCenterBookingRoleScope(['unknown_legacy_role'])).toBeNull();
  });

  it('limits the radiologist inbox to the radiologist\'s assigned encounters', () => {
    const assigned: CenterBookingAccess = {
      scope: 'assigned', organizationId: 'org-1', userId: 'radiologist-7',
      roleKeys: ['RADIOLOGIST'], permissions: ['diagnostics.read', 'diagnostics.write'],
    };
    expect(centerBookingScopeWhere('center-1', assigned)).toEqual({
      centerId: 'center-1',
      encounter: { is: { radiologistUserId: 'radiologist-7' } },
    });
    expect(hasCenterBookingWriteAccess(assigned)).toBe(true);
  });

  it('keeps diagnostic quality read-only at organization scope', () => {
    expect(resolveCenterBookingRoleScope(['DIAGNOSTIC_QUALITY'])).toBe('organization');
    expect(hasCenterBookingWriteAccess({
      scope: 'organization', organizationId: 'org-1', roleKeys: ['DIAGNOSTIC_QUALITY'],
      permissions: ['diagnostics.read', 'audit.read'],
    })).toBe(false);
  });

  it('filters branch operators to exactly their active branch while owners retain organization visibility', () => {
    const branchAccess: CenterBookingAccess = {
      scope: 'branch', organizationId: 'org-1', branchId: 'branch-2', roleKeys: ['DIAGNOSTIC_RECEPTION'], permissions: ['diagnostics.read', 'diagnostics.write'],
    };
    const ownerAccess: CenterBookingAccess = {
      scope: 'organization', organizationId: 'org-1', roleKeys: ['DIAGNOSTIC_OWNER'], permissions: ['diagnostics.read', 'diagnostics.write'],
    };
    expect(centerBookingScopeWhere('center-1', branchAccess)).toEqual({ centerId: 'center-1', branchId: 'branch-2' });
    expect(centerBookingScopeWhere('center-1', ownerAccess)).toEqual({ centerId: 'center-1' });
  });

  it('allows an external customer to choose an active center branch explicitly', () => {
    const branches = [
      { id: 'north', isDefault: false },
      { id: 'south', isDefault: false },
    ];
    expect(choosePublicCenterBranch(branches, 'south')).toEqual({ ok: true, branchId: 'south' });
    expect(choosePublicCenterBranch(branches, 'missing')).toEqual({ ok: false, reason: 'BRANCH_INVALID' });
    expect(choosePublicCenterBranch(branches)).toEqual({ ok: false, reason: 'BRANCH_REQUIRED' });
    expect(choosePublicCenterBranch([{ id: 'main', isDefault: true }], 'main')).toEqual({ ok: true, branchId: 'main' });
  });

  it('uses the default/sole branch and refuses ambiguous multi-branch intake', () => {
    expect(chooseDefaultActiveCenterBranch([])).toEqual({ ok: true, branchId: null });
    expect(chooseDefaultActiveCenterBranch([{ id: 'main', isDefault: true }, { id: 'north', isDefault: false }]))
      .toEqual({ ok: true, branchId: 'main' });
    expect(chooseDefaultActiveCenterBranch([{ id: 'only', isDefault: false }]))
      .toEqual({ ok: true, branchId: 'only' });
    expect(chooseDefaultActiveCenterBranch([{ id: 'one', isDefault: false }, { id: 'two', isDefault: false }]))
      .toEqual({ ok: false, reason: 'BRANCH_REQUIRED' });
    expect(chooseDefaultActiveCenterBranch([{ id: 'one', isDefault: true }, { id: 'two', isDefault: true }]))
      .toEqual({ ok: false, reason: 'BRANCH_REQUIRED' });
  });
});


describe('diagnostic center finance capability', () => {
  it('requires effective staff.write or staff.manage in addition to diagnostics.write for assignments', () => {
    expect(hasCenterBookingStaffWriteAccess({ permissions: ['staff.write'] })).toBe(true);
    expect(hasCenterBookingStaffWriteAccess({ permissions: ['staff.manage'] })).toBe(true);
    expect(hasCenterBookingStaffWriteAccess({ permissions: ['staff.read'] })).toBe(false);
    expect(hasCenterBookingStaffWriteAccess({ permissions: ['diagnostics.write'] })).toBe(false);
    expect(hasCenterBookingStaffWriteAccess({ permissions: [] })).toBe(false);
    expect(hasCenterBookingStaffWriteAccess({ permissions: ['*'] })).toBe(true);
  });

  it('exposes payment details only with effective billing.read', () => {
    expect(hasCenterBookingFinanceReadAccess({
      permissions: ['billing.read'],
    })).toBe(true);
    expect(hasCenterBookingFinanceReadAccess({
      permissions: ['billing.manage'],
    })).toBe(true);
    expect(hasCenterBookingFinanceReadAccess({
      permissions: ['diagnostics.read'],
    })).toBe(false);
    expect(hasCenterBookingFinanceReadAccess({
      permissions: [],
    })).toBe(false);
    expect(hasCenterBookingFinanceReadAccess({
      permissions: ['*'],
    })).toBe(true);
  });

  it('requires effective billing.manage for refund balances and financial actions', () => {
    expect(hasCenterBookingFinanceManageAccess({
      permissions: ['billing.manage'],
    })).toBe(true);
    expect(hasCenterBookingFinanceManageAccess({
      permissions: ['billing.read'],
    })).toBe(false);
    expect(hasCenterBookingFinanceManageAccess({
      permissions: ['billing.read'],
      superAdmin: false,
    })).toBe(false);
    expect(hasCenterBookingFinanceManageAccess({
      permissions: ['*'],
    })).toBe(true);
  });

  it('keeps finance permissions independent from booking write authority', () => {
    expect(hasCenterBookingFinanceReadAccess({
      permissions: ['billing.read', 'billing.manage'],
    })).toBe(true);
    expect(hasCenterBookingWriteAccess({
      permissions: ['billing.read', 'billing.manage'],
    })).toBe(false);
  });
});

describe('diagnostic center clinical read capability', () => {
  it('honors diagnostics.manage hierarchy while preserving explicit DENY through resolved permissions', () => {
    expect(hasCenterBookingClinicalReadAccess({ permissions: ['diagnostics.read'] })).toBe(true);
    expect(hasCenterBookingClinicalReadAccess({ permissions: ['diagnostics.manage'] })).toBe(true);
    expect(hasCenterBookingClinicalReadAccess({ permissions: ['billing.manage'] })).toBe(false);
    expect(hasCenterBookingClinicalReadAccess({ permissions: [] })).toBe(false);
  });
});

describe('diagnostic center booking write capability', () => {
  it('keeps finance read-only unless an effective diagnostics.write permission is explicitly granted', () => {
    expect(hasCenterBookingWriteAccess({
      scope: 'organization',
      organizationId: 'org-1',
      roleKeys: ['DIAGNOSTIC_FINANCE'],
      permissions: ['billing.read', 'billing.manage', 'analytics.read'],
    })).toBe(false);

    expect(hasCenterBookingWriteAccess({
      scope: 'organization',
      organizationId: 'org-1',
      roleKeys: ['DIAGNOSTIC_FINANCE'],
      permissions: ['billing.read', 'billing.manage', 'diagnostics.write'],
    })).toBe(true);
  });

  it('honors effective DENY by checking the resolved permission set, not the inherited role key', () => {
    expect(hasCenterBookingWriteAccess({
      scope: 'organization',
      organizationId: 'org-1',
      roleKeys: ['DIAGNOSTIC_OWNER'],
      permissions: ['diagnostics.read'],
    })).toBe(false);
  });

  it('allows branch operators only when their effective organization permission grants writes', () => {
    expect(hasCenterBookingWriteAccess({
      scope: 'branch',
      organizationId: 'org-1',
      branchId: 'branch-2',
      roleKeys: ['DIAGNOSTIC_RECEPTION'],
      permissions: ['diagnostics.read', 'diagnostics.write'],
    })).toBe(true);
  });

  it('keeps the platform super-admin capability explicit', () => {
    expect(hasCenterBookingWriteAccess({
      scope: 'organization',
      organizationId: 'org-1',
      roleKeys: ['SUPERADMIN'],
      permissions: ['*'],
      superAdmin: true,
    })).toBe(true);
  });
});
