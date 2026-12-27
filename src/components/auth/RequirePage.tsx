import React from 'react'
import { Skeleton } from '@/components/ui/ds';
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/store/auth.store'
import { useIam } from '@/iam'
import { firstAllowedCrmPath, pageIdFromPath } from '@/lib/roleAccess'
import { getWorkspaceHomeTarget, getWorkspaceNavigationGroups, isClinicAccountantOnlyRole, isClinicCashierOnlyRole, isWorkspaceNavigationActive } from '@/lib/workspaceNavigation'
import Welcome from '@/pages/Welcome'
import { RequiredLegalConsentsGate } from './RequiredLegalConsentsGate'

/**
 * Application-entry and authorization gate.
 * Authentication is deliberately separate from the public application entry.
 */
/**
 * Partner cabinet routes are authorized from the active organization scope.
 * Diagnostic subroutes are additionally matched against the active role's
 * own sidebar destinations. Server APIs remain the final data authorization.
 */
export function isScopedWorkspaceRouteAllowed(
  pageId: string | null | undefined,
  scopeType?: string | null,
  roleKey?: string | null,
  pathname?: string,
  search?: string,
): boolean {
  const scope = String(scopeType || '').trim().toUpperCase()
  if (pageId === 'supplier') return scope === 'SUPPLIER' || scope === 'SUPPLIER_COMPANY'
  if (pageId === 'employer') return scope === 'EMPLOYER' || scope === 'CLINIC'
  if (pageId === 'school') return scope === 'LECTURER'
  if (
    scope === 'DIAGNOSTIC_CENTER' || scope === 'LABORATORY'
    || scope === 'MEDICAL_LAB' || scope === 'MEDICAL_LABORATORY'
    || scope === 'DENTAL_LAB' || scope === 'DENTAL_LABORATORY'
  ) {
    if (!String(pageId || '').startsWith('diagnostics')) return false
    // Organization profile is a governance view. The scoped owner and
    // organization admin may inspect it even when the operational sidebar
    // omits a settings item; only the owner receives write controls.
    if (pageId === 'diagnostics-settings') {
      const scopedRole = String(roleKey || '').trim().toLowerCase()
      const canReadDiagnosticSettings = scope === 'DIAGNOSTIC_CENTER'
        && ['diagnostic_owner', 'diagnostic_admin'].includes(scopedRole)
      const canReadMedicalLabSettings = [
        'LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY',
      ].includes(scope)
        && ['medical_lab_owner', 'medical_lab_admin'].includes(scopedRole)
      const canReadDentalLabSettings = [
        'LABORATORY', 'DENTAL_LAB', 'DENTAL_LABORATORY',
      ].includes(scope)
        && ['dental_lab_owner', 'dental_lab_admin'].includes(scopedRole)
      if (canReadDiagnosticSettings || canReadMedicalLabSettings || canReadDentalLabSettings) return true
    }
    // Receiving partner workspaces may process existing referrals, but referral creation is a clinic-side action.
    if (pageId === 'diagnostics-referral-create') return false
    const home = getWorkspaceHomeTarget({ scopeType: scope, roleKey })
    if (home && isWorkspaceNavigationActive(pathname || '', search || '', home.path)) return true

    const groups = getWorkspaceNavigationGroups(scope, roleKey)
    return groups.some((group) => group.items.some((item) =>
      isWorkspaceNavigationActive(pathname || '', search || '', item.path),
    ))
  }
  return false
}

const PARTNER_CONTEXT_SCOPES = new Set([
  'SUPPLIER', 'SUPPLIER_COMPANY', 'EMPLOYER', 'LECTURER', 'ACADEMY',
  'DIAGNOSTIC_CENTER', 'LABORATORY', 'MEDICAL_LAB', 'MEDICAL_LABORATORY',
  'DENTAL_LAB', 'DENTAL_LABORATORY',
])

/**
 * Permissions from the user's global identity must not leak into a selected
 * partner organization. Partner-specific work is authorized by its own route
 * menu; shared ecosystem destinations require an explicit permission in the
 * active workspace context.
 */
export function isPartnerSharedPageAllowed(
  pageId: string | null | undefined,
  scopeType?: string | null,
  permissions: string[] = [],
): boolean {
  const scope = String(scopeType || '').trim().toUpperCase()
  if (!PARTNER_CONTEXT_SCOPES.has(scope)) return true
  if (!pageId) return false
  if (['profile', 'settings', 'help', 'notifications'].includes(pageId)) return true

  const grants = new Set(permissions.map((permission) => String(permission).trim().toLowerCase()))
  const hasAny = (...keys: string[]) => keys.some((key) => grants.has(key))
  if (pageId === 'shop') return hasAny('shop.read', 'shop.manage')
  if (pageId === 'school') return hasAny('academy.read', 'academy.manage')
  if (pageId === 'jobs') return hasAny('jobs.read', 'jobs.write', 'jobs.manage')
  if (pageId === 'community') return hasAny('community.read', 'community.write')
  return false
}

