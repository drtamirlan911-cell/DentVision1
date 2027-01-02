import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getTreatmentPlans: vi.fn(),
}))

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearchParams: () => [new URLSearchParams(), vi.fn()],
  }
})

vi.mock('framer-motion', async () => {
  const ReactModule = await import('react')
  const Div = ({ children }: { children?: React.ReactNode }) => ReactModule.createElement('div', null, children)
  return {
    motion: { div: Div },
    useReducedMotion: () => false,
  }
})

vi.mock('@/store/auth.store', () => ({
  useAuth: () => ({
    user: { id: 'owner-1', clinicId: 'clinic-1', name: 'Владелец клиники' },
    clinic: { id: 'clinic-1', name: 'Клиника A' },
  }),
}))

vi.mock('@/queries/useDataQuery', () => ({
  useDataQuery: () => ({ patients: [], visits: [] }),
}))

vi.mock('@/utils/api', () => ({
  getTreatmentPlans: mocks.getTreatmentPlans,
  getClinicSettings: vi.fn(),
  updateTreatmentPlanStage: vi.fn(),
  deleteTreatmentPlan: vi.fn(),
}))

vi.mock('@/components/ui/ds', async () => {
  const ReactModule = await import('react')
  return {
    ListSkeleton: () => ReactModule.createElement('div', { 'data-testid': 'list-skeleton' }),
  }
})

vi.mock('@/components/ui/ds/Button', async () => {
  const ReactModule = await import('react')
  return {
    Button: (props: any) => ReactModule.createElement(
      'button',
      { type: 'button', onClick: props.onClick, disabled: props.disabled },
      props.children,
    ),
  }
})

vi.mock('@/components/ui/ds/Input', async () => {
  const ReactModule = await import('react')
  return { Input: (props: any) => ReactModule.createElement('input', props) }
})

vi.mock('@/components/ui/ds/Badge', async () => {
  const ReactModule = await import('react')
  return { Badge: (props: any) => ReactModule.createElement('span', null, props.children) }
})

vi.mock('@/components/ui/ds/EmptyState', async () => {
  const ReactModule = await import('react')
  return {
    EmptyState: (props: any) => ReactModule.createElement(
      'section',
      null,
      ReactModule.createElement('h2', null, props.title),
      props.description && ReactModule.createElement('p', null, props.description),
      props.action,
    ),
  }
})

vi.mock('@/components/ui/ds/StatCard', async () => {
  const ReactModule = await import('react')
  return {
    PageHeader: (props: any) => ReactModule.createElement(
      'header',
      null,
      ReactModule.createElement('h1', null, props.title),
      props.actions,
    ),
  }
})

vi.mock('@/components/ui/ds/Toast', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}))

vi.mock('@/components/ui/ds/Modal', () => ({
  ConfirmModal: () => null,
}))

vi.mock('@/components/crm/TreatmentPlanEditor', () => ({
  TreatmentPlanEditor: () => null,
}))

vi.mock('@/components/crm/PresentationPreview', () => ({
  PresentationPreview: () => null,
}))

import TreatmentPlans from './TreatmentPlans'

describe('TreatmentPlans loading states', () => {
  beforeEach(() => {
    mocks.getTreatmentPlans.mockReset()
  })

  it('shows a retryable error instead of a false empty state when the API request fails', async () => {
    mocks.getTreatmentPlans
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce([])

    render(<TreatmentPlans />)

    const error = await screen.findByRole('alert')
    expect(error).toHaveTextContent('Не удалось загрузить планы лечения')
    expect(screen.queryByText('Планов пока нет')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }))

    expect(await screen.findByText('Планов пока нет')).toBeInTheDocument()
    expect(mocks.getTreatmentPlans).toHaveBeenCalledTimes(2)
  })
})
