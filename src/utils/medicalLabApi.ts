import { API_URL } from './apiOrigin';
import { getAccessToken } from './api';

const BASE = `${API_URL}/api/lab-orders/medical-laboratory`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAccessToken();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.ok === false) throw new Error(body?.error || `API ${res.status}`);
  return body?.data as T;
}

export type MedicalLabStatus = 'draft' | 'ordered' | 'sample_collected' | 'received' | 'processing' | 'result_ready' | 'verified' | 'cancelled';
export interface MedicalLabOrder { id: string; clinicId?: string | null; patientId?: string | null; treatmentCaseId?: string | null; labId?: string | null; laboratoryBranchId?: string | null; accessionRequired?: boolean; source?: 'CLINIC_REFERRAL' | 'WALK_IN' | 'PUBLIC_ONLINE'; directCustomerName?: string | null; directCustomerPhone?: string | null; privacyNoticeAcceptedAt?: string | null; identityVerifiedAt?: string | null; identityVerifiedByUserId?: string | null; sourceIntakeId?: string | null; orderedByUserId: string; status: MedicalLabStatus; priority: string; notes?: string | null; specimenType?: string | null; collectedAt?: string | null; receivedAt?: string | null; resultReadyAt?: string | null; verifiedAt?: string | null; interpretation?: string | null; metadata?: unknown; createdAt: string; updatedAt?: string | null; }
export interface MedicalLabTest { id: string; orderId: string; testId?: string | null; name: string; priceMinor?: string | number | null; analyteCode?: string | null; result?: string | null; unit?: string | null; referenceRange?: string | null; flag?: string | null; resultText?: string | null; metadata?: unknown; verifiedAt?: string | null; verifiedByUserId?: string | null; }
export interface MedicalLabEvent { id: string; orderId: string; clinicId?: string | null; fromStatus?: string | null; toStatus: string; note?: string | null; actorUserId: string; createdAt: string; }
export interface MedicalLabSpecimen { id: string; orderId: string; labId: string; accessionNumber: string; parentSpecimenId?: string | null; specimenType: string; containerType?: string | null; volume?: string | number | null; volumeUnit?: string | null; status: string; location?: string | null; collectedAt: string; receivedAt?: string | null; createdByUserId: string; receivedByUserId?: string | null; createdAt: string; }
export interface MedicalLabSpecimenEvent { id: string; specimenId: string; orderId: string; labId: string; eventType: string; fromStatus?: string | null; toStatus?: string | null; location?: string | null; note?: string | null; actorUserId: string; createdAt: string; metadata?: unknown; }
export type MedicalLabAssignmentRole = 'validator' | 'doctor';
export interface MedicalLabOrderAssignment {
  id: string;
  assignmentRole: MedicalLabAssignmentRole;
  assigneeUserId: string;
  assignedByUserId: string;
  assignedAt: string;
  note?: string | null;
  assigneeFirstName?: string | null;
  assigneeLastName?: string | null;
}
export interface MedicalLabAssignmentCandidate {
  userId: string;
  firstName?: string | null;
  lastName?: string | null;
  role: MedicalLabAssignmentRole;
}

export interface MedicalLabPayment {
  id: string;
  status: 'pending' | 'paid' | 'expired' | 'failed' | 'refunded' | string;
  amountMinor: string;
  qr?: string | null;
  externalId?: string | null;
  createdAt?: string;
  providerStatus?: string | null;
  providerProvisioning?: { state?: 'CREATING' | 'UNKNOWN' | 'READY' | string; startedAt?: string; completedAt?: string; lastErrorKind?: string; reconciledAt?: string | null } | null;
}

export interface MedicalLabDetail {
  order: MedicalLabOrder;
  payment?: MedicalLabPayment | null;
  assignments?: MedicalLabOrderAssignment[];
  tests: MedicalLabTest[];
  events: MedicalLabEvent[];
  specimens?: MedicalLabSpecimen[];
  specimenEvents?: MedicalLabSpecimenEvent[];
  capabilities?: string[];
  isLaboratoryWorkspace?: boolean;
}

export interface MedicalLabCapabilities {
  laboratoryId: string;
  roles: string[];
  capabilities: string[];
}
export interface MedicalLabFinance {
  scope: { kind: 'organization' | 'branch'; branchId?: string };
  wallet: { id: string; ownerType: 'PARTNER'; ownerId: string; currency: string; balance: string } | null;
  availableBalanceMinor: string | null;
  canRequestPayout: boolean;
  payouts: Array<{ id: string; amount: string; status: 'requested' | 'approved' | 'paid' | 'rejected'; createdAt: string; updatedAt: string }>;
  economics: {
    period: { from: string | null; to: string | null };
    totals: {
      operations: number;
      grossMinor: string;
      commissionMinor: string;
      partnerPayoutMinor: string;
      costMinor: string;
      contributionMarginMinor: string;
      contributionMarginBps: number;
    };
    rows: Array<{
      transactionId: string;
      operationId: string;
      grossMinor: string;
      commissionMinor: string;
      partnerPayoutMinor: string;
      status: string;
      economicsVersion: number;
      payoutId: string | null;
      payoutStatus: string | null;
      payoutAmountMinor: string | null;
    }>;
    discrepancies: number;
  };
}

