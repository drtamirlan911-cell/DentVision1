import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from './Accordion'

afterEach(cleanup)

describe('Accordion accessibility and state', () => {
  it('keeps the trigger and panel programmatically associated in both states', () => {
    render(
      <Accordion>
        <AccordionItem id="billing">
          <AccordionTrigger id="billing">Финансы</AccordionTrigger>
          <AccordionContent id="billing">
            <button>Посмотреть выплаты</button>
          </AccordionContent>
        </AccordionItem>
      </Accordion>,
    )

    const trigger = screen.getByRole('button', { name: 'Финансы' })
    const panel = document.getElementById('billing')

    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveAttribute('aria-controls', 'billing')
    expect(panel).toHaveAttribute('role', 'region')
    expect(panel).toHaveAttribute('aria-labelledby', 'billing-trigger')
    expect(panel).toHaveAttribute('aria-hidden', 'true')
    expect(panel).toHaveAttribute('inert')

    fireEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(panel).toHaveAttribute('aria-hidden', 'false')
    expect(panel).not.toHaveAttribute('inert')
    expect(screen.getByRole('region', { name: 'Финансы' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Посмотреть выплаты' })).toBeInTheDocument()

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(panel).toHaveAttribute('aria-hidden', 'true')
    expect(panel).toHaveAttribute('inert')
  })

  it('uses default-expanded items and supports independent multiple expansion', () => {
    render(
      <Accordion multiple defaultExpanded={['billing']}>
        <AccordionItem id="billing">
          <AccordionTrigger id="billing">Финансы</AccordionTrigger>
          <AccordionContent id="billing"><p>Выплаты</p></AccordionContent>
        </AccordionItem>
        <AccordionItem id="team">
          <AccordionTrigger id="team">Команда</AccordionTrigger>
          <AccordionContent id="team"><p>Сотрудники</p></AccordionContent>
        </AccordionItem>
      </Accordion>,
    )

    const billing = screen.getByRole('button', { name: 'Финансы' })
    const team = screen.getByRole('button', { name: 'Команда' })
    expect(billing).toHaveAttribute('aria-expanded', 'true')
    expect(team).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(team)
    expect(billing).toHaveAttribute('aria-expanded', 'true')
    expect(team).toHaveAttribute('aria-expanded', 'true')
  })

  it('collapses the previously expanded item when multiple is disabled', () => {
    render(
      <Accordion>
        <AccordionItem id="billing">
          <AccordionTrigger id="billing">Финансы</AccordionTrigger>
          <AccordionContent id="billing"><p>Выплаты</p></AccordionContent>
        </AccordionItem>
        <AccordionItem id="team">
          <AccordionTrigger id="team">Команда</AccordionTrigger>
          <AccordionContent id="team"><p>Сотрудники</p></AccordionContent>
        </AccordionItem>
      </Accordion>,
    )

    const billing = screen.getByRole('button', { name: 'Финансы' })
    const team = screen.getByRole('button', { name: 'Команда' })
    fireEvent.click(billing)
    fireEvent.click(team)

    expect(billing).toHaveAttribute('aria-expanded', 'false')
    expect(team).toHaveAttribute('aria-expanded', 'true')
  })
})
