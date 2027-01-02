import { API_URL } from './apiOrigin';
import { getAccessToken } from './api';

const BASE = `${API_URL}/api/lab-orders/platform`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAccessToken();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.ok === false) throw new Error(body?.error || `API ${res.status}`);
  return body?.data as T;
}

export interface DentalLabShipment {
  id: string;
  labOrderId: string;
  laboratoryId: string;
  method: 'COURIER' | 'PICKUP';
  carrier?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  status: 'dispatched' | 'ready_for_pickup' | 'delivered';
  dispatchedAt: string;
  deliveredAt?: string | null;
  proofUrl?: string | null;
  recipientName?: string | null;
  deliveryNote?: string | null;
}

export interface DentalLabInvoice {
  id: string;
  invoiceNumber: string;
  amountMinor: string;
  refundedMinor: string;
  currency: 'KZT' | string;
  status: 'issued' | 'paid' | 'partially_refunded' | 'refunded' | 'void' | string;
  issuedAt: string;
  paidAt?: string | null;
  paymentId?: string | null;
}

export interface LabPlatformOrder {
  id: string;
  clinicId: string;
  clinicName: string;
  patientId?: string | null;
  patientName: string;
  doctorId?: string | null;
  type: string;
  material: string;
  toothNumber: string | number;
  shade: string;
  notes: string;
  deadline?: string | null;
  price?: number | null;
  status: string;
  technicianId?: string | null;
  remakeOfId?: string | null;
  appointmentId?: string | null;
  serviceId?: string | null;
  serviceName?: string | null;
  servicePriceSnapshot?: number | null;
  createdAt: string;
  updatedAt: string;
  qualityControl?: { checks: Record<string, boolean>; passed: boolean; note: string | null; checkedByUserId: string; checkedAt: string } | null;
  remakeRequest?: { id: string; status: 'requested' | 'accepted' | 'rejected'; reason: string; requestedByUserId: string; requestedAt: string; laboratoryId: string; decidedByUserId?: string; decidedAt?: string; responseNote?: string | null } | null;
  payment?: { paymentId: string; status: 'paid'; amountMinor: string; paidAt: string } | null;
  invoice?: DentalLabInvoice | null;
  shipment?: DentalLabShipment | null;
  clinicAcceptance?: { status: 'accepted'; acceptedAt: string; shipmentId: string; remakeRequestId?: string | null; note?: string | null } | null;
  clinicAcceptanceHistory?: Array<{ status: 'accepted'; acceptedAt: string; shipmentId: string; remakeRequestId?: string | null; note?: string | null }>;
}

export interface LabPlatformDashboard {
  lab: { id: string; name: string; city?: string | null; address?: string | null; phone?: string | null; email?: string | null };
  membershipRole: string;
  totals: { all: number; active: number; dueSoon: number; overdue: number };
  byStatus: Record<string, number>;
  priority: LabPlatformOrder[];
}

