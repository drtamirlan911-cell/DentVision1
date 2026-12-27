const CONSENT_GATE_EXACT_METHODS: Record<string, readonly string[]> = {
  '/api/compliance/consents': ['GET', 'POST'],
  '/api/compliance/consents/required': ['GET'],
  '/api/compliance/consents/history': ['GET'],
  '/api/auth/me': ['GET'],
  '/api/auth/refresh': ['POST'],
  '/api/auth/logout': ['POST'],
  '/api/auth/switch-clinic': ['POST'],
  '/api/iam/me': ['GET'],
  '/api/iam/me/contexts': ['GET'],
  '/api/iam/permissions': ['GET'],
  '/api/iam/types': ['GET'],
  '/api/iam/join-by-invite': ['POST'],
  '/api/iam/invitations/lookup': ['GET'],
  '/api/iam/switch-context': ['POST'],
  '/api/organizations/self-service': ['POST'],
  '/api/organizations/me': ['GET', 'PATCH'],
  '/api/organizations/me/legal': ['POST'],
  '/api/organizations/me/verification': ['POST'],
  '/api/patient-portal/claim': ['POST'],
  '/api/patient-portal/consents/required': ['GET'],
  '/api/patient-portal/me': ['GET'],
  '/api/patient-portal/link': ['POST'],
  '/api/patient-portal/clinics': ['GET'],
  '/api/patient-portal/ai/status': ['GET'],
  '/api/patient-portal/ai/consent': ['POST'],
  // These routes are owner-scoped in legal.partner.routes.ts. They allow the
  // organisation's authorised signatory to inspect its own legal package before
  // executing it; they do not bypass the route-level organisation owner check.
  '/api/partner/legal/onboard': ['POST'],
  '/api/partner/legal/documents': ['GET'],
  '/api/partner/legal/documents/regenerate': ['POST'],
  '/api/partner/legal/partner': ['GET', 'PUT'],
  '/api/partner/legal/invoices': ['GET'],
  '/api/partner/legal/history': ['GET'],
  '/api/support/mine': ['GET'],
  '/api/support/tickets': ['POST'],
};

function normalizePath(pathname: string): string {
  let path = String(pathname || '').split('?')[0];
  while (path.endsWith('/')) path = path.slice(0, -1);
  return path || '/';
}

function isOwnerScopedPartnerLegalPath(pathname: string, method: string): boolean {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'partner' || parts[2] !== 'legal') return false;

  if (parts.length === 5 && parts[3] === 'documents' && method === 'GET') return true;
  if (parts.length === 6 && parts[3] === 'documents' && method === 'GET' && parts[5] === 'export') return true;
  if (parts.length === 6 && parts[3] === 'documents' && method === 'POST' && parts[5] === 'sign') return true;
  return false;
}

function isRequesterSupportPath(pathname: string, method: string): boolean {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'support') return false;
  if (parts.length === 3 && parts[2] === 'mine' && method === 'GET') return true;
  if (parts.length === 3 && parts[2] === 'tickets' && method === 'POST') return true;
  if (parts.length === 4 && parts[2] === 'tickets' && method === 'GET') return true;
  if (parts.length === 5 && parts[2] === 'tickets' && parts[4] === 'messages' && method === 'POST') return true;
  return false;
}

export function isConsentGateBypassPath(pathname: string, method = 'GET'): boolean {
  const normalized = normalizePath(pathname);
  const verb = String(method || 'GET').toUpperCase();
  if (CONSENT_GATE_EXACT_METHODS[normalized]?.includes(verb)) return true;

  // Patient identity-linking endpoints return no medical record and are needed
  // before a new patient can reach the consent screen.
  // Legal document endpoints above remain subject to requireLegalOwner().
  return isOwnerScopedPartnerLegalPath(normalized, verb)
    || isRequesterSupportPath(normalized, verb);
}

/** Platform governance identities are not end-user accounts of the customer-facing platform. */
export function shouldEnforceConsentGate(
  role: string | null | undefined,
  pathname: string,
  method = 'GET',
): boolean {
  const normalizedRole = String(role || '').trim().toUpperCase();
  if (normalizedRole === 'SUPERADMIN' || normalizedRole === 'PLATFORM_OWNER') return false;
  return !isConsentGateBypassPath(pathname, method);
}
