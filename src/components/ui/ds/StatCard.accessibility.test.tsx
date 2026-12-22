import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StatCard } from './StatCard'

afterEach(cleanup)

describe('StatCard interaction contract', () => {
  it('exposes an interactive KPI as a named keyboard-operable control', () => {
    const onClick = vi.fn()
    render(
      <StatCard
        label="Выручка за месяц"
        value="1 250 000 ₸"
        hint="По завершённым операциям"
        icon={<span aria-hidden="true">₸</span>}
        onClick={onClick}
      />,
    )

    const card = screen.getByRole('button', { name: 'Выручка за месяц: 1 250 000 ₸' })
    expect(card).toHaveAttribute('tabindex', '0')

    fireEvent.keyDown(card, { key: 'Enter' })
    fireEvent.keyDown(card, { key: ' ' })

    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('keeps non-interactive KPIs out of the tab order', () => {
    render(<StatCard label="Новые пациенты" value={12} icon={<span aria-hidden="true">+</span>} />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('Новые пациенты')).toBeInTheDocument()
  })
})
