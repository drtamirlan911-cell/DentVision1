import { afterEach, describe, expect, it, vi } from 'vitest'
import { listBranches } from './api'

describe('listBranches request lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('forwards TanStack Query cancellation to the underlying authenticated fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: [] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()

    await listBranches({ organizationId: 'org-1' }, controller.signal)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/api/branches?organizationId=org-1')
    expect(options.signal).toBe(controller.signal)
  })
})
