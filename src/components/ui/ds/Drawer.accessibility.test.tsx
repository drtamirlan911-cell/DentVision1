import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Drawer } from './Drawer'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

describe('Drawer keyboard accessibility', () => {
  it('traps focus, closes on Escape and restores scroll and focus', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Открыть панель</button>
          <Drawer open={open} onClose={() => setOpen(false)} title="Финансы">
            <button>Первое действие</button>
            <button>Последнее действие</button>
          </Drawer>
        </>
      )
    }

    document.body.style.overflow = 'auto'
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Открыть панель' })
    trigger.focus()
    fireEvent.click(trigger)

    const close = screen.getByRole('button', { name: 'Закрыть' })
    const last = screen.getByRole('button', { name: 'Последнее действие' })
    expect(screen.getByRole('dialog', { name: 'Финансы' })).toBeInTheDocument()
    expect(close).toHaveFocus()

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(close).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')
  })

  it('renders the drawer in a body portal when its owner is inside an overflow shell', () => {
    render(
      <div data-testid="clipped-shell" style={{ overflow: 'hidden', transform: 'translateX(0)' }}>
        <Drawer open onClose={() => undefined} title="Панель портала">
          <button>Действие</button>
        </Drawer>
      </div>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Панель портала' })
    expect(dialog.parentElement).toBe(document.body)
  })
})