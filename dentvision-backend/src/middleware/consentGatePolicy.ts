const CONSENT_GATE_BYPASS_PATHS = new Set([
  // These routes are required to discover and complete the consent workflow.
  '/api/compliance/consents',
  '/api/compliance/consents/required',
  '/api/compliance/consents/history',
  '/api/compliance/consents/history',
  // Session and identity recovery must remain available so users are not trapped.
  '/api/auth/me',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/switch-clinic',
  '/api/auth/switch-clinic',
  '/api/iam/me',
  '/api/iam/me/contexts',
  '/api/iam/permissions',
  '/api/iam/types',
  '/api/iam/join-by-invite',
  '/api/iam/invitations/lookup',
  '/api/iam/permissions',
  '/api/iam/types',
  '/api/iam/join-by-invite',
  '/api/iam/invitations/lookup',
  '/api/iam/switch-context',
  // Organisation creation is onboarding, not access to clinical or operational data.
  '/api/organizations/self-service',
  '/api/organizations/me',
  '/api/organizations/me/legal',
  '/api/organizations/me/verification',
  // Patient opt-in status and withdrawal must remain available even when a
  // separate general workspace agreement is pending.
  '/api/patient-portal/ai/status',
  '/api/patient-portal/ai/consent',
]);

export function isConsentGateBypassPath(pathname: string): boolean {
  const normalized = String(pathname || '').split('?')[0].replace(/\\/+$/, '') || '/';
  return CONSENT_GATE_BYPASS_PATHS.has(normalized);
}

/** Platform governance identities are not end-user accounts of the customer-facing platform. */
export function shouldEnforceConsentGate(role: string | null | undefined, pathname: string): boolean {
  const normalizedRole = String(role || '').trim().toUpperCase();
  if (normalizedRole === 'SUPERADMIN' || normalizedRole === 'PLATFORM_OWNER') return false;
  return !isConsentGateBypassPath(pathname);
}
