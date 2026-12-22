import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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


  it('recomputes focusable elements so dynamically added controls remain inside the Tab loop', () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      const [dynamic, setDynamic] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Открыть окно</button>
          <Modal open={open} onClose={() => setOpen(false)} title="Динамические поля">
            <button onClick={() => setDynamic(true)}>Добавить действие</button>
            <button hidden>Скрытое действие</button>
            <button disabled>Недоступное действие</button>
            {dynamic && <button>Новое действие</button>}
          </Modal>
        </>
      )
    }

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть окно' }))
    fireEvent.click(screen.getByRole('button', { name: 'Добавить действие' }))
    const dynamicAction = screen.getByRole('button', { name: 'Новое действие' })
    const close = screen.getByRole('button', { name: 'Закрыть' })

    dynamicAction.focus()
    fireEvent.keyDown(dynamicAction, { key: 'Tab' })
    expect(close).toHaveFocus()
  })

  it('keeps body scroll locked when overlapping dialogs close out of order', async () => {
    function Harness() {
      const [firstOpen, setFirstOpen] = useState(false)
      const [secondOpen, setSecondOpen] = useState(false)
      return (
        <>
          <button onClick={() => { setFirstOpen(true); setSecondOpen(true) }}>Открыть оба окна</button>
          <Modal open={firstOpen} onClose={() => setFirstOpen(false)} title="Первое окно">
            <input aria-label="Поле первого окна" />
          </Modal>
          <Modal open={secondOpen} onClose={() => setSecondOpen(false)} title="Второе окно">
            <input aria-label="Поле второго окна" />
          </Modal>
        </>
      )
    }

    document.body.style.overflow = 'auto'
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть оба окна' }))
    expect(document.body.style.overflow).toBe('hidden')

    const firstDialog = screen.getByRole('dialog', { name: 'Первое окно' })
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Закрыть' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Первое окно' })).not.toBeInTheDocument())
    expect(document.body.style.overflow).toBe('hidden')
    expect(screen.getByRole('dialog', { name: 'Второе окно' })).toBeInTheDocument()

    fireEvent.click(within(screen.getByRole('dialog', { name: 'Второе окно' })).getByRole('button', { name: 'Закрыть' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.body.style.overflow).toBe('auto')
  })

  it('closes from the backdrop while keeping clicks inside the panel isolated', async () => {
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <Modal open={open} onClose={() => setOpen(false)} title="Подтверждение">
          <button>Продолжить</button>
        </Modal>
      )
    }

    render(<Harness />)
    const dialog = screen.getByRole('dialog', { name: 'Подтверждение' })
    expect(dialog).toHaveClass('z-10')
    expect(dialog.closest('[data-testid="modal-layer"]')).toHaveClass('z-dialog')

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }))
    expect(screen.getByRole('dialog', { name: 'Подтверждение' })).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('modal-backdrop'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Подтверждение' })).not.toBeInTheDocument())
  })


})