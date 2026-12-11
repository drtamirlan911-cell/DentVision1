import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from '@/utils/api';
import { useAuthStore } from '@/store/auth.store';
import { useDataQuery } from './useDataQuery';

const clinicId = 'clinic-a';
const patientQueryKey = ['patients', clinicId] as const;

function setAuthContext(userId: string, branchId: string) {
  useAuthStore.setState({
    user: { id: userId, role: 'doctor' } as any,
    clinic: { id: clinicId } as any,
    activeClinic: { id: clinicId } as any,
    activeMembership: {
      id: `membership-${userId}`,
      clinicId,
      role: 'doctor',
      status: 'ACTIVE',
      joinedAt: '2026-12-09T00:00:00.000Z',
    } as any,
    activeWorkspace: {
      id: `workspace-${userId}`,
      scopeType: 'CLINIC',
      scopeId: clinicId,
      organizationId: 'organization-a',
      branchId,
      name: 'Clinic A',
      roleKey: 'doctor',
      roleLabel: 'Врач',
    } as any,
    permissions: ['patients.read'],
  } as any);
}

function createWrapper(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('useDataQuery mutation identity isolation', () => {
  const previousAuthState = useAuthStore.getState();

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState(previousAuthState, true);
  });

  it('does not restore user A optimistic patient data after user B becomes active', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
        mutations: { retry: false },
      },
    });
    const originalPatient = { id: 'patient-1', clinicId, name: 'Patient A original' };
    const patientVisibleToB = { id: 'patient-1', clinicId, name: 'Patient B scoped result' };
    queryClient.setQueryData(patientQueryKey, [originalPatient]);
    setAuthContext('user-a', 'branch-a');

    let rejectMutation!: (error: Error) => void;
    const upsertPatient = vi.spyOn(api, 'upsertPatient').mockImplementation(() => new Promise((_resolve, reject) => {
      rejectMutation = reject;
    }));
    vi.spyOn(api, 'getPatients').mockResolvedValue([patientVisibleToB] as any);

    const { result, unmount } = renderHook(() => useDataQuery(clinicId), {
      wrapper: createWrapper(queryClient),
    });

    let pendingMutation!: Promise<any>;
    act(() => {
      pendingMutation = result.current.upsertPatient({
        id: originalPatient.id,
        name: 'Patient A optimistic edit',
      });
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(patientQueryKey)).toEqual([{
        ...originalPatient,
        name: 'Patient A optimistic edit',
      }]);
      expect(upsertPatient).toHaveBeenCalledTimes(1);
    });

    act(() => {
      setAuthContext('user-b', 'branch-b');
      // B has loaded the same clinic key under a more restrictive branch scope.
      queryClient.setQueryData(patientQueryKey, [patientVisibleToB]);
    });

    await act(async () => {
      rejectMutation(new Error('request failed after account switch'));
      await expect(pendingMutation).rejects.toThrow('request failed after account switch');
    });

    expect(queryClient.getQueryData(patientQueryKey)).toEqual([patientVisibleToB]);
    unmount();
    queryClient.clear();
  });

  it('preserves omitted patient fields during an optimistic partial update', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity }, mutations: { retry: false } } })
    const originalPatient = { id: 'patient-chart', clinicId, name: 'Patient Original', email: 'patient@example.test', notes: 'Existing note', medicalHistory: { allergies: 'latex' }, teeth: { 26: { status: 'crown' } } }
    const updatedPatient = { ...originalPatient, teeth: { 16: { status: 'caries' } } }
    queryClient.setQueryData(patientQueryKey, [originalPatient])
    setAuthContext('user-a', 'branch-a')
    let resolveMutation!: (value: unknown) => void
    const upsertPatient = vi.spyOn(api, 'upsertPatient').mockImplementation(() => new Promise((resolve) => { resolveMutation = resolve }))
    vi.spyOn(api, 'getPatients').mockResolvedValue([updatedPatient] as any)
    const { result, unmount } = renderHook(() => useDataQuery(clinicId), { wrapper: createWrapper(queryClient) })
    let pendingMutation!: Promise<any>
    act(() => { pendingMutation = result.current.upsertPatient({ id: originalPatient.id, teeth: updatedPatient.teeth as any }) })
    await waitFor(() => {
      expect(upsertPatient).toHaveBeenCalledTimes(1)
      expect(queryClient.getQueryData(patientQueryKey)).toEqual([updatedPatient])
    })
    await act(async () => { resolveMutation({ ok: true }); await pendingMutation })
    unmount()
    queryClient.clear()
  })

  it('still rolls back a failed optimistic mutation for the same authenticated workspace', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
        mutations: { retry: false },
      },
    });
    const originalPatient = { id: 'patient-2', clinicId, name: 'Patient original' };
    queryClient.setQueryData(patientQueryKey, [originalPatient]);
    setAuthContext('user-a', 'branch-a');

    let rejectMutation!: (error: Error) => void;
    vi.spyOn(api, 'upsertPatient').mockImplementation(() => new Promise((_resolve, reject) => {
      rejectMutation = reject;
    }));
    vi.spyOn(api, 'getPatients').mockResolvedValue([originalPatient] as any);

    const { result, unmount } = renderHook(() => useDataQuery(clinicId), {
      wrapper: createWrapper(queryClient),
    });

    let pendingMutation!: Promise<any>;
    act(() => {
      pendingMutation = result.current.upsertPatient({
        id: originalPatient.id,
        name: 'Temporary optimistic edit',
      });
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(patientQueryKey)).toEqual([{
        ...originalPatient,
        name: 'Temporary optimistic edit',
      }]);
    });

    await act(async () => {
      rejectMutation(new Error('same user request failed'));
      await expect(pendingMutation).rejects.toThrow('same user request failed');
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(patientQueryKey)).toEqual([originalPatient]);
    });
    unmount();
    queryClient.clear();
  });
  it.each([
    ['manager', ['patients.read', 'medical.read']],
    ['assistant', ['patients.read', 'medical.read']],
    ['receptionist', ['patients.read', 'medical.read']],
    ['cashier', ['patients.read']],
  ])('does not request clinical visit history for %s even when patient directory is readable', async (role, permissions) => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
        mutations: { retry: false },
      },
    });
    const userId = `restricted-${role}`;
    setAuthContext(userId, 'branch-a');
    const activeWorkspace = useAuthStore.getState().activeWorkspace;
    useAuthStore.setState({
      user: { id: userId, role } as any,
      effectiveRole: role.toUpperCase(),
      activeWorkspace: { ...activeWorkspace, roleKey: role } as any,
      permissions,
    } as any);

    vi.spyOn(api, 'getPatients').mockResolvedValue([] as any);
    vi.spyOn(api, 'getDocuments').mockResolvedValue([] as any);
    const getVisits = vi.spyOn(api, 'getVisits').mockResolvedValue([] as any);

    const { unmount } = renderHook(() => useDataQuery(clinicId), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(api.getPatients).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getVisits).not.toHaveBeenCalled();

    unmount();
    queryClient.clear();
  });

});
