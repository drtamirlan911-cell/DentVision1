import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageHeader, StatCard } from './StatCard'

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
  it('renders the optional workspace eyebrow above a semantic page title', () => {
    render(
      <PageHeader
        eyebrow="ПАРТНЁРСКИЙ КАБИНЕТ · ДИАГНОСТИКА"
        title="Диагностический центр"
        subtitle="Направления, услуги и оплаты"
      />,
    )

    expect(screen.getByText('ПАРТНЁРСКИЙ КАБИНЕТ · ДИАГНОСТИКА')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Диагностический центр' })).toBeInTheDocument()
  })

  it('formats a negative trend with one minus sign and an accessible label', () => {
    render(
      <StatCard
        label="Просроченные операции"
        value={3}
        icon={<span aria-hidden="true">!</span>}
        change={{ value: -5, positive: false }}
      />,
    )

    expect(screen.getByText('−5%')).toBeInTheDocument()
    expect(screen.getByLabelText('Снижение на 5 процентов')).toBeInTheDocument()
  })
})
