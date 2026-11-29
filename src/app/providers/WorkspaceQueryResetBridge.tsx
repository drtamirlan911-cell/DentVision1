import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'

/**
 * Workspace-scoped API responses must never survive a tenant/branch switch.
 * Query keys across legacy modules are not all organization-scoped, so reset
 * the entire cache centrally whenever the authenticated context changes.
 */
export function WorkspaceQueryResetBridge() {
  const queryClient = useQueryClient()

  useEffect(() => {
    const resetWorkspaceQueries = () => {
      void queryClient.cancelQueries().then(() => queryClient.resetQueries())
    }

    window.addEventListener('dentvision:workspace-switched', resetWorkspaceQueries)
    return () => window.removeEventListener('dentvision:workspace-switched', resetWorkspaceQueries)
  }, [queryClient])

  return null
}