export interface AvailableDentalLab {
  id: string;
  name: string;
  city?: string | null;
  address?: string | null;
  phone?: string | null;
  rating?: number | null;
}
export const getAvailableDentalLabs = () => request<AvailableDentalLab[]>('/available-laboratories');
export const getLabPlatformDashboard = () => request<LabPlatformDashboard>('/dashboard');
export interface LabPlatformPayout {
  id: string;
  amount: string;
  status: 'requested' | 'approved' | 'paid' | 'rejected';
  createdAt: string;
  updatedAt: string;
}
export interface LabPlatformFinance {
  scope: { kind: 'organization' | 'branch'; branchId: string | null };
  wallet: { id: string; ownerType: 'PARTNER'; ownerId: string; currency: string; balance: string } | null;
  availableBalanceMinor: string | null;
  canRequestPayout: boolean;
  payouts: LabPlatformPayout[];
  directOrderCashRegister: {
    expectedPaidMinor: string;
    recordedPaidMinor: string;
    differenceMinor: string;
    paidOrderCount: number;
    paymentCount: number;
    missingPaymentCount: number;
    orphanPaymentCount: number;
    duplicateReferenceCount: number;
    amountMismatchCount: number;
    complete: boolean;
    totalPaidOrders: number;
    totalPaymentRows: number;
    byMethod: Record<'cash' | 'card' | 'other', { count: number; amountMinor: string }>;
    records: Array<{ id: string; orderId: string | null; method: string; amountMinor: string; createdAt: string }>;
  };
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
export const getLabPlatformFinance = () => request<LabPlatformFinance>('/finance');
export interface DentalLabFinanceRefundPayload {
  operationId: string;
  amount: string;
  reason: string;
  externalReference: string;
  idempotencyKey: string;
}
export const getLabPlatformFinanceLedger = (params: { from?: string; to?: string; branchId?: string } = {}) => {
  const query = new URLSearchParams();
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  if (params.branchId) query.set('branchId', params.branchId);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<any>(`/finance/ledger${suffix}`);
};
export const recordLabPlatformFinanceRefund = (payload: DentalLabFinanceRefundPayload) =>
  request<any>('/finance/refunds', { method: 'POST', body: JSON.stringify(payload) });
export const getLabPlatformFinancePeriodCloses = (branchId?: string) =>
  request<any[]>(`/finance/period-closes${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`);
export const closeLabPlatformFinancePeriod = (payload: { periodStart: string; periodEnd: string; branchId?: string | null }) =>
  request<any>('/finance/period-closes', { method: 'POST', body: JSON.stringify(payload) });

export const requestLabPlatformPayout = (amount: string, idempotencyKey: string = crypto.randomUUID()) =>
  request<LabPlatformPayout>('/payouts', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ amount: amount.trim() }) });
export const getLabPlatformOrders = (status?: string) => request<LabPlatformOrder[]>(status ? `/orders?status=${encodeURIComponent(status)}` : '/orders');
export interface LabPlatformLifecycleEvent {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  note?: string | null;
  actorUserId: string;
  createdAt: string;
}
export interface LabPlatformShipmentEvent {
  id: string;
  shipmentId: string;
  eventType: string;
  fromStatus?: string | null;
  toStatus: string;
  note?: string | null;
  actorUserId: string;
  createdAt: string;
}
export interface LabPlatformOrderLifecycle {
  order: LabPlatformOrder;
  events: LabPlatformLifecycleEvent[];
  shipments: DentalLabShipment[];
  shipmentEvents: LabPlatformShipmentEvent[];
}
export const getLabPlatformOrderLifecycle = (id: string) =>
  request<LabPlatformOrderLifecycle>(`/orders/${encodeURIComponent(id)}/lifecycle`);
export const issueLabPlatformInvoice = (id: string, notes?: string) =>
  request<DentalLabInvoice>(`/orders/${encodeURIComponent(id)}/invoice`, { method: 'POST', body: JSON.stringify({ notes }) });
