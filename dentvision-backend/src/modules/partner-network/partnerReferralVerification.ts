/**
 * Prevents patient/clinical referrals from crossing an explicitly managed
 * organization-verification boundary before legal approval is complete.
 *
 * Legacy organizations that predate the lifecycle workflow have no lifecycle
 * markers and remain compatible. Once any lifecycle marker exists, the
 * organization must be fully approved and explicitly enabled for ecosystem
 * exchange. Draft profiles, connections, locations and commercial agreements
 * can still be prepared before this point.
 */
export function hasOrganizationVerificationLifecycle(settings: unknown): boolean {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return false;
  const value = settings as Record<string, unknown>;
  return ['lifecycle', 'verification', 'ecosystemVisible']
    .some((key) => Object.prototype.hasOwnProperty.call(value, key));
}

export function canExchangeClinicalReferralData(settings: unknown): boolean {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return true;
  const value = settings as Record<string, unknown>;
  if (!hasOrganizationVerificationLifecycle(value)) return true;

  return value.lifecycle === 'ACTIVE_VERIFIED'
    && value.verification === 'APPROVED'
    && value.ecosystemVisible === true;
}