export const listMedicalLabAssignmentCandidates = (role: MedicalLabAssignmentRole) =>
  request<MedicalLabAssignmentCandidate[]>(`/assignment-candidates?role=${encodeURIComponent(role)}`);
export const assignMedicalLabOrder = (id: string, role: MedicalLabAssignmentRole, assigneeUserId: string, note?: string) =>
  request<MedicalLabOrderAssignment>(`/orders/${encodeURIComponent(id)}/assignments`, {
    method: 'POST',
    body: JSON.stringify({ role, assigneeUserId, note }),
  });
export const revokeMedicalLabOrderAssignment = (id: string, assignmentId: string, note?: string) =>
  request<MedicalLabOrderAssignment>(
    `/orders/${encodeURIComponent(id)}/assignments/${encodeURIComponent(assignmentId)}/revoke`,
    { method: 'POST', body: JSON.stringify({ note }) },
  );

export const getMedicalLabCapabilities = () => request<MedicalLabCapabilities>('/capabilities');
export const getMedicalLabFinance = () => request<MedicalLabFinance>('/finance');
export interface MedicalLabFinanceRefundPayload {
  operationId: string;
  amount: string;
  reason: string;
  externalReference: string;
  idempotencyKey: string;
}
export const getMedicalLabFinanceLedger = (params: { from?: string; to?: string; branchId?: string } = {}) => {
  const query = new URLSearchParams();
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  if (params.branchId) query.set('branchId', params.branchId);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<any>(`/finance/ledger${suffix}`);
};
export const recordMedicalLabFinanceRefund = (payload: MedicalLabFinanceRefundPayload) =>
  request<any>('/finance/refunds', { method: 'POST', body: JSON.stringify(payload) });
export const getMedicalLabFinancePeriodCloses = (branchId?: string) =>
  request<any[]>(`/finance/period-closes${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`);
export const closeMedicalLabFinancePeriod = (payload: { periodStart: string; periodEnd: string; branchId?: string | null }) =>
  request<any>('/finance/period-closes', { method: 'POST', body: JSON.stringify(payload) });


export interface MedicalLabCashRegister {
  scope: { kind: 'organization' | 'branch'; branchId?: string };
  period: { from: string; to: string };
  records: Array<{ id: string; orderId: string | null; provider: string; amountMinor: string; createdAt: string }>;
  reconciliation: {
    expectedPaidMinor: string;
    recordedPaidMinor: string;
    differenceMinor: string;
    settledOperationCount: number;
    paymentCount: number;
    missingPaymentCount: number;
    orphanPaymentCount: number;
    duplicatePaymentLinkCount: number;
    amountMismatchCount: number;
    totalSettledOperations: number;
    complete: boolean;
    totalPaymentRows: number;
    byMethod: Record<'cash' | 'card' | 'other', { count: number; amountMinor: string }>;
  };
}
export const getMedicalLabCashRegister = (params: { from?: string; to?: string } = {}) => {
  const query = new URLSearchParams();
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<MedicalLabCashRegister>(`/cash-register${suffix}`);
};
export const requestMedicalLabPayout = (amount: string, idempotencyKey: string = crypto.randomUUID()) =>
  request<{ id: string; amount: string; status: 'requested' }>(
    '/payouts',
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ amount: amount.trim() }),
    },
  );

export const listMedicalLabOrders = (params: { patientId?: string; caseId?: string; status?: string } = {}) => {
  const q = new URLSearchParams();
  if (params.patientId) q.set('patientId', params.patientId);
  if (params.caseId) q.set('caseId', params.caseId);
  if (params.status) q.set('status', params.status);
  return request<MedicalLabOrder[]>(`/orders${q.toString() ? `?${q}` : ''}`);
};
export const getMedicalLabOrder = (id: string) => request<MedicalLabDetail>(`/orders/${id}`);
export const createMedicalLabOrder = (body: { patientId?: string; treatmentCaseId?: string; clinicBranchId: string; labId: string; partnerConnectionId: string; partnerWorkLocationId: string; partnerServiceMappingId: string; category: string; studyType: string; priority?: string; notes?: string; specimenType?: string; metadata?: unknown }) => request<MedicalLabOrder>('/orders', { method: 'POST', body: JSON.stringify(body) });
export const updateMedicalLabStatus = (id: string, status: MedicalLabStatus, note?: string) => request<MedicalLabOrder>(`/orders/${id}/status`, { method: 'POST', body: JSON.stringify({ status, note }) });
export const saveMedicalLabResults = (id: string, results: Array<Partial<MedicalLabTest> & { id: string }>) => request<MedicalLabOrder>(`/orders/${id}/results`, { method: 'POST', body: JSON.stringify({ results }) });
export const performMedicalLabQualityControl = (id: string, decision: 'passed' | 'failed', note?: string) =>
  request<MedicalLabOrder>(`/orders/${id}/quality-control`, { method: 'POST', body: JSON.stringify({ decision, note }) });
