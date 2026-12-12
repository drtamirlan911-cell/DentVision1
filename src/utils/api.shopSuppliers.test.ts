import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, getShopSuppliers, setTokens } from './api'

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response
}

describe('Marketplace supplier directory API mapping', () => {
  afterEach(() => {
    clearTokens()
    vi.unstubAllGlobals()
  })

  it('maps persisted active delivery zones without inventing tariff or ETA facts', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      data: [
        {
          id: 'supplier-1',
          name: 'Dental Supply',
          rating: null,
          review_count: 0,
          delivery_zones: [
            {
              name: 'Алматы',
              cities: ['Алматы', 'Конаев'],
              cost: 2500,
              free_from: 50000,
              estimated_days: 2,
            },
            {
              name: 'Самовывоз',
              cities: ['Алматы'],
              cost: 0,
              free_from: null,
              estimated_days: null,
            },
          ],
        },
        {
          id: 'supplier-2',
          name: 'Supplier without delivery settings',
          rating: null,
          review_count: 0,
          delivery_zones: [],
        },
      ],
    }))
    vi.stubGlobal('fetch', fetchMock)
    setTokens(null, null)

    const suppliers = await getShopSuppliers({ city: 'Алматы' })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/api/shop/suppliers?city=%D0%90%D0%BB%D0%BC%D0%B0%D1%82%D1%8B')

    expect(suppliers[0]).toMatchObject({
      rating: null,
      reviewCount: 0,
      deliveryZones: [
        {
          name: 'Алматы',
          cities: ['Алматы', 'Конаев'],
          cost: 2500,
          freeFrom: 50000,
          estimatedDays: 2,
        },
        {
          name: 'Самовывоз',
          cities: ['Алматы'],
          cost: 0,
          freeFrom: null,
          estimatedDays: null,
        },
      ],
    })
    expect(suppliers[1].deliveryZones).toEqual([])
  })

  it('does not synthesize delivery zones when the API omits them', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      data: [{ id: 'supplier-1', name: 'Supplier' }],
    })))
    setTokens(null, null)

    const [supplier] = await getShopSuppliers()
    expect(supplier.deliveryZones).toEqual([])
    expect(supplier.rating).toBeNull()
  })
})
