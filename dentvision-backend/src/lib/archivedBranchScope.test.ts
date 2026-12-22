import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryRaw, resolveClinicBranchAccess } = vi.hoisted(() => ({ queryRaw: vi.fn(), resolveClinicBranchAccess: vi.fn() }));

vi.mock('./prisma.js', () => ({
  default: { $queryRaw: queryRaw },
}));
vi.mock('./clinicBranchAccess.js', () => ({ resolveClinicBranchAccess }));

import { resolvePatientBranchContext } from './patientBranchScope.js';
import { resolveFinanceBranchContext } from './financeBranchScope.js';
import { canAccessReferralBranch } from './diagnosticReferralBranchPolicy.js';
import { resolveInventoryBranchContext } from './inventoryBranchScope.js';

const USER_ID = 'doctor-1';
const CLINIC_ID = 'clinic-1';
const ARCHIVED_BRANCH_ID = 'branch-archived';
const ACTIVE_BRANCH_ID = 'branch-active';

beforeEach(() => {
  queryRaw.mockReset().mockResolvedValue([]);
  resolveClinicBranchAccess.mockReset().mockResolvedValue(null);
});

describe('archived branch operational scope', () => {
  it('fails closed when authentication supplies no active patient branch assignment', async () => {
    const patient = await resolvePatientBranchContext(USER_ID, CLINIC_ID, 'DOCTOR', [], null);
    expect(patient.branchId).toBeNull();
    expect(patient.scope.branchIds).toEqual([]);
  });

  it('removes an archived legacy assignment from finance, diagnostic and inventory scope', async () => {
    queryRaw.mockResolvedValueOnce([{ branch_id: ARCHIVED_BRANCH_ID, branch_active: false, role: 'DOCTOR' }]);
    const finance = await resolveFinanceBranchContext(USER_ID, CLINIC_ID, 'DOCTOR');
    expect(finance.branchId).toBeNull();
    expect(finance.branchIds).toEqual([]);
    expect(finance.organizationWide).toBe(false);

    queryRaw.mockReset()
      .mockResolvedValueOnce([{ branch_id: ARCHIVED_BRANCH_ID, branch_active: false }])
      .mockResolvedValueOnce([]);
    const diagnosticsAllowed = await canAccessReferralBranch({
      id: USER_ID,
      role: 'DOCTOR',
      organizationId: CLINIC_ID,
      organizationOriginalId: CLINIC_ID,
      organizationType: 'CLINIC',
      clinicId: CLINIC_ID,
      assignedBranchId: ARCHIVED_BRANCH_ID,
      branchIds: [ARCHIVED_BRANCH_ID],
    }, { clinicId: CLINIC_ID, branchId: ARCHIVED_BRANCH_ID });
    expect(diagnosticsAllowed).toBe(false);

    resolveClinicBranchAccess.mockResolvedValueOnce(null);
    const inventory = await resolveInventoryBranchContext(USER_ID, CLINIC_ID, 'DOCTOR');
    expect(inventory).toBeNull();
  });

  it('limits organization-wide visibility to active branches only', async () => {
    queryRaw.mockResolvedValueOnce([{ branch_id: ARCHIVED_BRANCH_ID, branch_active: false }])
      .mockResolvedValueOnce([{ id: ACTIVE_BRANCH_ID }]);
    const patients = await resolvePatientBranchContext(
      USER_ID, CLINIC_ID, 'OWNER', [ACTIVE_BRANCH_ID], ARCHIVED_BRANCH_ID,
    );
    expect(patients.scope.branchIds).toEqual([ACTIVE_BRANCH_ID]);

    queryRaw.mockReset()
      .mockResolvedValueOnce([{ branch_id: ARCHIVED_BRANCH_ID, branch_active: false, role: 'OWNER' }])
      .mockResolvedValueOnce([{ id: ACTIVE_BRANCH_ID }]);
    const finance = await resolveFinanceBranchContext(USER_ID, CLINIC_ID, 'OWNER');
    expect(finance.branchIds).toEqual([ACTIVE_BRANCH_ID]);

    queryRaw.mockReset()
      .mockResolvedValueOnce([{ branch_id: ACTIVE_BRANCH_ID, branch_active: true }])
      .mockResolvedValueOnce([{ id: ACTIVE_BRANCH_ID }]);
    const diagnosticsAllowed = await canAccessReferralBranch({
      id: USER_ID,
      role: 'OWNER',
      organizationId: CLINIC_ID,
      organizationOriginalId: CLINIC_ID,
      organizationType: 'CLINIC',
      clinicId: CLINIC_ID,
      assignedBranchId: ACTIVE_BRANCH_ID,
      branchIds: [ACTIVE_BRANCH_ID],
    }, { clinicId: CLINIC_ID, branchId: ACTIVE_BRANCH_ID });
    expect(diagnosticsAllowed).toBe(true);

    resolveClinicBranchAccess.mockResolvedValueOnce({ roleScope: 'ORGANIZATION', branchId: null, allowedBranchIds: [ACTIVE_BRANCH_ID] });
    const inventory = await resolveInventoryBranchContext(USER_ID, CLINIC_ID, 'OWNER');
    expect(inventory).toMatchObject({ organizationWide: true, branchIds: [ACTIVE_BRANCH_ID] });
  });
});
