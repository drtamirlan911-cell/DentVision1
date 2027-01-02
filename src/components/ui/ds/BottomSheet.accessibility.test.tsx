import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BottomSheet } from './BottomSheet'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

describe('BottomSheet keyboard accessibility', () => {
  it('traps focus, offers a close control and restores focus after Escape', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Открыть нижнюю панель</button>
          <BottomSheet open={open} onClose={() => setOpen(false)} title="Действия">
            <button>Первое действие</button>
            <button>Последнее действие</button>
          </BottomSheet>
        </>
      )
    }

    document.body.style.overflow = 'scroll'
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Открыть нижнюю панель' })
    trigger.focus()
    fireEvent.click(trigger)

    const close = screen.getByRole('button', { name: 'Закрыть' })
    const last = screen.getByRole('button', { name: 'Последнее действие' })
    expect(screen.getByRole('dialog', { name: 'Действия' })).toBeInTheDocument()
    expect(close).toHaveFocus()

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(close).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).toBe('scroll')
  })
})
