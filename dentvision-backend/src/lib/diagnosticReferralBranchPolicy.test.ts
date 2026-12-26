import { describe, expect, it } from 'vitest';
import { isActiveClinicContext, resolveReferralBranchId } from './diagnosticReferralBranchPolicy.js';

describe('canonical diagnostic referral branch policy', () => {
  it('resolves patient referrals only to the patient branch and rejects caller overrides', () => {
    expect(resolveReferralBranchId({ patientId: 'patient-1', patientBranchId: 'branch-1', requestedBranchId: 'branch-1' })).toBe('branch-1');
    expect(resolveReferralBranchId({ patientId: 'patient-1', patientBranchId: 'branch-1', requestedBranchId: 'branch-2' })).toBeNull();
    expect(resolveReferralBranchId({ patientId: 'patient-1', patientBranchId: null, requestedBranchId: 'branch-1' })).toBeNull();
  });

  it('requires an explicit branch for an unlinked referral', () => {
    expect(resolveReferralBranchId({ requestedBranchId: 'branch-1' })).toBe('branch-1');
    expect(resolveReferralBranchId({})).toBeNull();
  });

  it('keeps clinic branch access inside the exact active clinic context', () => {
    const clinicUser = { organizationId: 'org-clinic-1', organizationOriginalId: 'clinic-1', organizationType: 'CLINIC', clinicId: 'clinic-1' } as const;
    expect(isActiveClinicContext(clinicUser, 'clinic-1')).toBe(true);
    expect(isActiveClinicContext({ ...clinicUser, organizationType: 'DIAGNOSTIC_CENTER' }, 'clinic-1')).toBe(false);
    expect(isActiveClinicContext({ ...clinicUser, clinicId: 'clinic-2' }, 'clinic-1')).toBe(false);
    expect(isActiveClinicContext(null, 'clinic-1')).toBe(false);
  });
});
