import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth.store'

/**
 * Workspace-scoped API responses must never survive a tenant/branch switch.
 * Query keys across legacy modules are not all organization-scoped, so reset
 * the entire cache centrally whenever the authenticated context changes.
 */
export function WorkspaceQueryResetBridge() {
  const queryClient = useQueryClient()
  const authenticatedUserId = useAuthStore((state) => state.user?.id ?? null)
  const previousUserId = useRef(authenticatedUserId)

  // The QueryClient outlives auth sessions. Clear every account-scoped result
  // when identity changes so legacy keys cannot expose a previous user's data.
  useEffect(() => {
    if (previousUserId.current === authenticatedUserId) return
    previousUserId.current = authenticatedUserId
    void queryClient.cancelQueries()
      .catch(() => undefined)
      .then(() => queryClient.clear())
  }, [authenticatedUserId, queryClient])

  useEffect(() => {
    const resetWorkspaceQueries = () => {
      void queryClient.cancelQueries().then(() => queryClient.resetQueries())
    }

    window.addEventListener('dentvision:workspace-switched', resetWorkspaceQueries)
    return () => window.removeEventListener('dentvision:workspace-switched', resetWorkspaceQueries)
  }, [queryClient])

  return null
}
