import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Dropdown } from './Dropdown'
import { Modal } from './Modal'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

describe('Dropdown accessible menu behavior', () => {
  it('opens a portaled menu with ArrowDown, selects an item and restores focus', async () => {
    const onSelect = vi.fn()
    render(
      <Dropdown>
        <Dropdown.Trigger>Действия</Dropdown.Trigger>
        <Dropdown.Content>
          <Dropdown.Item onClick={onSelect}>Изменить</Dropdown.Item>
          <Dropdown.Item danger>Удалить</Dropdown.Item>
        </Dropdown.Content>
      </Dropdown>,
    )

    const trigger = screen.getByRole('button', { name: 'Действия' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })

    const menu = await screen.findByRole('menu')
    const portalWrapper = menu.closest('[data-radix-popper-content-wrapper]')
    expect(portalWrapper).toBeInTheDocument()
    expect(portalWrapper?.parentElement).toBe(document.body)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menuitem', { name: 'Изменить' })).toHaveFocus()

    fireEvent.click(screen.getByRole('menuitem', { name: 'Изменить' }))
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(trigger).toHaveFocus()
  })

  it('supports an existing interactive child through asChild', () => {
    render(
      <Dropdown>
        <Dropdown.Trigger asChild>
          <button type="button">Профиль</button>
        </Dropdown.Trigger>
        <Dropdown.Content>
          <Dropdown.Item>Открыть профиль</Dropdown.Item>
        </Dropdown.Content>
      </Dropdown>,
    )

    expect(screen.getAllByRole('button', { name: 'Профиль' })).toHaveLength(1)
  })

  it('closes on Escape and on pointer interaction outside the menu', async () => {
    render(
      <>
        <Dropdown>
          <Dropdown.Trigger>Ещё</Dropdown.Trigger>
          <Dropdown.Content>
            <Dropdown.Item>Пункт меню</Dropdown.Item>
          </Dropdown.Content>
        </Dropdown>
        <button>За пределами</button>
      </>,
    )

    const trigger = screen.getByRole('button', { name: 'Ещё' })
    fireEvent.pointerDown(trigger, { button: 0 })
    expect(await screen.findByRole('menu')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()

    fireEvent.pointerDown(trigger, { button: 0 })
    expect(await screen.findByRole('menu')).toBeInTheDocument()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'За пределами' }), { button: 0 })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  })

  it('keeps the menu inside its owning modal focus scope', async () => {
    render(
      <Modal open onClose={() => undefined} title="Редактирование">
        <Dropdown>
          <Dropdown.Trigger>Дополнительные действия</Dropdown.Trigger>
          <Dropdown.Content>
            <Dropdown.Item>Выполнить</Dropdown.Item>
          </Dropdown.Content>
        </Dropdown>
      </Modal>,
    )

    const trigger = screen.getByRole('button', { name: 'Дополнительные действия' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: 'Выполнить' })).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })
})
