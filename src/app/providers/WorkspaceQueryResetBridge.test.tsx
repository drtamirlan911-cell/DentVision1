import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceQueryResetBridge } from './WorkspaceQueryResetBridge'
import { useAuthStore } from '@/store/auth.store'

describe('WorkspaceQueryResetBridge', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('clears cached data from every workspace after an active context switch', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    })
    queryClient.setQueryData(['clinic', 'patients'], [{ id: 'patient-from-clinic-a' }])
    queryClient.setQueryData(['supplier', 'orders'], [{ id: 'order-from-supplier-a' }])

    render(
      <QueryClientProvider client={queryClient}>
        <WorkspaceQueryResetBridge />
      </QueryClientProvider>,
    )

    act(() => {
      window.dispatchEvent(new CustomEvent('dentvision:workspace-switched', {
        detail: { scopeType: 'SUPPLIER', scopeId: 'supplier-b' },
      }))
    })

    await waitFor(() => {
      expect(queryClient.getQueryData(['clinic', 'patients'])).toBeUndefined()
      expect(queryClient.getQueryData(['supplier', 'orders'])).toBeUndefined()
    })

    queryClient.clear()
  })

  it('clears cached results when the authenticated user changes', async () => {
    const originalUser = useAuthStore.getState().user
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    })
    useAuthStore.setState({ user: { id: 'cache-user-a' } as any })

    const view = render(
      <QueryClientProvider client={queryClient}>
        <WorkspaceQueryResetBridge />
      </QueryClientProvider>,
    )
    queryClient.setQueryData(['workspace-branches', 'org-a'], ['branch-from-user-a'])
    queryClient.setQueryData(['clinic', 'patients'], [{ id: 'patient-from-user-a' }])

    act(() => {
      useAuthStore.setState({ user: { id: 'cache-user-b' } as any })
    })

    await waitFor(() => {
      expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    })

    view.unmount()
    useAuthStore.setState({ user: originalUser })
    queryClient.clear()
  })
})
