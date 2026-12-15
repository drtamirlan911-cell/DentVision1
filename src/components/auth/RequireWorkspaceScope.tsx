import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/store/auth.store'
import { getWorkspaceHomeTarget } from '@/lib/workspaceNavigation'

export type PartnerWorkspaceScope = 'DIAGNOSTIC_CENTER' | 'LABORATORY' | 'ACADEMY'

type AuthLike = ReturnType<typeof useAuth>

export function workspaceScopeAllowed(
  user: AuthLike['user'] | null | undefined,
  effectiveRole: AuthLike['effectiveRole'],
  scopeType: PartnerWorkspaceScope,
  activeWorkspaceScopeType?: string | null,
): boolean {
  const typedUser = user as { platformRole?: string; role?: string } | null | undefined
  const role = String(typedUser?.platformRole || effectiveRole || typedUser?.role || '').toUpperCase()
  if (role === 'SUPERADMIN') return true
  // A membership or profile-level organization type is not an active context.
  // Only the explicit IAM workspace selected in the global switcher grants entry.
  // The shared LABORATORY route serves both dedicated lab verticals. Keep this
  // alias handling here so those active contexts are not rejected by the outer
  // guard after the navigation and page-level authorization have allowed them.
  const activeScope = String(activeWorkspaceScopeType || '').trim().toUpperCase()
  if (scopeType === 'LABORATORY') {
    return ['LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY'].includes(activeScope)
  }
  return activeScope === scopeType
}

export function RequireWorkspaceScope({
  scopeType,
  children,
}: {
  scopeType: PartnerWorkspaceScope
  children: React.ReactNode
}) {
  const location = useLocation()
  const { user, loading, effectiveRole, activeWorkspace } = useAuth()

  if (loading) return null
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />
  // Every non-superadmin must explicitly choose a workspace before any
  // organization-scoped route can render, even if they have only one membership.
  if (!activeWorkspace && String((user as any)?.platformRole || effectiveRole || user.role || '').toUpperCase() !== 'SUPERADMIN') {
    return <Navigate to="/workspaces" state={{ from: location }} replace />
  }
  if (workspaceScopeAllowed(user, effectiveRole, scopeType, activeWorkspace?.scopeType)) return <>{children}</>
  const activeHome = activeWorkspace ? getWorkspaceHomeTarget({
    scopeType: activeWorkspace.scopeType,
    roleKey: activeWorkspace.roleKey || activeWorkspace.role,
    hasClinic: activeWorkspace.scopeType === 'CLINIC',
  }) : null
  return <Navigate to={activeHome?.path || (scopeType === 'ACADEMY' ? '/school' : '/diagnostics')} replace />
}

export default RequireWorkspaceScope
