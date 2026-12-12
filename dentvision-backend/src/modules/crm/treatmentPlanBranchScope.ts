import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';

export interface TreatmentPlanBranchScope {
  organizationWide: boolean;
  branchIds: string[];
}

/**
 * Resolve treatment-plan visibility from current clinic IAM membership.
 * A JWT clinicId or stale branch hint is never sufficient on its own.
 */
export async function resolveTreatmentPlanBranchScope(input: {
  userId: string;
  clinicId: string;
  organizationId?: string | null;
  role: string;
  requestedBranchId?: string | null;
}): Promise<TreatmentPlanBranchScope | null> {
  if (String(input.role || '').toUpperCase() === 'SUPERADMIN') {
    return { organizationWide: true, branchIds: [] };
  }

  const access = await resolveClinicBranchAccess(input);
  if (!access) return null;

  const organizationWide = access.roleScope === 'ORGANIZATION' && access.branchId === null;
  const branchIds = access.branchId ? [access.branchId] : [...access.allowedBranchIds];
  return { organizationWide, branchIds };
}

/** An empty allow-list deliberately matches no patient. */
export function treatmentPlanPatientBranchWhere(
  scope: TreatmentPlanBranchScope,
): { branchId?: { in: string[] } } {
  if (scope.organizationWide) return {};
  return { branchId: { in: scope.branchIds.length ? scope.branchIds : ['__NO_BRANCH_ACCESS__'] } };
}

export function patientIsInTreatmentPlanBranchScope(
  scope: TreatmentPlanBranchScope,
  branchId: string | null | undefined,
): boolean {
  return scope.organizationWide || Boolean(branchId && scope.branchIds.includes(branchId));
}
