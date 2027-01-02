import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { getTooltipPosition, Tooltip } from './Tooltip'

afterEach(cleanup)

describe('shared tooltip accessibility and portal positioning', () => {
  it('announces the tooltip for a keyboard-focused trigger and renders outside clipped shells', async () => {
    render(
      <div data-testid="clipped-shell" style={{ overflow: 'hidden', transform: 'translateX(0)' }}>
        <Tooltip content="Расчёты и выплаты" side="right" delay={0} triggerClassName="w-full">
          <a href="/finance" aria-label="Финансы">Финансы</a>
        </Tooltip>
      </div>,
    )

    const trigger = screen.getByRole('link', { name: 'Финансы' })
    fireEvent.focus(trigger)

    const tooltip = await screen.findByRole('tooltip', { name: 'Расчёты и выплаты' })
    await waitFor(() => expect(trigger.getAttribute('aria-describedby')).toContain(tooltip.id))
    expect(tooltip.parentElement).toBe(document.body)
    expect(trigger.parentElement).toHaveClass('w-full')
  })

  it('does not render an empty tooltip or alter the trigger wrapper', () => {
    render(
      <Tooltip content="" triggerClassName="w-full">
        <button>Действие</button>
      </Tooltip>,
    )

    expect(screen.getByRole('button', { name: 'Действие' })).toBeInTheDocument()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('flips away from the requested edge when the tooltip would leave the viewport', () => {
    const position = getTooltipPosition(
      { top: 2, right: 190, bottom: 22, left: 150, width: 40, height: 20 },
      { width: 120, height: 40 },
      'top',
      { width: 400, height: 300 },
    )

    expect(position.side).toBe('bottom')
    expect(position.top).toBe(30)
    expect(position.left).toBe(110)
  })

  it('clamps oversized tooltip geometry to the viewport margin', () => {
    const position = getTooltipPosition(
      { top: 80, right: 42, bottom: 100, left: 2, width: 40, height: 20 },
      { width: 390, height: 40 },
      'left',
      { width: 400, height: 300 },
    )

    expect(position.left).toBe(8)
    expect(position.top).toBe(70)
  })
})
