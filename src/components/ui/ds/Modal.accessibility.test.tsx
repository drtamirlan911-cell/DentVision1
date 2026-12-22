import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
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

  it('restores focus to the trigger and the previous body overflow after closing', async () => {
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

    const first = screen.getByRole('button', { name: 'Закрыть' })
    const last = screen.getByRole('button', { name: 'Последнее действие' })
    expect(first).toHaveFocus()

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(first).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')
  })


  it('keeps the dialog focused when its parent rerenders', () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      const [, setRevision] = useState(0)
      return (
        <>
          <button onClick={() => setOpen(true)}>Открыть диалог</button>
          <Modal open={open} onClose={() => setOpen(false)} title="Рабочая запись">
            <input aria-label="Данные записи" />
            <button onClick={() => setRevision((revision) => revision + 1)}>Обновить родителя</button>
          </Modal>
        </>
      )
    }

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть диалог' }))
    const update = screen.getByRole('button', { name: 'Обновить родителя' })

    update.focus()
    fireEvent.click(update)

    expect(screen.getByRole('dialog', { name: 'Рабочая запись' })).toBeInTheDocument()
    expect(update).toHaveFocus()
  })


  it('closes only the topmost nested dialog on Escape', async () => {
    function Harness() {
      const [outerOpen, setOuterOpen] = useState(false)
      const [innerOpen, setInnerOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOuterOpen(true)}>Открыть внешнее окно</button>
          <Modal open={outerOpen} onClose={() => setOuterOpen(false)} title="Внешнее окно">
            <button onClick={() => setInnerOpen(true)}>Открыть внутреннее окно</button>
            <Modal open={innerOpen} onClose={() => setInnerOpen(false)} title="Внутреннее окно">
              <button>Действие внутри</button>
            </Modal>
          </Modal>
        </>
      )
    }

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть внешнее окно' }))
    const openInner = screen.getByRole('button', { name: 'Открыть внутреннее окно' })
    openInner.focus()
    fireEvent.click(openInner)

    expect(screen.getByRole('dialog', { name: 'Внутреннее окно' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Внутреннее окно' })).not.toBeInTheDocument())

    expect(screen.getByRole('dialog', { name: 'Внешнее окно' })).toBeInTheDocument()
    expect(openInner).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

})
