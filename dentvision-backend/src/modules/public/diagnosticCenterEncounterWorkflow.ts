export type DiagnosticCenterEncounterStatus =
  | 'ACCEPTED'
  | 'SCHEDULED'
  | 'PATIENT_ARRIVED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'DELIVERED'
  | 'CANCELLED';

export type DiagnosticBookingStatus =
  | 'pending'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'declined';

const ASSIGNMENT_MANAGER_ROLES = new Set([
  'DIAGNOSTIC_OWNER',
  'DIAGNOSTIC_ADMIN',
  'DIAGNOSTIC_MANAGER',
]);

/** Only center leadership may change staff/device assignments. */
export function canManageDiagnosticEncounterAssignments(roleKeys: readonly string[]): boolean {
  return roleKeys.some((key) => ASSIGNMENT_MANAGER_ROLES.has(String(key || '').trim().toUpperCase()));
}

/** Translate the center-owned RIS state into the legacy appointment queue state. */
export function diagnosticEncounterBookingStatus(status: DiagnosticCenterEncounterStatus): DiagnosticBookingStatus {
  switch (status) {
    case 'ACCEPTED':
    case 'SCHEDULED':
    case 'PATIENT_ARRIVED':
      return 'confirmed';
    case 'IN_PROGRESS':
      return 'in_progress';
    case 'COMPLETED':
    case 'DELIVERED':
      return 'completed';
    case 'CANCELLED':
      return 'cancelled';
  }
}

export function normalizeEncounterAssignmentId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 128 ? normalized : undefined;
}

export function validateDiagnosticCenterReport(reportText: unknown, conclusion: unknown):
  | { ok: true; reportText: string; conclusion: string }
  | { ok: false; code: 'REPORT_REQUIRED' | 'CONCLUSION_REQUIRED' | 'REPORT_TOO_LONG' | 'CONCLUSION_TOO_LONG' } {
  if (typeof reportText !== 'string' || reportText.trim().length < 30) {
    return { ok: false, code: 'REPORT_REQUIRED' };
  }
  if (reportText.trim().length > 20_000) return { ok: false, code: 'REPORT_TOO_LONG' };
  if (typeof conclusion !== 'string' || conclusion.trim().length < 5) {
    return { ok: false, code: 'CONCLUSION_REQUIRED' };
  }
  if (conclusion.trim().length > 5_000) return { ok: false, code: 'CONCLUSION_TOO_LONG' };
  return { ok: true, reportText: reportText.trim(), conclusion: conclusion.trim() };
}

export type DiagnosticResultDeliveryMethod = 'IN_PERSON' | 'PRINTED';

export function validateDiagnosticResultDelivery(
  method: unknown,
  recipient: unknown,
  confirmed: unknown,
):
  | { ok: true; method: DiagnosticResultDeliveryMethod; recipient: string }
  | { ok: false; code: 'DELIVERY_METHOD_INVALID' | 'DELIVERY_RECIPIENT_REQUIRED' | 'DELIVERY_CONFIRMATION_REQUIRED' } {
  if (method !== 'IN_PERSON' && method !== 'PRINTED') {
    return { ok: false, code: 'DELIVERY_METHOD_INVALID' };
  }
  if (typeof recipient !== 'string' || recipient.trim().length < 2 || recipient.trim().length > 180) {
    return { ok: false, code: 'DELIVERY_RECIPIENT_REQUIRED' };
  }
  if (confirmed !== true) return { ok: false, code: 'DELIVERY_CONFIRMATION_REQUIRED' };
  return { ok: true, method, recipient: recipient.trim() };
}
export function validateDiagnosticResultAmendmentReason(value: unknown):
  | { ok: true; reason: string }
  | { ok: false; code: 'AMENDMENT_REASON_REQUIRED' | 'AMENDMENT_REASON_TOO_LONG' } {
  if (typeof value !== 'string' || value.trim().length < 10) {
    return { ok: false, code: 'AMENDMENT_REASON_REQUIRED' };
  }
  if (value.trim().length > 1000) {
    return { ok: false, code: 'AMENDMENT_REASON_TOO_LONG' };
  }
  return { ok: true, reason: value.trim() };
}

export function canAmendDiagnosticCenterResult(input: {
  status: DiagnosticCenterEncounterStatus;
  hasSignedResult: boolean;
  isAssignedRadiologist: boolean;
}): boolean {
  return input.hasSignedResult
    && input.isAssignedRadiologist
    && (input.status === 'COMPLETED' || input.status === 'DELIVERED');
}

/** A signed or completed RIS case is immutable to cancellation; finance/refund is a separate decision. */
export function canCancelDiagnosticCenterEncounter(input: {
  status: DiagnosticCenterEncounterStatus;
  hasSignedResult: boolean;
}): boolean {
  return !input.hasSignedResult
    && ['ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED', 'IN_PROGRESS'].includes(input.status);
}