export function getClinicFinanceRoleRedirect(
  pageId: string | null | undefined,
  scopeType?: string | null,
  roleKey?: string | null,
): string | null {
  if (String(scopeType || '').toUpperCase() !== 'CLINIC') return null
  if (pageId === 'cashier' && isClinicAccountantOnlyRole(roleKey)) return '/crm/finance'
  if (pageId === 'finance' && isClinicCashierOnlyRole(roleKey)) return '/crm/cashier'
  return null
}

export function isPublicGuestCatalogueRoute(pageId: string | null | undefined, pathname: string): boolean {
  const normalizedPath = pathname === '/school/' ? '/school' : pathname
  if (pageId !== 'school') return false
  // The published course detail route is a public catalogue preview. The API
  // uses optional auth and withholds paid lesson content until an entitlement
  // is verified; learner history and workspace routes remain private.
  return normalizedPath === '/school'
    || /^\/school\/course\/[^/]+\/?$/.test(normalizedPath)
}

export function RequirePage({
  page,
  children,
}: {
  /** Explicit page id; if omitted, derived from current path. */
  page?: string
  children: React.ReactNode
}) {
  const location = useLocation()
  const { isAuthenticated, loading, activeWorkspace, user } = useAuth()
  const iam = useIam()
  const pageId = page || pageIdFromPath(location.pathname)

  // `/` is public application entry. Authenticated users go directly to AI Workspace.
  if (page === 'dashboard' && !loading) {
    if (isAuthenticated) return <Navigate to="/ai" replace />
    return <Welcome />
  }

  // Wait for auth hydration before evaluating authentication or page permissions.
  // A full document navigation starts with an empty auth store; redirecting before
  // restoreSession() completes would incorrectly send authenticated users to /login.
  if (loading) {
    return (
      <div className="dv-page py-6 space-y-4">
        <Skeleton className="h-32" />
        <Skeleton variant="text" lines={4} />
      </div>
    )
  }

  // Academy's exact catalogue root is public for guest discovery. Nested
  // personal learning history and lecturer workspaces remain protected.
  if (!isAuthenticated && isPublicGuestCatalogueRoute(pageId, location.pathname)) {
    return <>{children}</>
  }

  // Never bypass authorization merely because a guest session exists: a guest
  // token grants anonymous capabilities, not access to CRM/platform data.
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  const financeRoleRedirect = getClinicFinanceRoleRedirect(
    pageId,
    activeWorkspace?.scopeType,
    activeWorkspace?.roleKey || activeWorkspace?.role,
  )
  if (financeRoleRedirect) return <Navigate to={financeRoleRedirect} replace />
  const allowed = iam.pages

  // Supplier is a workspace, not a clinic/platform role. It must be reachable only
  // while the authenticated session is actually scoped to a supplier workspace;
  // otherwise /supplier becomes a cross-context data boundary bypass.
  const scopedPartnerRoute = isScopedWorkspaceRouteAllowed(
    pageId,
    activeWorkspace?.scopeType,
    activeWorkspace?.roleKey || activeWorkspace?.role,
    location.pathname,
    location.search,
  )
  const supplierWorkspace = pageId === 'supplier' && scopedPartnerRoute
  const employerWorkspace = pageId === 'employer' && scopedPartnerRoute

  // Supplier is a separate organization workspace. Never let a clinic,
  // platform, or generic role's page permissions accidentally expose it.
  if (pageId === 'employer' && !employerWorkspace) {
    return <Navigate to="/ai" replace />
  }

  if (pageId === 'supplier' && !supplierWorkspace) {
    // Do not fall back to a clinic route: platform-wide permissions do not create
    // a clinic or supplier workspace.
    return <Navigate to="/ai" replace />
  }

  // Once a partner organization is active, its role grants are authoritative.
  // Do not fall through to the platform identity's pages (for example STUDENT or
  // SUPPORT) or to a generic clinic page just because the global token can open it.
  const activeScope = String(activeWorkspace?.scopeType || '').trim().toUpperCase()
  if (
    PARTNER_CONTEXT_SCOPES.has(activeScope)
    && !scopedPartnerRoute
    && !isPartnerSharedPageAllowed(pageId, activeScope, activeWorkspace?.permissions || [])
  ) {
    const home = getWorkspaceHomeTarget({
      scopeType: activeWorkspace?.scopeType,
      roleKey: activeWorkspace?.roleKey || activeWorkspace?.role,
    })
    return <Navigate to={home?.path || '/ai'} replace />
  }

  const effectiveWorkspaceRole = String(activeWorkspace?.roleKey || activeWorkspace?.role || '').trim().toUpperCase()
  const globalRole = String(user?.role || '').trim().toUpperCase()
  const isPlatformGovernance = ['SUPERADMIN', 'PLATFORM_OWNER'].includes(globalRole)
    || ['SUPERADMIN', 'PLATFORM_OWNER'].includes(effectiveWorkspaceRole)
  const gatedChildren = isPlatformGovernance
    ? <>{children}</>
    : <RequiredLegalConsentsGate>{children}</RequiredLegalConsentsGate>

  if (scopedPartnerRoute) {
    return gatedChildren
  }

  if (iam.canAccessPage(pageId)) {
    return gatedChildren
  }

  return <Navigate to={firstAllowedCrmPath(allowed)} replace />
}

export default RequirePage
