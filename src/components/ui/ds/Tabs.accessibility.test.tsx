import React from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Tabs } from './Misc'

afterEach(cleanup)

const tabs = [
  { id: 'overview', label: 'Обзор' },
  { id: 'orders', label: 'Заказы' },
  { id: 'stock', label: 'Остатки' },
  { id: 'team', label: 'Команда' },
]

const rect = (left: number, right: number) => ({
  x: left,
  y: 0,
  width: right - left,
  height: 40,
  top: 0,
  right,
  bottom: 40,
  left,
  toJSON: () => ({}),
}) as DOMRect

describe('Tabs accessibility and viewport contract', () => {
  it('provides an accessible name when tabs wrap onto multiple rows', () => {
    render(
      <Tabs
        tabs={tabs}
        active="overview"
        onChange={vi.fn()}
        wrap
        ariaLabel="Разделы медицинской карты"
      />,
    )

    expect(screen.getByRole('tablist', { name: 'Разделы медицинской карты' })).toBeInTheDocument()
  })

  it('scrolls a route-selected tab into the visible horizontal viewport', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Tabs tabs={tabs} active="overview" onChange={onChange} />)
    const tablist = screen.getByRole('tablist')
    const scroller = tablist.parentElement as HTMLDivElement
    const teamTab = screen.getByRole('tab', { name: 'Команда' })

    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 560 })
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 220 })
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(rect(0, 220))
    vi.spyOn(teamTab, 'getBoundingClientRect').mockReturnValue(rect(260, 340))

    rerender(<Tabs tabs={tabs} active="team" onChange={onChange} />)

    expect(scroller.scrollLeft).toBeGreaterThan(0)
    expect(screen.getByRole('tab', { name: 'Команда' })).toHaveAttribute('aria-selected', 'true')
  })
  
  it('keeps the horizontal-scroll hint visible on desktop when tabs overflow', () => {
    render(<Tabs tabs={tabs} active="overview" onChange={vi.fn()} />)
    const scroller = screen.getByRole('tablist').parentElement as HTMLDivElement

    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 560 })
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 220 })
    act(() => window.dispatchEvent(new Event('resize')))

    const hint = screen.getByTestId('tabs-scroll-hint-right')
    expect(hint).toBeInTheDocument()
    expect(hint.className).not.toContain('lg:hidden')
  })

})
