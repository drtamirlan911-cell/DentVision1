import { permissionsSatisfy } from '../../lib/permissions.js';

const LAB_MANAGER_ROLES = new Set(['owner', 'admin', 'manager', 'director', 'lab_manager']);
const LAB_TECHNICIAN_ROLES = new Set(['technician', 'dental_technician', 'lab_technician', 'cad_designer', 'ceramist', 'orthodontic_technician']);
const LAB_LOGISTICS_ROLES = new Set(['courier', 'logistics', 'delivery_operator', 'dispatcher']);
const LAB_FINANCE_ROLES = new Set(['lab_finance', 'finance', 'accountant']);
const LAB_COORDINATOR_ROLES = new Set(['lab_coordinator']);
const LAB_QUALITY_ROLES = new Set(['qc_specialist']);
const LAB_ORGANIZATION_WIDE_ROLES = new Set(['owner', 'admin', 'director', 'lab_manager']);
const COORDINATOR_STATUS_SET = new Set(['in_progress', 'delayed']);
const TECHNICIAN_PROGRESS_STATUSES = new Set(['in_progress', 'try_in', 'adjustment', 'qc', 'delayed']);
export const LAB_QC_CHECK_KEYS = ['fit', 'margins', 'shade', 'occlusion', 'surface', 'documentation'] as const;

/** Current organization-scoped IAM policy. Expanded DENY keys always win over grants. */
export function hasLabEffectivePermission(
  policy: { permissions: readonly string[]; denied: readonly string[] } | null | undefined,
  requiredPermission: string,
): boolean {
  if (!policy) return false;
  const permissions = new Set(policy.permissions.map((key) => String(key || '').trim()));
  const denied = new Set(policy.denied.map((key) => String(key || '').trim()));
  return !denied.has(requiredPermission) && permissionsSatisfy(permissions, requiredPermission);
}

/** LaboratoryMember is shared by medical and dental labs; require explicit dental subtype before treating legacy roles as dental-production access. */
export function isDentalLabWorkspaceOrganizationSettings(value: unknown): boolean {
  const settings = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  return settings.laboratoryType === 'DENTAL_LAB' && settings.selfServiceType === 'dental_lab';
}

export function isLabManagerRole(role: unknown): boolean {
  return LAB_MANAGER_ROLES.has(String(role || '').trim().toLowerCase());
}

/** Roles with organization-wide authority in the canonical partner registry. */
export function isLabOrganizationWideRole(role: unknown): boolean {
  return LAB_ORGANIZATION_WIDE_ROLES.has(String(role || '').trim().toLowerCase());
}

/**
 * Resolve the active branch for one request. Authentication validates branchId
 * against current BranchMember assignments; never widen a selected branch back
 * to every branch in the user's JWT membership list.
 */
export function resolveLabActiveBranchIds(
  selectedBranchId: unknown,
  branchIds: readonly string[] = [],
): string[] {
  const allowed = [...new Set(branchIds.map((id) => String(id || '').trim()).filter(Boolean))];
  const selected = String(selectedBranchId || '').trim();
  if (selected) return allowed.includes(selected) ? [selected] : [];
  return allowed.length === 1 ? allowed : [];
}

export function isLabTechnicianRole(role: unknown): boolean {
  return LAB_TECHNICIAN_ROLES.has(String(role || '').trim().toLowerCase());
}

export function isLabLogisticsRole(role: unknown): boolean {
  return LAB_LOGISTICS_ROLES.has(String(role || '').trim().toLowerCase());
}

export function isLabCoordinatorRole(role: unknown): boolean {
  return LAB_COORDINATOR_ROLES.has(String(role || '').trim().toLowerCase());
}

export function isLabQualityRole(role: unknown): boolean {
  return LAB_QUALITY_ROLES.has(String(role || '').trim().toLowerCase());
}

/** Delivery staff may record dispatch and proof-of-delivery, but cannot manage QC or pricing. */
export function canLabManageShipment(role: unknown): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return LAB_MANAGER_ROLES.has(normalized) || LAB_LOGISTICS_ROLES.has(normalized);
}

/** Billing readers may inspect organization-level finance, but only billing managers may issue invoices or request payouts. */
export function canLabReadFinance(role: unknown): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return LAB_ORGANIZATION_WIDE_ROLES.has(normalized) || LAB_FINANCE_ROLES.has(normalized);
}

