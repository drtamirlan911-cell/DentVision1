import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Card } from './Card'

afterEach(cleanup)

describe('Card interaction contract', () => {
  it('makes a deliberately interactive card available to keyboard users', () => {
    const onClick = vi.fn()
    render(
      <Card interactive onClick={onClick} aria-label="Карточка пациента">
        <h3>Пациент 1</h3>
      </Card>,
    )

    const card = screen.getByRole('button', { name: 'Карточка пациента' })
    expect(card).toHaveAttribute('tabindex', '0')

    fireEvent.keyDown(card, { key: 'Enter' })
    fireEvent.keyDown(card, { key: ' ' })

    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('does not activate the parent card when an embedded action is used', () => {
    const onClick = vi.fn()
    const onChildClick = vi.fn()
    render(
      <Card interactive onClick={onClick} aria-label="Карточка пациента">
        <span>Пациент 1</span>
        <button type="button" onClick={onChildClick}>Открыть баланс</button>
      </Card>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Открыть баланс' }))

    expect(onChildClick).toHaveBeenCalledTimes(1)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('keeps decorative cards out of the tab sequence', () => {
    render(<Card hover>Сводная информация</Card>)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
