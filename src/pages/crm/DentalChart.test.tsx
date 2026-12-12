import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  useAuth: vi.fn(),
  useDataQuery: vi.fn(),
  getPatient: vi.fn(),
  upsertPatient: vi.fn(),
  syncOdontogram: vi.fn(),
  openPatient: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('@/store/auth.store', () => ({ useAuth: mocks.useAuth }));
vi.mock('@/queries/useDataQuery', () => ({ useDataQuery: mocks.useDataQuery }));
vi.mock('@/utils/api', () => ({ getPatient: mocks.getPatient }));
vi.mock('@/lib/odontogram-plan-sync', () => ({ syncOdontogramToTreatmentPlan: mocks.syncOdontogram }));
vi.mock('@/store/patient.store', () => ({
  usePatientStore: { getState: () => ({ openPatient: mocks.openPatient }) },
}));
vi.mock('@/components/ui/ds/Toast', () => ({ useToast: () => ({ showToast: mocks.showToast }) }));
vi.mock('@/components/ClinicalOdontogram', () => ({
  ClinicalOdontogram: ({ onApplyStatus }: { onApplyStatus: (tooth: number, status: string) => void }) => (
    <button type="button" data-testid="chart-edit" onClick={() => onApplyStatus(16, 'caries')}>
      Изменить карту
    </button>
  ),
}));
vi.mock('@/components/Odontogram3D', () => ({ AutoTreatmentPlan: () => null }));
vi.mock('@/components/odontogram/VisitDictation', () => ({ VisitDictation: () => null }));

import DentalChart from './DentalChart';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('DentalChart save revision safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useAuth.mockReturnValue({
      user: { id: 'doctor-1', clinicId: 'clinic-1', name: 'Doctor' },
      activeClinic: { id: 'clinic-1' },
      activeMembership: { id: 'membership-1', clinicId: 'clinic-1' },
      activeWorkspace: {
        scopeType: 'clinic',
        scopeId: 'clinic-1',
        organizationId: 'organization-1',
        branchId: 'branch-1',
        roleKey: 'doctor',
      },
    });
    mocks.useDataQuery.mockReturnValue({
      patients: [{ id: 'patient-1', clinicId: 'clinic-1', name: 'Patient One' }],
      upsertPatient: mocks.upsertPatient,
    });
    mocks.openPatient.mockResolvedValue(undefined);
    mocks.syncOdontogram.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps later edits dirty when an earlier chart save resolves', async () => {
    const detail = deferred<any>();
    const save = deferred<any>();
    mocks.getPatient.mockReturnValue(detail.promise);
    mocks.upsertPatient.mockReturnValue(save.promise);

    render(
      <MemoryRouter initialEntries={['/crm/dental-chart?patient=patient-1']}>
        <DentalChart />
      </MemoryRouter>,
    );

    await waitFor(() => expect(mocks.getPatient).toHaveBeenCalledWith('patient-1'));
    expect(screen.getByText('Загружаем полную клиническую карту пациента…')).toBeTruthy();

    await act(async () => {
      detail.resolve({ teeth: { 16: { status: 'healthy' } } });
      await detail.promise;
    });

    fireEvent.click(screen.getByTestId('chart-edit'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(mocks.upsertPatient).toHaveBeenCalledTimes(1));

    expect(mocks.upsertPatient.mock.calls[0][0].teeth).toEqual({ 16: { status: 'caries' } });

    // A second edit occurs after the immutable request snapshot was submitted.
    fireEvent.click(screen.getByTestId('chart-edit'));
    await act(async () => {
      save.resolve({ ok: true });
      await save.promise;
    });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Сохранить' })).toBeEnabled());
    expect(mocks.syncOdontogram).toHaveBeenCalledWith(expect.objectContaining({
      patientId: 'patient-1',
      teeth: { 16: { status: 'caries' } },
    }));
  });
});
