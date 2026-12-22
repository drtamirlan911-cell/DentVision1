import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Tooltip } from './Tooltip'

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
})
