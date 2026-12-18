export interface DiagnosticWorkspaceEntityIdentity {
  isOwnWorkspace: boolean;
  legacyScopeId?: string | null;
  requestedEntityId?: string | null;
}

/**
 * Operational diagnostics endpoints still address the legacy DiagnosticCenter
 * / Laboratory entity ID (activeWorkspace.scopeId). Ecosystem deep links carry
 * the canonical Organization ID. When the user is already inside that active
 * partner workspace, resolve back to its legacy entity ID before calling the
 * vertical API. For a platform operator selecting another entity, keep the
 * explicitly selected catalogue ID.
 */
export function resolveDiagnosticWorkspaceEntityId(identity: DiagnosticWorkspaceEntityIdentity): string {
  if (identity.isOwnWorkspace && identity.legacyScopeId) return identity.legacyScopeId;
  return String(identity.requestedEntityId || '');
}
