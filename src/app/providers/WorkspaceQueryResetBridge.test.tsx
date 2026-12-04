import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceQueryResetBridge } from './WorkspaceQueryResetBridge'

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
})
