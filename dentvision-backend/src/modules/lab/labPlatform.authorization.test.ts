import { describe, expect, it } from 'vitest';
import { hasLabEffectivePermission, canLabManageFinance, canLabManageShipment, canLabMemberChangeStatus, canLabMemberReadOrders, canLabReadFinance, isDentalLabWorkspaceOrganizationSettings, isLabManagerRole, isLabOrganizationWideRole, isLabQualityRole, isLabTechnicianRole, labMemberOrderReadScope, resolveLabActiveBranchIds, validateLabQualityControl, validateLabRemakeRequestReason, validateLabRemakeDecision } from './labPlatform.authorization.js';

describe('Dental Lab vertical boundary', () => {
  it('allows an explicitly typed dental laboratory before public verification completes', () => {
    expect(isDentalLabWorkspaceOrganizationSettings({
      laboratoryType: 'DENTAL_LAB', selfServiceType: 'dental_lab',
      lifecycle: 'PENDING_VERIFICATION', verification: 'PENDING', ecosystemVisible: false,
    })).toBe(true);
  });
  it('rejects medical labs even when their shared membership row has dental-manager or technician role names', () => {
    for (const role of ['admin', 'manager', 'technician']) {
      expect(isLabManagerRole(role) || isLabTechnicianRole(role)).toBe(true);
      expect(isDentalLabWorkspaceOrganizationSettings({
        laboratoryType: 'MEDICAL_LAB', selfServiceType: 'medical_lab', legacyMembershipRole: role,
      })).toBe(false);
    }
  });
  it('fails closed when an organization has no explicit dental-laboratory subtype', () => {
    expect(isDentalLabWorkspaceOrganizationSettings(null)).toBe(false);
    expect(isDentalLabWorkspaceOrganizationSettings({})).toBe(false);
    expect(isDentalLabWorkspaceOrganizationSettings({ selfServiceType: 'dental_lab' })).toBe(false);
    expect(isDentalLabWorkspaceOrganizationSettings({ laboratoryType: 'DENTAL_LAB' })).toBe(false);
  });
});

