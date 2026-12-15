/**
 * The legacy AIActionLog table has no organization/branch scope column and its
 * request/response JSON may contain PHI. It is safe to expose only when the
 * caller has a verified clinic context, or is the explicit platform
 * Super Admin. Platform Owner global observability is served by AgentActivity,
 * which redacts PHI before returning data.
 */
export function canReadLegacyAiActionDetails(
  role: string | null | undefined,
  clinicId: string | null | undefined,
): boolean {
  return String(role || '').toUpperCase() === 'SUPERADMIN' || Boolean(clinicId);
}
