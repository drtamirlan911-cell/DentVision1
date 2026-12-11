import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as api from '@/utils/api';
import { queryKeys } from './keys';
import { canReadClinicalPatientChart } from '@/lib/patient-access';
import { useAuth, useAuthStore } from '@/store/auth.store';
import type {
  Patient,
  Appointment,
  Receipt,
  LabOrder,
  Expense,
  InventoryItem,
  User,
  Subscription,
  Photo,
  Promotion,
  Booking,
  MedicalCard,
  Visit,
  Document,
  WaitingListItem,
} from '../types';

interface UseDataQueryReturn {
  patients: Patient[];
  appointments: Appointment[];
  receipts: Receipt[];
  labOrders: LabOrder[];
  expenses: Expense[];
  inventory: InventoryItem[];
  doctors: User[];
  transactions: Receipt[];
  treatments: any[];
  users: User[];
  subscriptions: Subscription[];
  photos: Photo[];
  promotions: Promotion[];
  bookings: Booking[];
  medicalCards: MedicalCard[];
  visits: Visit[];
  documents: Document[];
  waitingList: WaitingListItem[];
  /** True while core CRM lists (patients/appointments) are first-loading. */
  isLoading: boolean;
  /** True if any core CRM query failed. */
  isError: boolean;
  /** Re-fetch core CRM collections after an error. */
  refetchCore: () => void;
  upsertPatient: (data: Partial<Patient>) => Promise<any>;
  deletePatient: (id: string) => Promise<void>;
  upsertAppointment: (data: Partial<Appointment>) => Promise<any>;
  deleteAppointment: (id: string) => Promise<void>;
  upsertReceipt: (data: Partial<Receipt>) => Promise<any>;
  upsertTransaction: (data: Partial<Receipt>) => Promise<any>;
  upsertLabOrder: (data: Partial<LabOrder>) => Promise<any>;
  upsertExpense: (data: Partial<Expense>) => Promise<any>;
  upsertInventoryItem: (data: Partial<InventoryItem>) => Promise<any>;
  addTreatment: (treatment: any) => Promise<any>;
  upsertUser: (data: Partial<User>) => Promise<any>;
  upsertSubscription: (data: Partial<Subscription>) => Promise<any>;
  uploadPhoto: (data: Partial<Photo>) => Promise<any>;
  deletePhoto: (id: string) => Promise<void>;
  upsertPromotion: (data: Partial<Promotion>) => Promise<any>;
  deletePromotion: (id: string) => Promise<void>;
  upsertBooking: (data: Partial<Booking>) => Promise<any>;
  upsertMedicalCard: (data: Partial<MedicalCard>) => Promise<any>;
  upsertVisit: (data: Partial<Visit>) => Promise<any>;
  upsertDocument: (data: Partial<Document>) => Promise<any>;
  deleteDocument: (id: string) => Promise<void>;
  upsertWaitingListItem: (data: Partial<WaitingListItem>) => Promise<any>;
  deleteWaitingListItem: (id: string) => Promise<void>;
}