export const verifyMedicalLabOrder = (id: string) => request<MedicalLabOrder>(`/orders/${id}/verify`, { method: 'POST' });
export const saveMedicalLabInterpretation = (id: string, interpretation: string, source: 'human' | 'ai' = 'human') => request<MedicalLabOrder>(`/orders/${id}/interpretation`, { method: 'POST', body: JSON.stringify({ interpretation, source }) });

export const createMedicalLabSpecimen = (id: string, body: { specimenType?: string; containerType?: string; volume?: number; volumeUnit?: string; location?: string; barcode?: string }) =>
  request<MedicalLabSpecimen>('/orders/' + id + '/specimens', { method: 'POST', body: JSON.stringify(body) });
export const scanMedicalLabSpecimen = (id: string, body: { barcode: string; action?: 'received' | 'rejected'; location?: string; note?: string }) =>
  request<{ specimen: MedicalLabSpecimen; order: MedicalLabOrder; orderAdvanced: boolean }>('/orders/' + id + '/specimens/scan', { method: 'POST', body: JSON.stringify(body) });
export const createMedicalLabAliquot = (id: string, specimenId: string, body: { specimenType?: string; containerType?: string; volume?: number; volumeUnit?: string; location?: string; barcode?: string }) =>
  request<MedicalLabSpecimen>('/orders/' + id + '/specimens/' + specimenId + '/aliquots', { method: 'POST', body: JSON.stringify(body) });


export type MedicalLabDirectIntakeStatus = 'pending' | 'contacted' | 'rejected' | 'cancelled' | 'converted';

export interface MedicalLabDirectIntake {
  id: string;
  labId: string;
  branchId: string;
  branchName?: string | null;
  testId: string;
  testNameSnapshot: string;
  priceMinorSnapshot: string | null;
  customerName: string;
  customerPhone: string;
  source: 'WALK_IN' | 'PUBLIC_ONLINE';
  status: MedicalLabDirectIntakeStatus;
  directOrderingEnabled?: boolean;
  prescriptionRequired?: boolean;
  preparationInstructions?: string | null;
  convertedOrderId?: string | null;
  privacyNoticeAcceptedAt: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalLabDirectIntakeCatalog {
  tests: Array<{ id: string; name: string; category: string; priceMinor: string; turnaroundHr: number | null; directOrderingEnabled: boolean; prescriptionRequired: boolean; preparationInstructions: string | null }>;
  branches: Array<{ id: string; name: string; isDefault: boolean }>;
  defaultBranchId: string | null;
  requiresBranchSelection: boolean;
}

export const getMedicalLabDirectIntakeCatalog = () =>
  request<MedicalLabDirectIntakeCatalog>('/direct-intakes/catalog');

export const listMedicalLabDirectIntakes = () =>
  request<MedicalLabDirectIntake[]>('/direct-intakes');

export const createMedicalLabWalkInIntake = (body: {
  customerName: string;
  customerPhone: string;
  testId: string;
  branchId?: string;
  privacyNoticeAccepted: true;
}) => request<MedicalLabDirectIntake>('/direct-intakes/walk-in', {
  method: 'POST',
  body: JSON.stringify(body),
});

export const updateMedicalLabDirectIntakeStatus = (
  id: string,
  status: Exclude<MedicalLabDirectIntakeStatus, 'pending' | 'converted'>,
) => request<{ id: string; status: MedicalLabDirectIntakeStatus }>(
  '/direct-intakes/' + encodeURIComponent(id) + '/status',
  { method: 'POST', body: JSON.stringify({ status }) },
);


export const configureMedicalLabDirectOrderingPolicy = (
  testId: string,
  policy: { directOrderingEnabled: boolean; prescriptionRequired: boolean; preparationInstructions: string },
) => request<{ id: string; directOrderingEnabled: boolean; prescriptionRequired: boolean; preparationInstructions: string | null }>(
  '/direct-intakes/catalog/' + encodeURIComponent(testId) + '/direct-ordering',
  { method: 'PATCH', body: JSON.stringify(policy) },
);

export const convertMedicalLabDirectIntake = (
  id: string,
  body: { specimenType: string; identityVerified: true; preparationConfirmed: boolean },
) => request<MedicalLabOrder>(
  '/direct-intakes/' + encodeURIComponent(id) + '/convert-to-order',
  { method: 'POST', body: JSON.stringify(body) },
);

