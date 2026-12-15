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

/**
 * Aggregate-only AI counters may be read by a verified clinic user, the
 * platform owner, or Super Admin. Unscoped ordinary accounts must not infer
 * platform-wide adoption from this endpoint.
 */
export function canReadAiActionAggregate(
  role: string | null | undefined,
  clinicId: string | null | undefined,
): boolean {
  const normalized = String(role || '').toUpperCase();
  return normalized === 'SUPERADMIN'
    || (normalized === 'PLATFORM_OWNER' && !clinicId)
    || Boolean(clinicId);
}
