import { describe, expect, it } from 'vitest'
import { canLoadClinicPriceList } from './priceList.query'

describe('clinic price-list access gate', () => {
  it('does not request price data without an active clinic', () => {
    expect(canLoadClinicPriceList(null, true)).toBe(false)
    expect(canLoadClinicPriceList(undefined, true)).toBe(false)
    expect(canLoadClinicPriceList('', true)).toBe(false)
  })

  it('does not request finance-sensitive price data without the price-list page permission', () => {
    expect(canLoadClinicPriceList('clinic-a', false)).toBe(false)
  })

  it('loads the clinic price list only when the clinic and IAM permission are both present', () => {
    expect(canLoadClinicPriceList('clinic-a', true)).toBe(true)
  })
})