export const updateLabPlatformOrderStatus = (id: string, status: string) => request<LabPlatformOrder>(`/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
export const assignLabTechnician = (id: string, technicianId: string | null) => request<LabPlatformOrder>(`/orders/${id}/technician`, { method: 'PATCH', body: JSON.stringify({ technicianId }) });
export const updateLabPlatformQualityControl = (id: string, checks: Record<string, boolean>, note?: string) => request<LabPlatformOrder>(`/orders/${id}/qc`, { method: 'PATCH', body: JSON.stringify({ checks, note }) });
export const updateLabPlatformRemakeRequest = (id: string, decision: 'accept' | 'reject', note?: string) => request<LabPlatformOrder>(`/orders/${id}/remake-request`, { method: 'PATCH', body: JSON.stringify({ decision, note }) });
export const createLabPlatformShipment = (id: string, body: { method: 'COURIER' | 'PICKUP'; carrier?: string; trackingNumber?: string; trackingUrl?: string; note?: string }) =>
  request<{ shipment: DentalLabShipment; order: LabPlatformOrder; idempotent?: boolean }>(`/orders/${id}/shipment`, { method: 'POST', body: JSON.stringify(body) });
export const confirmLabPlatformDelivery = (id: string, body: { proofUrl: string; recipientName: string; note?: string }) =>
  request<{ order: LabPlatformOrder; shipment: DentalLabShipment; idempotent?: boolean }>(`/orders/${id}/shipment/delivery-confirmation`, { method: 'POST', body: JSON.stringify(body) });
export const getLabPlatformTeam = () => request<Array<{ id: string; role?: string; firstName: string; lastName: string; email: string; avatar?: string | null }>>('/team');
export const assignClinicLabOrder = (
  orderId: string,
  laboratoryId: string,
  serviceId: string | undefined,
  assignment: { partnerConnectionId: string; partnerWorkLocationId: string; partnerServiceMappingId: string },
) => request<LabPlatformOrder>('/assign', {
  method: 'POST',
  body: JSON.stringify({ orderId, laboratoryId, ...(serviceId ? { serviceId } : {}), ...assignment }),
});

export interface DentalLabService {
  id: string; labId: string; code: string; name: string; category: string;
  description?: string | null; material?: string | null; defaultPrice: number;
  turnaroundDays: number; active: boolean; createdAt: string; updatedAt: string;
}
export interface AvailableDentalLabService {
  id: string; code: string; name: string; category: string;
  description?: string | null; material?: string | null; defaultPrice: number; turnaroundDays: number;
}
export const getDentalLabServices = () => request<DentalLabService[]>('/services');
export const createDentalLabService = (body: { code: string; name: string; category: string; description?: string; material?: string; defaultPrice: number; turnaroundDays: number }) =>
  request<DentalLabService>('/services', { method: 'POST', body: JSON.stringify(body) });
export const updateDentalLabService = (id: string, body: Partial<Pick<DentalLabService, 'code' | 'name' | 'category' | 'description' | 'material' | 'defaultPrice' | 'turnaroundDays' | 'active'>>) =>
  request<DentalLabService>(`/services/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
export const getAvailableDentalLabServices = (labId: string) =>
  request<AvailableDentalLabService[]>(`/available-laboratories/${encodeURIComponent(labId)}/services`);

export interface DentalLabMaterialLot {
  id: string;
  lotNumber: string;
  supplierName?: string | null;
  supplierLotNumber?: string | null;
  remainingQuantityMilli: string;
  receivedQuantityMilli: string;
  unitCostMinor?: string;
  currency?: string;
  receivedAt: string;
  expiresAt?: string | null;
  expired: boolean;
}
export interface DentalLabMaterial {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: 'g' | 'ml' | 'pcs' | string;
  minimumStockMilli: string;
  availableStockMilli: string;
  active: boolean;
  lots: DentalLabMaterialLot[];
  createdAt: string;
  updatedAt: string;
}
export interface DentalLabCaseMaterial {
  id: string;
  material: { code?: string; name: string; unit: string };
  lot: { lotNumber: string; supplierName?: string | null; expiresAt?: string | null };
  quantityMilli: string;
  unitCostMinorSnapshot?: string;
  totalCostMinorSnapshot?: string;
  consumedByUserId: string;
  consumedAt: string;
  note?: string | null;
  reversedAt?: string | null;
  reversedByUserId?: string | null;
  reversalReason?: string | null;
}
export const getDentalLabMaterials = () => request<DentalLabMaterial[]>('/materials');
export const createDentalLabMaterial = (body: {
  code: string; name: string; category: string; unit: 'g' | 'ml' | 'pcs'; minimumStock?: string;
}) => request<DentalLabMaterial>('/materials', { method: 'POST', body: JSON.stringify(body) });
export const receiveDentalLabMaterialLot = (materialId: string, body: {
  lotNumber: string; quantity: string; unitCost: string; supplierName?: string;
  supplierLotNumber?: string; expiresAt?: string; note?: string;
}) => request<DentalLabMaterialLot>(`/materials/${encodeURIComponent(materialId)}/lots`, { method: 'POST', body: JSON.stringify(body) });
export const getDentalLabOrderMaterialConsumptions = (orderId: string) =>
  request<DentalLabCaseMaterial[]>(`/orders/${encodeURIComponent(orderId)}/material-consumptions`);
export const consumeDentalLabOrderMaterial = (orderId: string, body: {
  materialId: string; lotId: string; quantity: string; idempotencyKey: string; note?: string;
}) => request<DentalLabCaseMaterial>(`/orders/${encodeURIComponent(orderId)}/material-consumptions`, { method: 'POST', body: JSON.stringify(body) });
export const reverseDentalLabOrderMaterialConsumption = (orderId: string, consumptionId: string, reason: string) =>
  request<DentalLabCaseMaterial>(`/orders/${encodeURIComponent(orderId)}/material-consumptions/${encodeURIComponent(consumptionId)}/reversal`, { method: 'POST', body: JSON.stringify({ reason }) });


export interface DentalLabInquiry {
  id: string;
  labId: string;
  branchId: string | null;
  branchName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  source: 'DIRECT_B2B' | string;
  practiceName: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string | null;
  doctorName: string | null;
  requestedMaterial: string | null;
  quantity: number;
  requestedDueDate: string | null;
  specification: string;
  status: 'new' | 'contacted' | 'quoted' | 'declined' | string;
  quotedAmountMinor: string | null;
  quotedTurnaroundDays: number | null;
  quoteNote: string | null;
  privacyNoticeAcceptedAt: string;
  createdAt: string;
  updatedAt: string;
}
export const getLabPlatformInquiries = () => request<DentalLabInquiry[]>('/inquiries');
export const updateLabPlatformInquiry = (
  id: string,
  body: {
    status: 'contacted' | 'quoted' | 'declined';
    quotedAmountTenge?: string;
    quotedTurnaroundDays?: number;
    quoteNote?: string;
  },
) => request<Pick<DentalLabInquiry, 'id' | 'status' | 'quotedAmountMinor' | 'quotedTurnaroundDays' | 'quoteNote' | 'updatedAt'>>(
  '/inquiries/' + encodeURIComponent(id),
  { method: 'PATCH', body: JSON.stringify(body) },
);

export type DentalLabDirectOrderStatus = 'accepted' | 'in_progress' | 'qc' | 'ready' | 'remake' | 'delayed' | 'cancelled' | 'completed';
export interface DentalLabDirectOrderEvent {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  actorType: string;
  note: string | null;
  createdAt: string;
}
export interface DentalLabDirectOrder {
  id: string;
  inquiryId: string;
  source: 'DIRECT_B2B';
  practiceName: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  doctorName: string | null;
  serviceId: string | null;
  serviceName: string | null;
  requestedMaterial: string | null;
  quantity: number;
  requestedDueDate: string | null;
  specification: string;
  acceptedAmountMinor: string | null;
  canViewCommercials: boolean;
  quotedTurnaroundDays: number;
  quoteNote: string | null;
  status: DentalLabDirectOrderStatus;
  paymentStatus: 'unpaid' | 'pending' | 'paid' | 'partially_refunded' | 'refunded' | null;
  canViewFinancials: boolean;
  paymentMethod: string | null;
  paymentAmountMinor: string | null;
  paymentAt: string | null;
  branchId: string | null;
  branchName: string | null;
  assignedTechnicianId: string | null;
  acceptedAt: string;
  targetCompletionAt: string | null;
  completedAt: string | null;
  allowedTransitions: DentalLabDirectOrderStatus[];
  events: DentalLabDirectOrderEvent[];
}
export const getLabPlatformDirectOrders = () => request<DentalLabDirectOrder[]>('/direct-orders');
export const updateLabPlatformDirectOrderStatus = (id: string, status: DentalLabDirectOrderStatus, note?: string) =>
  request<Pick<DentalLabDirectOrder, 'id' | 'status' | 'completedAt'>>(
    '/direct-orders/' + encodeURIComponent(id) + '/status',
    { method: 'PATCH', body: JSON.stringify({ status, ...(note ? { note } : {}) }) },
  );
export const recordLabPlatformDirectOrderPayment = (id: string, paymentMethod: 'cash' | 'card' | 'other') =>
  request<{ id: string; paymentStatus: 'paid'; payment: { id: string; provider: string; amountMinor: string; createdAt: string } }>(
    '/direct-orders/' + encodeURIComponent(id) + '/collect-payment',
    { method: 'POST', body: JSON.stringify({ paymentMethod }) },
  );
export const assignLabPlatformDirectOrderTechnician = (id: string, technicianId: string | null) =>
  request<{ id: string; assignedTechnicianId: string | null }>(
    '/direct-orders/' + encodeURIComponent(id) + '/technician',
    { method: 'PATCH', body: JSON.stringify({ technicianId }) },
  );