describe('Dental Lab role boundaries', () => {
  it('allows logistics to read only through the dedicated delivery queue, not the production-assignment scope', () => {
    for (const role of ['courier', 'logistics', 'delivery_operator', 'dispatcher']) {
      expect(canLabMemberReadOrders(role), role).toBe(true);
      expect(labMemberOrderReadScope({ role, userId: 'delivery-1', labId: 'lab-1' }), role).toBeNull();
    }
    expect(canLabMemberReadOrders('lab_finance')).toBe(false);
  });

  it('recognizes only owner-level lab roles as managers', () => {
    expect(isLabManagerRole('owner')).toBe(true);
    expect(isLabManagerRole('admin')).toBe(true);
    expect(isLabManagerRole('manager')).toBe(true);
    expect(isLabManagerRole('technician')).toBe(false);
  });

  it('grants shipment permissions to managers and logistics, not to production or finance roles', () => {
    for (const role of ['owner', 'admin', 'manager', 'director', 'lab_manager', 'courier', 'logistics', 'delivery_operator', 'dispatcher']) {
      expect(canLabManageShipment(role), role).toBe(true);
    }
    for (const role of ['technician', 'dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician', 'qc_specialist', 'lab_finance', 'viewer', 'clinic_owner']) {
      expect(canLabManageShipment(role), role).toBe(false);
    }
    expect(canLabManageShipment(' LOGISTICS ')).toBe(true);
    expect(canLabManageShipment(null)).toBe(false);
  });

  it('keeps shipment permissions separate from QC and price-management authority', () => {
    expect(canLabManageShipment('courier')).toBe(true);
    expect(isLabManagerRole('courier')).toBe(false);
    expect(canLabMemberChangeStatus({ role: 'courier', userId: 'courier-1', nextStatus: 'ready' })).toBe(false);
    expect(canLabManageShipment('lab_finance')).toBe(false);
    expect(isLabManagerRole('lab_finance')).toBe(false);
  });

  it('allows an assigned technician to progress production but not sign off or deliver', () => {
    const base = { role: 'technician', userId: 'tech-1', assignedTechnicianId: 'tech-1' };
    expect(canLabMemberChangeStatus({ ...base, nextStatus: 'in_progress' })).toBe(true);
    expect(canLabMemberChangeStatus({ ...base, nextStatus: 'try_in' })).toBe(true);
    expect(canLabMemberChangeStatus({ ...base, nextStatus: 'qc' })).toBe(true);
    expect(canLabMemberChangeStatus({ ...base, nextStatus: 'ready' })).toBe(false);
    expect(canLabMemberChangeStatus({ ...base, nextStatus: 'delivered' })).toBe(false);
    expect(canLabMemberChangeStatus({ ...base, nextStatus: 'remake' })).toBe(false);
  });

  it('denies unassigned technicians and unrelated lab roles', () => {
    expect(canLabMemberChangeStatus({ role: 'technician', userId: 'tech-2', assignedTechnicianId: 'tech-1', nextStatus: 'in_progress' })).toBe(false);
    expect(canLabMemberChangeStatus({ role: 'viewer', userId: 'viewer-1', assignedTechnicianId: 'tech-1', nextStatus: 'in_progress' })).toBe(false);
  });

  it('limits the shared service and pricing catalogue to organization-wide roles', () => {
    for (const role of ['owner', 'admin', 'director', 'lab_manager']) {
      expect(isLabOrganizationWideRole(role), role).toBe(true);
    }
    for (const role of [
      'manager',
      'dental_lab_manager',
      'lab_coordinator',
      'technician',
      'dental_technician',
      'cad_designer',
      'ceramist',
      'qc_specialist',
      'lab_finance',
      'courier',
    ]) {
      expect(isLabOrganizationWideRole(role), role).toBe(false);
    }
  });

  it('keeps organization managers on the lab-wide queue and branch managers inside assigned branches', () => {
    expect(canLabMemberReadOrders('owner')).toBe(true);
    expect(canLabMemberReadOrders('manager')).toBe(true);
    expect(canLabMemberReadOrders('technician')).toBe(true);
    expect(canLabMemberReadOrders('lab_finance')).toBe(false);
    expect(isLabOrganizationWideRole('owner')).toBe(true);
    expect(isLabOrganizationWideRole('admin')).toBe(true);
    expect(isLabOrganizationWideRole('manager')).toBe(false);
    expect(labMemberOrderReadScope({ role: 'owner', userId: 'owner-1', labId: 'lab-1' })).toEqual({
      files: { path: ['meta', 'laboratoryId'], equals: 'lab-1' },
    });
    expect(labMemberOrderReadScope({ role: 'admin', userId: 'admin-1', labId: 'lab-1' })).toEqual({
      files: { path: ['meta', 'laboratoryId'], equals: 'lab-1' },
    });
    expect(labMemberOrderReadScope({ role: 'manager', userId: 'manager-1', labId: 'lab-1' })).toBeNull();
    expect(labMemberOrderReadScope({ role: 'manager', userId: 'manager-1', labId: 'lab-1', branchIds: ['branch-1', 'branch-2'] })).toEqual({
      AND: [
        { files: { path: ['meta', 'laboratoryId'], equals: 'lab-1' } },
        { OR: [
          { branchId: { in: ['branch-1', 'branch-2'] } },
          {
            AND: [
              { branchId: null },
              { patient: { branchId: { in: ['branch-1', 'branch-2'] } } },
            ],
          },
        ] },
      ],
    });
    expect(labMemberOrderReadScope({ role: 'technician', userId: 'tech-1', labId: 'lab-1' })).toEqual({
      AND: [
        { files: { path: ['meta', 'laboratoryId'], equals: 'lab-1' } },
        { files: { path: ['meta', 'technicianId'], equals: 'tech-1' } },
      ],
    });
    expect(labMemberOrderReadScope({ role: 'viewer', userId: 'viewer-1', labId: 'lab-1' })).toBeNull();
  });

  it('uses only the selected active branch, not every branch in the JWT membership list', () => {
    expect(resolveLabActiveBranchIds('branch-2', ['branch-1', 'branch-2'])).toEqual(['branch-2']);
    expect(resolveLabActiveBranchIds(null, ['branch-1', 'branch-2'])).toEqual([]);
    expect(resolveLabActiveBranchIds(undefined, ['branch-1'])).toEqual(['branch-1']);
    expect(resolveLabActiveBranchIds('branch-3', ['branch-1', 'branch-2'])).toEqual([]);
    expect(resolveLabActiveBranchIds(' branch-1 ', ['branch-1', 'branch-1'])).toEqual(['branch-1']);
  });

  it('limits coordinators to assigned branches and allows operational coordination only', () => {
    expect(canLabMemberReadOrders('lab_coordinator')).toBe(true);
    expect(labMemberOrderReadScope({ role: 'lab_coordinator', userId: 'coord-1', labId: 'lab-1' })).toBeNull();
    expect(labMemberOrderReadScope({ role: 'lab_coordinator', userId: 'coord-1', labId: 'lab-1', branchIds: ['branch-1', 'branch-2'] })).toEqual({
      AND: [
        { files: { path: ['meta', 'laboratoryId'], equals: 'lab-1' } },
        { OR: [
          { branchId: { in: ['branch-1', 'branch-2'] } },
          {
            AND: [
              { branchId: null },
              { patient: { branchId: { in: ['branch-1', 'branch-2'] } } },
            ],
          },
        ] },
      ],
    });
    expect(canLabMemberChangeStatus({ role: 'lab_coordinator', userId: 'coord-1', nextStatus: 'in_progress' })).toBe(true);
    expect(canLabMemberChangeStatus({ role: 'lab_coordinator', userId: 'coord-1', nextStatus: 'delayed' })).toBe(true);
    expect(canLabMemberChangeStatus({ role: 'lab_coordinator', userId: 'coord-1', nextStatus: 'ready' })).toBe(false);
    expect(canLabManageShipment('lab_coordinator')).toBe(false);
    expect(canLabManageFinance('lab_coordinator')).toBe(false);
  });

  it('grants QC specialists full order visibility and the QC capability without manager, shipment or finance powers', () => {
    expect(isLabQualityRole('qc_specialist')).toBe(true);
    expect(canLabMemberReadOrders('qc_specialist')).toBe(true);
    expect(labMemberOrderReadScope({ role: 'qc_specialist', userId: 'qc-1', labId: 'lab-1' })).toEqual({
      files: { path: ['meta', 'laboratoryId'], equals: 'lab-1' },
    });
    expect(isLabManagerRole('qc_specialist')).toBe(false);
    expect(canLabMemberChangeStatus({ role: 'qc_specialist', userId: 'qc-1', nextStatus: 'ready' })).toBe(false);
    expect(canLabManageShipment('qc_specialist')).toBe(false);
    expect(canLabManageFinance('qc_specialist')).toBe(false);
  });

  it('recognizes production-specialist role keys as assigned-work roles', () => {
    for (const role of ['dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician']) {
      expect(isLabTechnicianRole(role)).toBe(true);
    }
    expect(isLabTechnicianRole('qc_specialist')).toBe(false);
  });
});

