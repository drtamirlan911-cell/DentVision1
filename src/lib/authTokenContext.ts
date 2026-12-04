/** Decode only the JWT payload claims needed to reconcile the active IAM context. */
export function getTokenContext(token: string | null | undefined): Record<string, any> {
  try {
    const payload = token?.split('.')[1]
    if (!payload) return {}
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '='))) || {}
  } catch {
    return {}
  }
}

export function getTokenClinicId(token: string | null | undefined): string | null {
  return getTokenContext(token).clinicId || null
}

export function normalizeWorkspaceScopeType(value: unknown): string {
  const scope = String(value || '').trim().toUpperCase()
  if (scope === 'SUPPLIER_COMPANY') return 'SUPPLIER'
  if (scope === 'DENTAL_LAB' || scope === 'DENTAL_LABORATORY' || scope === 'MEDICAL_LAB' || scope === 'MEDICAL_LABORATORY') return 'LABORATORY'
  return scope
}

export function isExplicitGlobalWorkspaceToken(token: string | null | undefined): boolean {
  return getTokenContext(token).globalContext === true
}

export function hasWorkspaceIdentityClaims(token: string | null | undefined): boolean {
  const claims = getTokenContext(token)
  return Boolean(
    claims.clinicId
    || claims.organizationId
    || claims.organizationOriginalId
    || claims.supplierId
    || claims.lecturerId
    || claims.organizationType,
  )
}
