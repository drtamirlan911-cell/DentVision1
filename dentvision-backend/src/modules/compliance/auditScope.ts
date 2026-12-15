export type AuditScopeType = 'PLATFORM' | 'CLINIC' | 'ORGANIZATION' | 'UNSCOPED';

export interface AuditScopeInput {
  role?: string | null;
  clinicId?: string | null;
  organizationId?: string | null;
  action?: string | null;
}

/**
 * Persist the authenticated business context with each audit event. Do not
 * infer platform scope from clinicId IS NULL: independent partner workspaces
 * also have no clinicId.
 */
export function resolveAuditScope(input: AuditScopeInput): { scopeType: AuditScopeType; scopeId: string | null } {
  if (input.clinicId) return { scopeType: 'CLINIC', scopeId: input.clinicId };
  if (input.organizationId) return { scopeType: 'ORGANIZATION', scopeId: input.organizationId };

  const role = String(input.role || '').toUpperCase();
  const isPlatformOperator = role === 'PLATFORM_OWNER' || role === 'SUPERADMIN';
  const isPlatformAdminAction = String(input.action || '').startsWith('admin.');
  if (isPlatformOperator || isPlatformAdminAction) {
    return { scopeType: 'PLATFORM', scopeId: 'platform' };
  }

  return { scopeType: 'UNSCOPED', scopeId: null };
}