describe('Dental Lab QC validation', () => {
  const passed = { fit: true, margins: true, shade: true, occlusion: true, surface: true, documentation: true };
  it('requires all six boolean checks and rejects unknown fields', () => {
    expect(validateLabQualityControl({ ...passed, margins: undefined }, 'note')).toBeNull();
    expect(validateLabQualityControl({ ...passed, extra: true }, 'note')).toBeNull();
  });
  it('accepts a complete passing checklist', () => {
    expect(validateLabQualityControl(passed, '')).toMatchObject({ passed: true, note: null });
  });
  it('requires a remark when any check fails', () => {
    expect(validateLabQualityControl({ ...passed, shade: false }, '')).toBeNull();
    expect(validateLabQualityControl({ ...passed, shade: false }, 'Цвет не соответствует')).toMatchObject({ passed: false, note: 'Цвет не соответствует' });
  });
});


describe('Dental Lab effective IAM permission overrides', () => {
  it('honors exact organization grants and permission hierarchy', () => {
    expect(hasLabEffectivePermission({ permissions: ['lab.manage'], denied: [] }, 'lab.read')).toBe(true);
    expect(hasLabEffectivePermission({ permissions: ['billing.manage'], denied: [] }, 'billing.read')).toBe(true);
    expect(hasLabEffectivePermission({ permissions: ['staff.read'], denied: [] }, 'staff.write')).toBe(false);
  });

  it('applies personal DENY after role grants and ALLOW, including expanded higher actions', () => {
    expect(hasLabEffectivePermission({
      permissions: ['billing.read', 'billing.manage'],
      denied: ['billing.read', 'billing.manage'],
    }, 'billing.manage')).toBe(false);
    expect(hasLabEffectivePermission({
      permissions: ['lab.read', 'lab.write'],
      denied: ['lab.write'],
    }, 'lab.write')).toBe(false);
    expect(hasLabEffectivePermission({
      permissions: ['lab.write'],
      denied: [],
    }, 'lab.write')).toBe(true);
  });

  it('fails closed for a missing organization permission policy', () => {
    expect(hasLabEffectivePermission(null, 'lab.read')).toBe(false);
    expect(hasLabEffectivePermission(undefined, 'billing.read')).toBe(false);
  });
});

