import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Modal } from './Modal'
import { Popover, PopoverContent, PopoverTrigger, getPopoverPosition } from './Popover'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

describe('Popover accessibility and portal behavior', () => {
  it('opens an accessible portal panel and closes on Escape with focus restoration', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <Popover>
          <PopoverTrigger>Настройки</PopoverTrigger>
          <PopoverContent>
            <label>
              Название
              <input aria-label="Название" />
            </label>
            <button onClick={() => setOpen(!open)}>Изменить</button>
          </PopoverContent>
        </Popover>
      )
    }

    render(<Harness />)
    const trigger = screen.getByRole('button', { name: 'Настройки' })
    fireEvent.click(trigger)

    const panel = await screen.findByRole('dialog', { name: 'Настройки' })
    expect(panel.parentElement).toBe(document.body)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('textbox', { name: 'Название' })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Настройки' })).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('supports asChild without nesting interactive elements', () => {
    render(
      <Popover>
        <PopoverTrigger asChild>
          <button type="button">Настройки</button>
        </PopoverTrigger>
        <PopoverContent><p>Содержимое</p></PopoverContent>
      </Popover>,
    )

    const trigger = screen.getByRole('button', { name: 'Настройки' })
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog', { name: 'Настройки' })).toBeInTheDocument()
  })

  it('closes when pointer or keyboard focus moves outside the popover', async () => {
    render(
      <>
        <Popover>
          <PopoverTrigger>Открыть панель</PopoverTrigger>
          <PopoverContent><button>Внутреннее действие</button></PopoverContent>
        </Popover>
        <button>Внешнее действие</button>
      </>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Открыть панель' }))
    expect(screen.getByRole('dialog', { name: 'Открыть панель' })).toBeInTheDocument()
    const outside = screen.getByRole('button', { name: 'Внешнее действие' })
    fireEvent.pointerDown(outside)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Открыть панель' })).not.toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Открыть панель' }))
    expect(screen.getByRole('dialog', { name: 'Открыть панель' })).toBeInTheDocument()
    outside.focus()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Открыть панель' })).not.toBeInTheDocument())
  })

  it('keeps portaled popover controls inside their owning modal focus scope', async () => {
    render(
      <Modal open onClose={() => undefined} title="Редактирование">
        <Popover>
          <PopoverTrigger>Дополнительные поля</PopoverTrigger>
          <PopoverContent><input aria-label="Поле в popover" /></PopoverContent>
        </Popover>
        <button>Соседнее действие</button>
      </Modal>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Дополнительные поля' }))
    const field = await screen.findByRole('textbox', { name: 'Поле в popover' })
    field.focus()
    expect(field).toHaveFocus()
    fireEvent.keyDown(field, { key: 'Tab' })
    expect(screen.getByRole('button', { name: 'Закрыть' })).toHaveFocus()
  })

  it('flips above the trigger when there is not enough room below', () => {
    const position = getPopoverPosition(
      { top: 250, right: 220, bottom: 280, left: 180, width: 40 },
      { width: 160, height: 100 },
      'end',
      { width: 400, height: 320 },
    )

    expect(position.side).toBe('top')
    expect(position.top).toBe(144)
    expect(position.left).toBe(60)
  })
})
