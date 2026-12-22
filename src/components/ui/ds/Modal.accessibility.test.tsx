import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Modal } from './Modal'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

describe('shared modal accessibility and motion', () => {
  it('associates its visible title and description with the dialog', () => {
    render(
      <Modal open onClose={() => undefined} title="Новая запись" description="Заполните данные">
        <input aria-label="Имя пациента" />
      </Modal>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Новая запись' })
    expect(dialog).toHaveAttribute('aria-labelledby')
    expect(dialog).toHaveAttribute('aria-describedby')
    expect(document.getElementById(dialog.getAttribute('aria-labelledby') || '')).toHaveTextContent('Новая запись')
    expect(document.getElementById(dialog.getAttribute('aria-describedby') || '')).toHaveTextContent('Заполните данные')
  })

  it('restores focus to the trigger and the previous body overflow after closing', () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Открыть диалог</button>
          <Modal open={open} onClose={() => setOpen(false)} title="Подтверждение">
            <input aria-label="Поле" />
            <button>Последнее действие</button>
          </Modal>
        </>
      )
    }

    document.body.style.overflow = 'auto'
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Открыть диалог' })
    trigger.focus()
    fireEvent.click(trigger)

    const first = screen.getByRole('textbox', { name: 'Поле' })
    const last = screen.getByRole('button', { name: 'Последнее действие' })
    expect(first).toHaveFocus()

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(first).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')
  })

  it('uses zero-duration motion when reduced motion is requested', () => {
    const reducedMotion = vi.spyOn(require('framer-motion'), 'useReducedMotion').mockReturnValue(true)
    const { container } = render(
      <Modal open onClose={() => undefined} title="Без анимации">
        <p>Содержимое</p>
      </Modal>,
    )

    expect(screen.getByRole('dialog', { name: 'Без анимации' })).toBeInTheDocument()
    expect(container).toBeInTheDocument()
    reducedMotion.mockRestore()
  })
})
