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
          phone: '+7 700 000 00 00',
          email: 'sales@example.kz',
          logo: 'https://cdn.example.kz/logo.png',
          description: 'Поставка стоматологических материалов',
          return_policy: 'Возврат по согласованию',
          min_order_price: 15000,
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
      phone: '+7 700 000 00 00',
      email: 'sales@example.kz',
      logo: 'https://cdn.example.kz/logo.png',
      description: 'Поставка стоматологических материалов',
      returnPolicy: 'Возврат по согласованию',
      minOrderPrice: 15000,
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

  it('passes a directory search query without exposing legal or banking fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      data: [{ id: 'supplier-1', name: 'Dental Supply', phone: '+7 700 000 00 00' }],
    }))
    vi.stubGlobal('fetch', fetchMock)
    setTokens(null, null)

    const [supplier] = await getShopSuppliers({ search: 'Dental Supply' })

    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('/api/shop/suppliers?search=Dental+Supply')
    expect(supplier).toMatchObject({ id: 'supplier-1', name: 'Dental Supply', phone: '+7 700 000 00 00' })
    expect(supplier).not.toHaveProperty('legalAddress')
    expect(supplier).not.toHaveProperty('bin')
    expect(supplier).not.toHaveProperty('bankDetails')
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
