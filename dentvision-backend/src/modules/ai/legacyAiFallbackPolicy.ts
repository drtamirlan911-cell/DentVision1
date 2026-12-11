/**
 * The deterministic DoctorAgent predates branch-aware clinic tool scopes.
 * It is safe only for guests (no clinic data) or for a DB-verified,
 * organization-wide clinic administrator with no active branch selection.
 */
export function canUseLegacyAiFallback(input: {
  isGuest: boolean;
  verifiedClinicWideAccess: boolean;
}): boolean {
  return input.isGuest || input.verifiedClinicWideAccess;
}
