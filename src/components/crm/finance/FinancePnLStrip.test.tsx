import React from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FinancePnLStrip } from './FinancePnLStrip'

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>()
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  }
})

const props = {
  money: (value: number) => `${value} ₸`,
  revenue: 1000,
  expenses: 200,
  payroll: 300,
  profit: 500,
  debts: 100,
}

describe('FinancePnLStrip loading state', () => {
  it('exposes an explicit loading marker for assistive technology and visual gates', () => {
    const { container } = render(<FinancePnLStrip {...props} loading />)
    const region = container.firstElementChild

    expect(region).toHaveAttribute('aria-busy', 'true')
    expect(region).toHaveAttribute('data-loading', 'true')
  })

  it('removes the loading marker after the report has resolved', () => {
    const { container } = render(<FinancePnLStrip {...props} loading={false} />)
    const region = container.firstElementChild

    expect(region).toHaveAttribute('aria-busy', 'false')
    expect(region).not.toHaveAttribute('data-loading')
  })
})