describe('Dental Lab finance permissions', () => {
  it('allows organization-wide roles and assigned finance staff to read the company finance dashboard', () => {
    for (const role of ['owner', 'admin', 'director', 'lab_manager', 'lab_finance', 'finance', 'accountant']) {
      expect(canLabReadFinance(role), role).toBe(true);
    }
    expect(canLabReadFinance('manager')).toBe(false);
  });

  it('allows only billing managers and assigned finance staff to issue invoices and request payouts', () => {
    for (const role of ['owner', 'director', 'lab_manager', 'lab_finance', 'finance', 'accountant']) {
      expect(canLabManageFinance(role), role).toBe(true);
    }
    for (const role of ['admin', 'manager', 'technician', 'dental_technician', 'cad_designer', 'courier', 'logistics', 'viewer', 'clinic_owner', null]) {
      expect(canLabManageFinance(role), String(role)).toBe(false);
    }
  });
});

describe('Dental Lab clinic remake feedback validation', () => {
  it('requires a meaningful bounded clinic reason', () => {
    expect(validateLabRemakeRequestReason('  ')).toBeNull();
    expect(validateLabRemakeRequestReason('late')).toBeNull();
    expect(validateLabRemakeRequestReason('Край не прилегает')).toBe('Край не прилегает');
    expect(validateLabRemakeRequestReason('x'.repeat(2001))).toBeNull();
  });

  it('accepts a manager decision and requires a reason for rejection', () => {
    expect(validateLabRemakeDecision('accept', '')).toEqual({ decision: 'accept', note: null });
    expect(validateLabRemakeDecision('reject', 'Не соответствует согласованному оттенку')).toEqual({
      decision: 'reject',
      note: 'Не соответствует согласованному оттенку',
    });
    expect(validateLabRemakeDecision('reject', '')).toBeNull();
    expect(validateLabRemakeDecision('other', 'note')).toBeNull();
  });
});