export function canLabManageFinance(role: unknown): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return ['owner', 'director', 'lab_manager'].includes(normalized) || LAB_FINANCE_ROLES.has(normalized);
}

/** Managers read the organization queue; production roles read assigned work only. */
export function dentalLabInquiryBranchScope(input: { role: unknown; branchIds?: readonly string[] }): { branchId?: { in: string[] } } | null {
  const role = String(input.role || '').trim().toLowerCase();
  if (!LAB_MANAGER_ROLES.has(role)) return null;
  if (LAB_ORGANIZATION_WIDE_ROLES.has(role)) return {};
  const branchIds = (input.branchIds || []).filter(Boolean);
  return branchIds.length > 0 ? { branchId: { in: [...branchIds] } } : null;
}

/** Managers read commercial enquiries; production, QC, logistics and finance roles do not. */
export function canLabMemberReadOrders(role: unknown): boolean {
  return isLabManagerRole(role)
    || isLabCoordinatorRole(role)
    || isLabQualityRole(role)
    || isLabTechnicianRole(role)
    || isLabLogisticsRole(role);
}

/** A technician's order queries include both the lab and assigned-user scope. */
export function labMemberOrderReadScope(input: { role: unknown; userId: string; labId: string; branchIds?: readonly string[] }): Record<string, unknown> | null {
  const labOrder = { path: ['meta', 'laboratoryId'], equals: input.labId };
  const role = String(input.role || '').trim().toLowerCase();
  if (LAB_ORGANIZATION_WIDE_ROLES.has(role) || isLabQualityRole(role)) return { files: labOrder };
  if (isLabManagerRole(role) || isLabCoordinatorRole(role)) {
    const branchIds = (input.branchIds || []).filter(Boolean);
    if (branchIds.length === 0) return null;
    return {
      AND: [
        { files: labOrder },
        { OR: [
          { branchId: { in: [...branchIds] } },
          {
            AND: [
              { branchId: null },
              { patient: { branchId: { in: [...branchIds] } } },
            ],
          },
        ] },
      ],
    };
  }
  if (isLabTechnicianRole(input.role) && input.userId) {
    return {
      AND: [
        { files: labOrder },
        { files: { path: ['meta', 'technicianId'], equals: input.userId } },
      ],
    };
  }
  return null;
}

export function canLabMemberChangeStatus(input: { role: unknown; userId: string; assignedTechnicianId?: string | null; nextStatus: string }): boolean {
  if (isLabManagerRole(input.role)) return true;
  const role = String(input.role || '').trim().toLowerCase();
  if (LAB_COORDINATOR_ROLES.has(role)) return COORDINATOR_STATUS_SET.has(input.nextStatus);
  return LAB_TECHNICIAN_ROLES.has(role) && Boolean(input.userId) && input.assignedTechnicianId === input.userId && TECHNICIAN_PROGRESS_STATUSES.has(input.nextStatus);
}

export function validateLabQualityControl(checksValue: unknown, noteValue: unknown): { checks: Record<string, boolean>; passed: boolean; note: string | null } | null {
  if (!checksValue || typeof checksValue !== 'object' || Array.isArray(checksValue)) return null;
  const raw = checksValue as Record<string, unknown>;
  if (Object.keys(raw).length !== LAB_QC_CHECK_KEYS.length) return null;
  if (!LAB_QC_CHECK_KEYS.every((key) => typeof raw[key] === 'boolean')) return null;
  const checks = Object.fromEntries(LAB_QC_CHECK_KEYS.map((key) => [key, raw[key] as boolean]));
  const passed = LAB_QC_CHECK_KEYS.every((key) => checks[key]);
  const note = typeof noteValue === 'string' ? noteValue.trim().slice(0, 2000) : '';
  if (!passed && !note) return null;
  return { checks, passed, note: note || null };
}


export function validateLabRemakeRequestReason(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const reason = value.trim();
  return reason.length >= 5 && reason.length <= 2000 ? reason : null;
}

export function validateLabRemakeDecision(
  decisionValue: unknown,
  noteValue: unknown,
): { decision: 'accept' | 'reject'; note: string | null } | null {
  const decision = String(decisionValue || '').trim().toLowerCase();
  if (decision !== 'accept' && decision !== 'reject') return null;
  const note = typeof noteValue === 'string' ? noteValue.trim() : '';
  if (note.length > 2000 || (decision === 'reject' && note.length < 5)) return null;
  return { decision, note: note || null };
}