import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>()
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  }
})

import { ClinicalOdontogram } from './ClinicalOdontogram'

describe('ClinicalOdontogram assessment clarity', () => {
  it('labels a selected tooth without a record as not examined, not healthy', () => {
    render(
      <ClinicalOdontogram
        patientTeeth={{}}
        selectedTooth={16}
        onToothClick={vi.fn()}
      />,
    )

    expect(screen.getAllByText('Не обследован').length).toBeGreaterThan(0)
  })

  it('asks for confirmation before applying a destructive tooth status', () => {
    const onApplyStatus = vi.fn()
    render(
      <ClinicalOdontogram
        patientTeeth={{}}
        selectedTooth={16}
        onToothClick={vi.fn()}
        onApplyStatus={onApplyStatus}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Отсутствует' }))
    fireEvent.click(screen.getByRole('button', { name: /^16 ·/ }))
    expect(onApplyStatus).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))
    expect(onApplyStatus).toHaveBeenCalledWith(16, 'missing')
  })

  it('asks before clearing a tooth record', () => {
    const onAction = vi.fn()
    render(
      <ClinicalOdontogram
        patientTeeth={{}}
        selectedTooth={16}
        onToothClick={vi.fn()}
        onAction={onAction}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Сброс' }))
    expect(onAction).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить сброс' }))
    expect(onAction).toHaveBeenCalledWith('clear', 16)
  })

  it('calls the parent when the dentition mode changes', () => {
    const onDentitionChange = vi.fn()
    render(
      <ClinicalOdontogram
        patientTeeth={{}}
        onToothClick={vi.fn()}
        onDentitionChange={onDentitionChange}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Молочные' }))
    expect(onDentitionChange).toHaveBeenCalledWith('primary')
  })

  it('shows the correct tooth count for primary dentition', () => {
    render(
      <ClinicalOdontogram
        patientTeeth={{}}
        dentition="primary"
        onToothClick={vi.fn()}
      />,
    )

    expect(screen.getByText('FDI · пациентский вид · 20 зубов')).toBeTruthy()
  })
})
