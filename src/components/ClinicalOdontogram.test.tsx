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
import { SurfaceEditor } from './Odontogram3D'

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

  it('does not label a tooth with surface findings as healthy', () => {
    render(
      <ClinicalOdontogram
        patientTeeth={{ 16: { status: 'healthy', surfaces: { O: 'caries' } } }}
        selectedTooth={16}
        onToothClick={vi.fn()}
      />,
    )

    expect(screen.getByText('Есть отметки')).toBeTruthy()
    expect(screen.getByText('Осмотрен · есть отметки на поверхностях')).toBeTruthy()
    expect(screen.queryByText('Норма')).toBeNull()
  })

  it('keeps the full odontogram scrollable instead of compressing all 32 teeth on mobile', () => {
    render(
      <ClinicalOdontogram
        patientTeeth={{}}
        onToothClick={vi.fn()}
      />,
    )

    const scrollRegion = screen.getByRole('region', { name: 'Одонтограмма — прокрутка по горизонтали' })
    const canvas = screen.getByTestId('odontogram-canvas')
    expect(scrollRegion.className).toContain('overflow-x-auto')
    expect(canvas.className).toContain('min-w-[720px]')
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


describe('SurfaceEditor data isolation', () => {
  it('loads the new tooth data when the selected tooth changes', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const firstTooth = {
      status: 'caries' as const,
      diagnosis: 'K02.1',
      notes: 'Первый зуб',
      surfaces: { O: 'caries' as const },
    }
    const secondTooth = {
      status: 'crown' as const,
      diagnosis: 'K03.0',
      notes: 'Другой зуб',
      surfaces: { M: 'filled' as const },
    }

    const view = render(
      <SurfaceEditor toothNumber={16} tooth={firstTooth} onSave={onSave} onCancel={onCancel} />,
    )
    fireEvent.change(screen.getByLabelText('Диагноз'), { target: { value: 'Несохранённый диагноз' } })

    view.rerender(
      <SurfaceEditor toothNumber={26} tooth={secondTooth} onSave={onSave} onCancel={onCancel} />,
    )

    expect(screen.getByLabelText('Диагноз')).toHaveValue('K03.0')
    expect(screen.getByLabelText('diagnostics.action_note')).toHaveValue('Другой зуб')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))

    expect(onSave).toHaveBeenCalledWith(26, secondTooth)
  })

  it('reloads its draft when the same tooth is updated from the chart toolbar', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const first = { status: 'caries' as const, diagnosis: 'K02.1', notes: 'Старая запись', surfaces: { O: 'caries' as const } }
    const updated = { status: 'crown' as const, diagnosis: 'K03.0', notes: 'Актуальная запись', surfaces: { M: 'filled' as const } }

    const view = render(
      <SurfaceEditor toothNumber={16} tooth={first} onSave={onSave} onCancel={onCancel} />,
    )
    fireEvent.change(screen.getByLabelText('Диагноз'), { target: { value: 'Локальный черновик' } })
    view.rerender(
      <SurfaceEditor toothNumber={16} tooth={updated} onSave={onSave} onCancel={onCancel} />,
    )

    expect(screen.getByLabelText('Диагноз')).toHaveValue('K03.0')
    expect(screen.getByLabelText('diagnostics.action_note')).toHaveValue('Актуальная запись')
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))

    expect(onSave).toHaveBeenCalledWith(16, updated)
  })

  it('reports local edits and clears the draft state on save or cancel', () => {
    const onDraftChange = vi.fn()
    const onSave = vi.fn()
    const onCancel = vi.fn()
    render(
      <SurfaceEditor toothNumber={16} tooth={{ diagnosis: 'K02.1' }} onSave={onSave} onCancel={onCancel} onDraftChange={onDraftChange} />,
    )

    fireEvent.change(screen.getByLabelText('Диагноз'), { target: { value: 'K02.2' } })
    expect(onDraftChange).toHaveBeenLastCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))
    expect(onDraftChange).toHaveBeenLastCalledWith(false)
  })

  it('focuses the tooth note when the chart requests note editing', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const props = { toothNumber: 16, tooth: { notes: 'Сохранённая заметка' }, onSave, onCancel }
    const view = render(<SurfaceEditor {...props} focusNoteRequest={0} />)
    const note = screen.getByLabelText('diagnostics.action_note')

    view.rerender(<SurfaceEditor {...props} focusNoteRequest={1} />)

    expect(note).toHaveFocus()
  })

  it('confirms extraction before saving and removes impossible surface marks', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const onDraftChange = vi.fn()
    render(<SurfaceEditor toothNumber={16} tooth={{ status: 'healthy', surfaces: { O: 'caries' } }} onSave={onSave} onCancel={onCancel} onDraftChange={onDraftChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Удалён' }))
    expect(screen.getByTestId('surface-editor-status-confirmation')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
    expect(onDraftChange).not.toHaveBeenCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))
    expect(onDraftChange).toHaveBeenLastCalledWith(true)
    expect(screen.queryByText('diagnostics.surfaces_hint')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(onSave).toHaveBeenCalledWith(16, { status: 'extracted', surfaces: {}, diagnosis: null, notes: null })
  })

  it('does not apply an implant status when its confirmation is cancelled', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    render(<SurfaceEditor toothNumber={26} tooth={{ status: 'healthy', surfaces: { O: 'caries' } }} onSave={onSave} onCancel={onCancel} />)
    fireEvent.click(screen.getByRole('button', { name: 'Имплант' }))
    expect(screen.getByTestId('surface-editor-status-confirmation')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByTestId('surface-editor-status-confirmation')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(onSave).toHaveBeenCalledWith(26, { status: 'healthy', surfaces: { O: 'caries' }, diagnosis: null, notes: null })
  })

  it('discards local changes when cancel is pressed', () => {
    const onSave = vi.fn()
    const onCancel = vi.fn()
    const original = {
      status: 'crown' as const,
      diagnosis: 'K03.0',
      notes: 'Сохранённая заметка',
      surfaces: { M: 'filled' as const },
    }

    render(
      <SurfaceEditor toothNumber={16} tooth={original} onSave={onSave} onCancel={onCancel} />,
    )
    fireEvent.change(screen.getByLabelText('Диагноз'), { target: { value: 'Не сохранять' } })
    fireEvent.change(screen.getByLabelText('diagnostics.action_note'), { target: { value: 'Не сохранять заметку' } })
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }))

    expect(screen.getByLabelText('Диагноз')).toHaveValue('K03.0')
    expect(screen.getByLabelText('diagnostics.action_note')).toHaveValue('Сохранённая заметка')
    expect(onCancel).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }))
    expect(onSave).toHaveBeenCalledWith(16, original)
  })
})
