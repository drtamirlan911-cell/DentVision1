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

export function isConsentGateBypassPath(pathname: string, method = 'GET'): boolean {
  const normalized = String(pathname || '').split('?')[0].replace(/\\/+$/, '') || '/';
  if (CONSENT_GATE_BYPASS_PATHS.has(normalized)) return true;

  // Users must be able to contact privacy/support and continue their own
  // legal request even while protected workspaces remain gated. Never bypass
  // staff queues, assignment, priority, or ticket administration.
  const verb = String(method || 'GET').toUpperCase();
  if (normalized === '/api/support/mine' && verb === 'GET') return true;
  if (normalized === '/api/support/tickets' && verb === 'POST') return true;
  if (/^\\/api\\/support\\/tickets\\/[^/]+$/.test(normalized) && verb === 'GET') return true;
  if (/^\\/api\\/support\\/tickets\\/[^/]+\\/messages$/.test(normalized) && verb === 'POST') return true;
  return false;
}

/** Platform governance identities are not end-user accounts of the customer-facing platform. */
export function shouldEnforceConsentGate(role: string | null | undefined, pathname: string, method = 'GET'): boolean {
  const normalizedRole = String(role || '').trim().toUpperCase();
  if (normalizedRole === 'SUPERADMIN' || normalizedRole === 'PLATFORM_OWNER') return false;
  return !isConsentGateBypassPath(pathname, method);
}
