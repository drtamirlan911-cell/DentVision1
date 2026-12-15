export interface PublicMedicalLabTestPolicy {
  active: boolean;
  directOrderingEnabled: boolean;
  prescriptionRequired: boolean;
}

export interface PublicMedicalLabBranchOption {
  id: string;
  isDefault?: boolean;
  active?: boolean;
}

export function isPublicMedicalLabOrderableTest(test: PublicMedicalLabTestPolicy): boolean {
  return test.active === true && test.directOrderingEnabled === true && test.prescriptionRequired === false;
}

export function normalizeMedicalLabPublicCustomerName(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 160);
}

export function normalizeMedicalLabPublicPhone(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  return /^\d{10,15}$/.test(digits) ? digits : null;
}

export function resolvePublicMedicalLabBranch(
  branches: PublicMedicalLabBranchOption[],
  requestedBranchId?: string | null,
): { ok: true; branchId: string } | { ok: false; reason: 'branch_required' | 'branch_unavailable' } {
  const active = branches.filter((branch) => branch.active !== false);
  if (requestedBranchId) {
    return active.some((branch) => branch.id === requestedBranchId)
      ? { ok: true, branchId: requestedBranchId }
      : { ok: false, reason: 'branch_unavailable' };
  }
  const defaults = active.filter((branch) => branch.isDefault === true);
  if (defaults.length === 1) return { ok: true, branchId: defaults[0].id };
  if (defaults.length > 1 || active.length > 1) return { ok: false, reason: 'branch_required' };
  if (active.length === 1) return { ok: true, branchId: active[0].id };
  return { ok: false, reason: 'branch_unavailable' };
}
