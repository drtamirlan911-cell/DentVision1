import { useAuth, type WorkspaceContext } from '@/store/auth.store'

export interface DiagnosticsOrgScope {
  /** Clinic context used by staff who create outgoing referrals. */
  clinicId: string
  /** Receiving organization type, derived only from the active IAM workspace. */
  orgKind: 'CENTER' | 'LAB' | null
  orgId: string
}

export function resolveDiagnosticsOrgScope(activeWorkspace: Pick<WorkspaceContext, 'scopeType' | 'scopeId'> | null): DiagnosticsOrgScope {
  const scopeType = String(activeWorkspace?.scopeType || '').toUpperCase()
  const scopeId = String(activeWorkspace?.scopeId || '')

  if (scopeType === 'CLINIC') return { clinicId: scopeId, orgKind: null, orgId: '' }
  if (scopeType === 'DIAGNOSTIC_CENTER') return { clinicId: '', orgKind: 'CENTER', orgId: scopeId }
  if (['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'].includes(scopeType)) {
    return { clinicId: '', orgKind: 'LAB', orgId: scopeId }
  }

  return { clinicId: '', orgKind: null, orgId: '' }
}

/** Diagnostics data scope must follow the selected workspace, never stale profile claims. */
export function useDiagnosticsOrgScope(): DiagnosticsOrgScope {
  const { activeWorkspace } = useAuth()
  return resolveDiagnosticsOrgScope(activeWorkspace)
}
