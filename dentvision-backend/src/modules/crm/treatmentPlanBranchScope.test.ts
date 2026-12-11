import { beforeEach, describe, expect, it, vi } from 'vitest';

const { resolveAccess } = vi.hoisted(() => ({ resolveAccess: vi.fn() }));
vi.mock('../../lib/clinicBranchAccess.js', () => ({ resolveClinicBranchAccess: resolveAccess }));

import {
  patientIsInTreatmentPlanBranchScope,
  resolveTreatmentPlanBranchScope,
  treatmentPlanPatientBranchWhere,
} from './treatmentPlanBranchScope.js';

beforeEach(() => vi.clearAllMocks());

describe('treatment plan branch scope', () => {
  it('keeps SUPERADMIN organization-wide', async () => {
    await expect(resolveTreatmentPlanBranchScope({
      userId: 'root', clinicId: 'clinic-a', role: 'SUPERADMIN', requestedBranchId: 'branch-a',
    })).resolves.toEqual({ organizationWide: true, branchIds: [] });
    expect(resolveAccess).not.toHaveBeenCalled();
  });

  it('allows a canonical organization owner to see all branches without a selected branch', async () => {
    resolveAccess.mockResolvedValue({
      roleScope: 'ORGANIZATION', branchId: null, allowedBranchIds: ['branch-a', 'branch-b'],
    });
    const scope = await resolveTreatmentPlanBranchScope({
      userId: 'owner-a', clinicId: 'clinic-a', organizationId: 'org-a', role: 'OWNER',
    });
    expect(scope).toEqual({ organizationWide: true, branchIds: ['branch-a', 'branch-b'] });
    expect(treatmentPlanPatientBranchWhere(scope!)).toEqual({});
    expect(patientIsInTreatmentPlanBranchScope(scope!, 'branch-b')).toBe(true);
  });

  it('restricts even an organization owner to the active branch when one is selected', async () => {
    resolveAccess.mockResolvedValue({
      roleScope: 'ORGANIZATION', branchId: 'branch-a', allowedBranchIds: ['branch-a', 'branch-b'],
    });
    const scope = await resolveTreatmentPlanBranchScope({
      userId: 'owner-a', clinicId: 'clinic-a', organizationId: 'org-a', role: 'OWNER', requestedBranchId: 'branch-a',
    });
    expect(scope).toEqual({ organizationWide: false, branchIds: ['branch-a'] });
    expect(treatmentPlanPatientBranchWhere(scope!)).toEqual({ branchId: { in: ['branch-a'] } });
    expect(patientIsInTreatmentPlanBranchScope(scope!, 'branch-a')).toBe(true);
    expect(patientIsInTreatmentPlanBranchScope(scope!, 'branch-b')).toBe(false);
  });

  it('uses the current database-verified assigned branch for a doctor', async () => {
    resolveAccess.mockResolvedValue({
      roleScope: 'ASSIGNED', branchId: 'branch-doctor', allowedBranchIds: ['branch-doctor'],
    });
    const scope = await resolveTreatmentPlanBranchScope({
      userId: 'doctor-a', clinicId: 'clinic-a', organizationId: 'org-a', role: 'DOCTOR', requestedBranchId: 'branch-doctor',
    });
    expect(scope).toEqual({ organizationWide: false, branchIds: ['branch-doctor'] });
    expect(patientIsInTreatmentPlanBranchScope(scope!, 'branch-other')).toBe(false);
  });

  it('fails closed when IAM cannot resolve the selected or assigned branch', async () => {
    resolveAccess.mockResolvedValue(null);
    await expect(resolveTreatmentPlanBranchScope({
      userId: 'doctor-a', clinicId: 'clinic-a', organizationId: 'org-a', role: 'DOCTOR', requestedBranchId: 'revoked-branch',
    })).resolves.toBeNull();
  });

  it('makes an empty branch allow-list match no patient', () => {
    const scope = { organizationWide: false, branchIds: [] };
    expect(treatmentPlanPatientBranchWhere(scope)).toEqual({ branchId: { in: ['__NO_BRANCH_ACCESS__'] } });
    expect(patientIsInTreatmentPlanBranchScope(scope, null)).toBe(false);
    expect(patientIsInTreatmentPlanBranchScope(scope, 'branch-a')).toBe(false);
  });
});