export function useDataQuery(clinicId?: string | null): UseDataQueryReturn {
  const safeClinicId = clinicId || '';
  const queryClient = useQueryClient();
  const enabled = !!clinicId;

  // Mutations must not write optimistic data or invalidate shared query keys
  // after the authenticated user or active workspace has changed.
  const captureMutationIdentity = () => {
    const auth = useAuthStore.getState();
    const workspace = auth.activeWorkspace;
    return JSON.stringify([
      auth.user?.id ?? null,
      auth.activeMembership?.id ?? null,
      workspace?.id ?? null,
      workspace?.scopeType ?? null,
      workspace?.scopeId ?? null,
      workspace?.organizationId ?? null,
      workspace?.branchId ?? null,
      auth.activeClinic?.id ?? auth.clinic?.id ?? null,
      safeClinicId,
    ]);
  };
  const isMutationIdentityCurrent = (identity?: string) =>
    typeof identity === 'string' && identity === captureMutationIdentity();

  // Invoice history is available to billing managers (including cashiers);
  // expenses and clinic-wide reports remain behind the finance capability.
  const { roleInfo, permissions, role, effectiveRole, user } = useAuth();
  const granted = new Set(permissions || []);
  const can = (...keys: string[]) => granted.has('*') || keys.some((key) => granted.has(key));
  const canPatients = can('patients.read', 'patient.read');
  const canAppointments = can('appointments.read', 'appointment.read');
  const canLab = can('lab.read', 'lab.write');
  const canInventory = can('inventory.read', 'inventory.write');
  const canPromotions = can('shop.manage', 'shop.write', 'shop.delete');
  const activeClinicalRole = String(effectiveRole || role || user?.role || '').toUpperCase();
  // /api/medical/visits is a clinical-chart read. Directory read alone (or
  // medical.read for an assistant role explicitly excluded by the chart policy)
  // must not start this shared query from Patients/Schedule workspaces.
  const canVisits = canReadClinicalPatientChart(permissions || [], activeClinicalRole, (permissions || []).length > 0);
  const canDocuments = can('patient.read', 'patients.read');
  const canBookings = can('appointment.read', 'appointments.read');
  const canWaitingList = can('appointment.read', 'appointments.read');
  const canStaff = can('staff.read', 'staff.write', 'staff.manage');
  const canFinance = Boolean(roleInfo?.canManageFinance);
  // Cashiers can read invoices needed at their till through billing.manage,
  // but this does not grant the accountant's clinic-wide finance view.
  const canReadReceipts = canFinance || can('billing.manage', 'finance.manage');

  // ─── Queries ───
  const patientsQ = useQuery({
    queryKey: [...queryKeys.patients, safeClinicId],
    queryFn: () => api.getPatients(safeClinicId),
    enabled: enabled && canPatients,
  });

  const appointmentsQ = useQuery({
    queryKey: [...queryKeys.appointments, safeClinicId],
    queryFn: () => api.getAppointments(safeClinicId),
    enabled: enabled && canAppointments,
  });

  const receiptsQ = useQuery({
    queryKey: [...queryKeys.receipts, safeClinicId],
    queryFn: () => api.getReceipts(safeClinicId),
    enabled: enabled && canReadReceipts,
  });

  const labOrdersQ = useQuery({
    queryKey: [...queryKeys.labOrders, safeClinicId],
    queryFn: () => api.getLabOrders(safeClinicId),
    enabled: enabled && canLab,
  });

  const expensesQ = useQuery({
    queryKey: [...queryKeys.expenses, safeClinicId],
    queryFn: () => api.getExpenses(safeClinicId),
    enabled: enabled && canFinance,
  });

  const inventoryQ = useQuery({
    queryKey: [...queryKeys.inventory, safeClinicId],
    queryFn: () => api.getInventory(safeClinicId),
    enabled: enabled && canInventory,
  });

  const promotionsQ = useQuery({
    queryKey: [...queryKeys.promotions, safeClinicId],
    queryFn: () => api.getPromotions(safeClinicId),
    enabled: enabled && canPromotions,
  });

  const bookingsQ = useQuery({
    queryKey: [...queryKeys.bookings, safeClinicId],
    queryFn: () => api.getBookings(safeClinicId),
    enabled: enabled && canBookings,
  });

  const visitsQ = useQuery({
    queryKey: queryKeys.visits(''),
    queryFn: () => api.getVisits(safeClinicId, ''),
    enabled: enabled && canVisits,
  });

  const documentsQ = useQuery({
    queryKey: [...queryKeys.documents, safeClinicId],
    queryFn: () => api.getDocuments(safeClinicId, ''),
    enabled: enabled && canDocuments,
  });

  const waitingListQ = useQuery({
    queryKey: [...queryKeys.waitingList, safeClinicId],
    queryFn: () => api.getWaitingList(safeClinicId),
    enabled: enabled && canWaitingList,
  });

  const staffQ = useQuery({
    queryKey: [...queryKeys.users, safeClinicId],
    queryFn: () => api.getClinicStaff(safeClinicId),
    enabled: enabled && canStaff,
  });

  // ─── Optimistic Mutations: Patients ───
  const upsertPatientM = useMutation({
    mutationFn: (data: Partial<Patient>) => api.upsertPatient({ ...data, clinicId: safeClinicId }),
    onMutate: async (data) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.patients, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Patient[]>([...queryKeys.patients, safeClinicId]);
      queryClient.setQueryData<Patient[]>([...queryKeys.patients, safeClinicId], (old) => {
        const list = old || [];
        const idx = list.findIndex((p) => p.id === data.id);
        const record = { ...(idx >= 0 ? list[idx] : {}), ...data, clinicId: safeClinicId } as Patient;
        if (idx >= 0) { const next = [...list]; next[idx] = record; return next; }
        return [...list, record];
      });
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.patients, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.patients, safeClinicId] });
    },
  });

  const deletePatientM = useMutation({
    mutationFn: (id: string) => api.deletePatient(id),
    onMutate: async (id) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.patients, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Patient[]>([...queryKeys.patients, safeClinicId]);
      queryClient.setQueryData<Patient[]>([...queryKeys.patients, safeClinicId], (old) => (old || []).filter((p) => p.id !== id));
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.patients, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.patients, safeClinicId] });
    },
  });

  // ─── Optimistic Mutations: Appointments ───
  const upsertAppointmentM = useMutation({
    mutationFn: (data: Partial<Appointment>) => api.upsertAppointment({ ...data, clinicId: safeClinicId }),
    onMutate: async (data) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.appointments, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Appointment[]>([...queryKeys.appointments, safeClinicId]);
      queryClient.setQueryData<Appointment[]>([...queryKeys.appointments, safeClinicId], (old) => {
        const list = old || [];
        const idx = list.findIndex((a) => a.id === data.id);
        const record = { ...data, clinicId: safeClinicId } as Appointment;
        if (idx >= 0) { const next = [...list]; next[idx] = record; return next; }
        return [...list, record];
      });
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.appointments, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, safeClinicId] });
    },
  });

  const deleteAppointmentM = useMutation({
    mutationFn: (id: string) => api.deleteAppointment(id),
    onMutate: async (id) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.appointments, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Appointment[]>([...queryKeys.appointments, safeClinicId]);
      queryClient.setQueryData<Appointment[]>([...queryKeys.appointments, safeClinicId], (old) => (old || []).filter((a) => a.id !== id));
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.appointments, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.appointments, safeClinicId] });
    },
  });

  // ─── Optimistic Mutations: Receipts ───
  const upsertReceiptM = useMutation({
    mutationFn: (data: Partial<Receipt>) => api.upsertReceipt({ ...data, clinicId: safeClinicId }),
    onMutate: async (data) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.receipts, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Receipt[]>([...queryKeys.receipts, safeClinicId]);
      queryClient.setQueryData<Receipt[]>([...queryKeys.receipts, safeClinicId], (old) => {
        const list = old || [];
        const idx = list.findIndex((r) => r.id === data.id);
        const record = { ...data, clinicId: safeClinicId } as Receipt;
        if (idx >= 0) { const next = [...list]; next[idx] = record; return next; }
        return [...list, record];
      });
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.receipts, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.receipts, safeClinicId] });
    },
  });

  // ─── Optimistic Mutations: Documents ───
  const upsertDocumentM = useMutation({
    mutationFn: (data: Partial<Document>) => api.upsertDocument({ ...data, clinicId: safeClinicId }),
    onMutate: async (data) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.documents, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Document[]>([...queryKeys.documents, safeClinicId]);
      queryClient.setQueryData<Document[]>([...queryKeys.documents, safeClinicId], (old) => {
        const list = old || [];
        const idx = list.findIndex((d) => d.id === data.id);
        const record = { ...data, clinicId: safeClinicId } as Document;
        if (idx >= 0) { const next = [...list]; next[idx] = record; return next; }
        return [...list, record];
      });
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.documents, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.documents, safeClinicId] });
    },
  });

  const deleteDocumentM = useMutation({
    mutationFn: (id: string) => api.deleteDocument(id),
    onMutate: async (id) => {
      const identity = captureMutationIdentity();
      await queryClient.cancelQueries({ queryKey: [...queryKeys.documents, safeClinicId] });
      if (!isMutationIdentityCurrent(identity)) return { prev: undefined, identity };
      const prev = queryClient.getQueryData<Document[]>([...queryKeys.documents, safeClinicId]);
      queryClient.setQueryData<Document[]>([...queryKeys.documents, safeClinicId], (old) => (old || []).filter((d) => d.id !== id));
      return { prev, identity };
    },
    onError: (_err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      if (ctx?.prev) queryClient.setQueryData([...queryKeys.documents, safeClinicId], ctx.prev);
    },
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.documents, safeClinicId] });
    },
  });

  // ─── Standard Mutations (no optimistic update needed — stub APIs) ───
  const upsertLabOrderM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<LabOrder>) => api.upsertLabOrder({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.labOrders, safeClinicId] });
    },
  });

  const upsertExpenseM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<Expense>) => api.upsertExpense({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.expenses, safeClinicId] });
    },
  });

  const upsertInventoryItemM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<InventoryItem>) => api.upsertInventoryItem({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.inventory, safeClinicId] });
    },
  });

  const upsertPromotionM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<Promotion>) => api.upsertPromotion({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.promotions, safeClinicId] });
    },
  });

  const deletePromotionM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (id: string) => api.deletePromotion(id),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.promotions, safeClinicId] });
    },
  });

  const upsertBookingM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<Booking>) => api.upsertBooking({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: [...queryKeys.bookings, safeClinicId] });
    },
  });

  const upsertMedicalCardM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<MedicalCard>) => api.upsertMedicalCard({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      queryClient.invalidateQueries({ queryKey: queryKeys.visits('') });
      queryClient.invalidateQueries({ queryKey: [...queryKeys.documents, safeClinicId] });
      queryClient.invalidateQueries({ queryKey: [...queryKeys.patients, safeClinicId] });
    },
  });

  const upsertVisitM = useMutation({
    onMutate: () => ({ identity: captureMutationIdentity() }),
    mutationFn: (data: Partial<Visit>) => api.upsertVisit({ ...data, clinicId: safeClinicId }),
    onSettled: (_data, _err, _vars, ctx) => {
      if (!isMutationIdentityCurrent(ctx?.identity)) return;
      return queryClient.invalidateQueries({ queryKey: queryKeys.visits('') });
    },
  });

  // ─── Derived Data ───
  const patients = (patientsQ.data as Patient[]) || [];
  const appointments = (appointmentsQ.data as Appointment[]) || [];
  const receipts = (receiptsQ.data as Receipt[]) || [];
  const labOrders = (labOrdersQ.data as LabOrder[]) || [];
  const expenses = (expensesQ.data as Expense[]) || [];
  const inventory = (inventoryQ.data as InventoryItem[]) || [];
  const promotions = (promotionsQ.data as Promotion[]) || [];
  const bookings = (bookingsQ.data as Booking[]) || [];
  const rawVisits = (visitsQ.data as Visit[]) || [];
  const documents = (documentsQ.data as Document[]) || [];
  const waitingList = (waitingListQ.data as WaitingListItem[]) || [];
  // Clinic team roster (real ClinicMember records via /api/clinics/:id).
  // "doctors" historically means "assignable staff" across Schedule/Cashier,
  // so it intentionally includes every role, not just DOCTOR.
  const users = ((staffQ.data as import('../utils/api').ClinicStaffMember[]) || []) as unknown as User[];
  const doctors = users;
  const subscriptions: Subscription[] = [];
  const photos: Photo[] = [];
  const treatments: any[] = [];
  // Structured medical-card fields live on Patient.medicalHistory (no
  // dedicated table on the deployed schema) — derive the list from patients
  // instead of a disconnected stub so MedicalCard.tsx can actually load data.
  const medicalCards: MedicalCard[] = patients
    .filter((p: any) => p.medicalHistory && typeof p.medicalHistory === 'object')
    .map((p: any) => ({ id: p.id, patientId: p.id, clinicId: p.clinicId, ...p.medicalHistory }));

  // Enrich visits with display names — the backend Visit model has no
  // patient/doctor join, so Visits.tsx/MedicalCard.tsx would otherwise
  // always show "—" for patient and doctor.
  const visits = rawVisits.map((v: any) => {
    const patient = patients.find((p: any) => p.id === (v.patientId || v.patient_id));
    const doctor = users.find((d: any) => d.id === (v.doctorId || v.doctor_id));
    return { ...v, patient_name: patient?.name, doctor_name: doctor?.name };
  });

  return {
    patients, appointments, receipts, labOrders, expenses, inventory, doctors,
    transactions: receipts, treatments, users, subscriptions, photos,
    promotions, bookings, medicalCards, visits, documents, waitingList,
    isLoading: enabled && (patientsQ.isLoading || appointmentsQ.isLoading),
    isError: Boolean(patientsQ.isError || appointmentsQ.isError),
    refetchCore: () => {
      void patientsQ.refetch();
      void appointmentsQ.refetch();
    },
    upsertPatient: (data) => upsertPatientM.mutateAsync(data),
    deletePatient: (id) => deletePatientM.mutateAsync(id),
    upsertAppointment: (data) => upsertAppointmentM.mutateAsync(data),
    deleteAppointment: (id) => deleteAppointmentM.mutateAsync(id),
    upsertReceipt: (data) => upsertReceiptM.mutateAsync(data),
    upsertTransaction: (data) => upsertReceiptM.mutateAsync(data),
    upsertLabOrder: (data) => upsertLabOrderM.mutateAsync(data),
    upsertExpense: (data) => upsertExpenseM.mutateAsync(data),
    upsertInventoryItem: (data) => upsertInventoryItemM.mutateAsync(data),
    addTreatment: (data) => upsertMedicalCardM.mutateAsync(data),
    upsertUser: (data) => Promise.resolve(data),
    upsertSubscription: (data) => Promise.resolve(data),
    uploadPhoto: (data) => Promise.resolve(data),
    deletePhoto: (id) => Promise.resolve(),
    upsertPromotion: (data) => upsertPromotionM.mutateAsync(data),
    deletePromotion: (id) => deletePromotionM.mutateAsync(id),
    upsertBooking: (data) => upsertBookingM.mutateAsync(data),
    upsertMedicalCard: (data) => upsertMedicalCardM.mutateAsync(data),
    upsertVisit: (data) => upsertVisitM.mutateAsync(data),
    upsertDocument: (data) => upsertDocumentM.mutateAsync(data),
    deleteDocument: (id) => deleteDocumentM.mutateAsync(id),
    upsertWaitingListItem: (data) => {
      const identity = captureMutationIdentity();
      return api.upsertWaitingListItem({ ...data, clinicId: safeClinicId }).then((r) => {
        if (isMutationIdentityCurrent(identity)) {
          void queryClient.invalidateQueries({ queryKey: [...queryKeys.waitingList, safeClinicId] });
        }
        return r;
      });
    },
    deleteWaitingListItem: (id) => {
      const identity = captureMutationIdentity();
      return api.deleteWaitingListItem(id).then(() => {
        if (isMutationIdentityCurrent(identity)) {
          void queryClient.invalidateQueries({ queryKey: [...queryKeys.waitingList, safeClinicId] });
        }
      });
    },
  };
}
