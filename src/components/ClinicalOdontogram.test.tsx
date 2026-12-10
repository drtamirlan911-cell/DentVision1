import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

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

    expect(screen.getByText('Не обследован')).toBeTruthy()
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
