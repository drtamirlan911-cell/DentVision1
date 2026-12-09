import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'

import EcosystemContextCard from './EcosystemContextCard'
import { useAuthStore } from '@/store/auth.store'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}{location.search}</output>
}

describe('EcosystemContextCard active workspace shortcut', () => {
  beforeEach(() => {
    useAuthStore.setState({
      workspaceContexts: [
        {
          id: 'supplier-workspace', scopeType: 'SUPPLIER', scopeId: 'supplier-1', organizationId: 'supplier-organization',
          name: 'Dental Supply', roleKey: 'manager', roleLabel: 'Менеджер поставщика',
        },
        {
          id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1',
          name: 'Dental Clinic', roleKey: 'doctor', roleLabel: 'Врач',
        },
      ] as any,
      activeWorkspace: {
        id: 'supplier-workspace',
        scopeType: 'SUPPLIER',
        organizationId: 'supplier-organization',
        name: 'Dental Supply',
        roleLabel: 'Менеджер поставщика',
        roleKey: 'manager',
        switchedAt: 1,
      } as any,
    })
  })

  it('returns to the active supplier cabinet and notifies its host after the action', () => {
    const onActionComplete = vi.fn()
    render(
      <MemoryRouter initialEntries={['/crm/patients']}>
        <EcosystemContextCard user={null} onActionComplete={onActionComplete} />
        <LocationProbe />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/supplier')
    expect(onActionComplete).toHaveBeenCalledTimes(1)
  })

  it('uses the scoped membership role when roleKey is absent', () => {
    useAuthStore.setState({
      workspaceContexts: [{
        id: 'lab-workspace', scopeType: 'LABORATORY', scopeId: 'lab-1',
        name: 'Dental Lab', role: 'qc_specialist', roleLabel: 'Контроль качества',
      }] as any,
      activeWorkspace: {
        id: 'lab-workspace', scopeType: 'LABORATORY', scopeId: 'lab-1',
        name: 'Dental Lab', role: 'qc_specialist', roleLabel: 'Контроль качества',
        switchedAt: 3,
      } as any,
    });
    render(
      <MemoryRouter initialEntries={['/shop']}>
        <EcosystemContextCard user={null} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/diagnostics/lab?workspace=dental-lab&tab=quality');
  })

  it('does not show stale profile organization as active when no workspace is connected', () => {
    useAuthStore.setState({ activeWorkspace: null, workspaceContexts: [] })
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <EcosystemContextCard user={{ organizationId: 'old-org', organizationName: 'Старая организация', clinicId: 'old-clinic' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    )

    expect(screen.getByText('Подключить рабочее пространство')).toBeInTheDocument()
    expect(screen.queryByText('Старая организация')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Подключить рабочий контекст' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/workspaces')
  })

  it('opens the patient personal cabinet without prompting to connect a clinic', () => {
    useAuthStore.setState({ activeWorkspace: null, workspaceContexts: [] });
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <EcosystemContextCard user={{ role: 'patient' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Кабинет пациента')).toBeInTheDocument();
    expect(screen.queryByText('Подключить рабочее пространство')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Подключить рабочий контекст' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/patient-portal');
  })

  it('keeps the active diagnostic-center cabinet ahead of a global student role', () => {
    useAuthStore.setState({
      activeWorkspace: {
        id: 'diagnostic-workspace',
        scopeType: 'DIAGNOSTIC_CENTER',
        scopeId: 'diagnostic-1',
        organizationId: 'diagnostic-org',
        name: 'Diagnostic Center',
        roleKey: 'diagnostic_owner',
        roleLabel: 'Владелец диагностического центра',
        switchedAt: 4,
      } as any,
      workspaceContexts: [{
        id: 'diagnostic-workspace',
        scopeType: 'DIAGNOSTIC_CENTER',
        scopeId: 'diagnostic-1',
        organizationId: 'diagnostic-org',
        name: 'Diagnostic Center',
        roleKey: 'diagnostic_owner',
        roleLabel: 'Владелец диагностического центра',
      }] as any,
    });
    render(
      <MemoryRouter initialEntries={['/diagnostics/results']}>
        <EcosystemContextCard user={{ role: 'student' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Diagnostic Center')).toBeInTheDocument();
    expect(screen.queryByText('Кабинет студента')).not.toBeInTheDocument();
    expect(screen.getByText('Диагностический центр · Владелец диагностического центра')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/diagnostics/center?tab=worklist');
  })

  it('keeps the active medical-laboratory cabinet ahead of a global superadmin role', () => {
    useAuthStore.setState({
      activeWorkspace: {
        id: 'medical-lab-workspace',
        scopeType: 'MEDICAL_LABORATORY',
        scopeId: 'medical-lab-1',
        organizationId: 'medical-lab-org',
        name: 'Medical Laboratory',
        roleKey: 'medical_lab_owner',
        roleLabel: 'Владелец медицинской лаборатории',
        switchedAt: 5,
      } as any,
      workspaceContexts: [{
        id: 'medical-lab-workspace',
        scopeType: 'MEDICAL_LABORATORY',
        scopeId: 'medical-lab-1',
        organizationId: 'medical-lab-org',
        name: 'Medical Laboratory',
        roleKey: 'medical_lab_owner',
        roleLabel: 'Владелец медицинской лаборатории',
      }] as any,
    });
    render(
      <MemoryRouter initialEntries={['/diagnostics/lab?workspace=medical-lab']}>
        <EcosystemContextCard user={{ platformRole: 'superadmin', role: 'superadmin' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Medical Laboratory')).toBeInTheDocument();
    expect(screen.queryByText('Панель администратора')).not.toBeInTheDocument();
    expect(screen.getByText('Медицинская лаборатория · Владелец медицинской лаборатории')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/diagnostics/lab?workspace=medical-lab');
  })

  it('opens platform administration for superadmin without offering organization onboarding', () => {
    useAuthStore.setState({
      activeWorkspace: null,
      workspaceContexts: [
        { id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1', name: 'Dental Clinic', roleKey: 'doctor' },
        { id: 'supplier-workspace', scopeType: 'SUPPLIER', scopeId: 'supplier-1', organizationId: 'supplier-org', name: 'Dental Supply', roleKey: 'manager' },
      ] as any,
    });
    const onOpen = vi.fn();
    window.addEventListener('dentvision:open-workspace-switcher', onOpen);
    render(
      <MemoryRouter initialEntries={['/']}>
        <EcosystemContextCard user={{ platformRole: 'superadmin', role: 'superadmin' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Панель администратора')).toBeInTheDocument();
    expect(screen.queryByText('Подключить рабочее пространство')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Подключить рабочий контекст' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/admin');
    expect(onOpen).not.toHaveBeenCalled();
    window.removeEventListener('dentvision:open-workspace-switcher', onOpen);
  })

  it('opens the support queue for support staff without organization onboarding', () => {
    useAuthStore.setState({ activeWorkspace: null, workspaceContexts: [] });
    render(
      <MemoryRouter initialEntries={['/']}>
        <EcosystemContextCard user={{ platformRole: 'support', role: 'support' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Очередь поддержки')).toBeInTheDocument();
    expect(screen.queryByText('Подключить рабочее пространство')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Подключить рабочий контекст' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/help?view=queue');
  })

  it('opens the student learning space without prompting to create an organization', () => {
    useAuthStore.setState({ activeWorkspace: null, workspaceContexts: [] });
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <EcosystemContextCard user={{ role: 'student' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Кабинет студента')).toBeInTheDocument();
    expect(screen.queryByText('Подключить рабочее пространство')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Подключить рабочий контекст' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/school');
  })

  it('returns a clinic accountant to the finance ledger instead of the cashier', () => {
    useAuthStore.setState({
      pages: ['analytics', 'finance', 'cashier', 'pricelist'],
      workspaceContexts: [{
        id: 'clinic-accountant-workspace', scopeType: 'CLINIC', scopeId: 'clinic-accountant-1',
        name: 'Dental Clinic', roleKey: 'clinic.accountant', roleLabel: 'Бухгалтер',
      }] as any,
      activeWorkspace: {
        id: 'clinic-accountant-workspace', scopeType: 'CLINIC', scopeId: 'clinic-accountant-1',
        name: 'Dental Clinic', roleKey: 'clinic.accountant', roleLabel: 'Бухгалтер', switchedAt: 6,
      } as any,
    });
    render(
      <MemoryRouter initialEntries={['/crm/cashier']}>
        <EcosystemContextCard user={null} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/crm/finance');
  })

  it('returns a finance-scoped clinic employee to an allowed cashier page', () => {
    useAuthStore.setState({
      pages: ['cashier', 'billing'],
      workspaceContexts: [{
        id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1', name: 'Dental Clinic',
        roleKey: 'clinic.cashier', roleLabel: 'Кассир',
      }] as any,
      activeWorkspace: {
        id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1', name: 'Dental Clinic',
        roleLabel: 'Кассир', roleKey: 'clinic.cashier', switchedAt: 2,
      } as any,
    });
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <EcosystemContextCard user={null} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/crm/cashier');
  })

  it('asks for an explicit context instead of reopening a stale cabinet', () => {
    useAuthStore.setState({
      activeWorkspace: null,
      workspaceContexts: [
        { id: 'supplier-workspace', scopeType: 'SUPPLIER', scopeId: 'supplier-1', organizationId: 'supplier-organization', name: 'Dental Supply', roleKey: 'manager', roleLabel: 'Менеджер поставщика' },
        { id: 'clinic-workspace', scopeType: 'CLINIC', scopeId: 'clinic-1', name: 'Dental Clinic', roleKey: 'doctor', roleLabel: 'Врач' },
      ] as any,
    });
    const onOpen = vi.fn();
    window.addEventListener('dentvision:open-workspace-switcher', onOpen);
    render(
      <MemoryRouter initialEntries={['/crm/patients']}>
        <EcosystemContextCard user={null} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('location')).toHaveTextContent('/crm/patients');
    window.removeEventListener('dentvision:open-workspace-switcher', onOpen);
  })

  it('prompts an unselected single workspace to be selected without showing a duplicate connect action', () => {
    useAuthStore.setState({ activeWorkspace: null });
    const onOpen = vi.fn();
    window.addEventListener('dentvision:open-workspace-switcher', onOpen);
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <EcosystemContextCard user={null} />
        <LocationProbe />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Подключить рабочий контекст' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    window.removeEventListener('dentvision:open-workspace-switcher', onOpen);
  })

  it('does not duplicate the organization switcher inside the sidebar cabinet shortcut', () => {
    render(
      <MemoryRouter initialEntries={['/shop']}>
        <EcosystemContextCard user={null} />
        <LocationProbe />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Сменить организацию или филиал' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть рабочий кабинет' })).toBeInTheDocument();
  })

  it('opens the buyer marketplace instead of asking a personal user to create an organization', () => {
    useAuthStore.setState({ activeWorkspace: null, workspaceContexts: [] });
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <EcosystemContextCard user={{ role: 'user' } as any} />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByText('Кабинет покупателя')).toBeInTheDocument();
    expect(screen.queryByText('Подключить рабочее пространство')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/shop');
  })

  it('keeps the cabinet shortcut available when the sidebar is collapsed', () => {
    render(
      <MemoryRouter initialEntries={['/shop']}>
        <EcosystemContextCard user={null} collapsed />
        <LocationProbe />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Открыть рабочий кабинет' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/supplier')
  })
})
