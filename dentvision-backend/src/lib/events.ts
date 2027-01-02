// ─────────────────────────────────────────────────────────────────────────────
// Event Bus (Phase 0) — in-process, typed domain events.
// ─────────────────────────────────────────────────────────────────────────────
import { EventEmitter } from 'node:events';

export type GrowthEventName =
  | 'USER_SIGNED_UP' | 'PROFILE_COMPLETED' | 'ORGANIZATION_CREATED' | 'CLINIC_CREATED'
  | 'FIRST_PATIENT_CREATED' | 'FIRST_CASE_CREATED' | 'FIRST_AI_ACTION' | 'FIRST_TREATMENT_PLAN_CREATED'
  | 'FIRST_APPOINTMENT_CREATED' | 'FIRST_DIAGNOSTIC_ORDER' | 'FIRST_LAB_ORDER' | 'FIRST_PAYMENT'
  | 'STAFF_INVITED' | 'PATIENT_PORTAL_SHARED' | 'TREATMENT_PLAN_SHARED' | 'TRIAL_STARTED'
  | 'PAYMENT_STARTED' | 'SUBSCRIPTION_STARTED' | 'PLAN_UPGRADED' | 'REFERRAL_CREATED'
  | 'REFERRAL_CONVERTED' | 'FEATURE_LIMIT_REACHED' | 'NEXT_BEST_ACTION_SHOWN' | 'NEXT_BEST_ACTION_COMPLETED';

export interface GrowthEventPayload {
  event: GrowthEventName; userId?: string; clinicId?: string; organizationId?: string; branchId?: string;
  entityId?: string; source?: string; metadata?: Record<string, unknown>; occurredAt?: string;
}

export interface DomainEventMap {
  'patient.created': { clinicId: string; patientId: string; userId?: string; hasComplaints: boolean };
  'patient.deleted': { clinicId: string; patientId: string; userId?: string };
  'appointment.created': { clinicId: string; appointmentId: string; patientId: string; doctorId: string | null; userId?: string };
  'supplier.status_changed': { supplierId: string; status: string; from?: string; to?: string; userId?: string };
  'lecturer.level_changed': { lecturerId: string; level: string; from?: string; to?: string; userId?: string };
  'referral.created': { referralId: string; clinicId: string; centerId: string; doctorId: string; status: string; userId?: string };
  'referral.accepted': { referralId: string; clinicId: string; centerId: string; doctorId: string; status: string; userId?: string; cost?: any; platformFee?: any };
  'referral.in_progress': { referralId: string; clinicId: string; centerId: string; doctorId: string; status: string; userId?: string; cost?: any; platformFee?: any };
  'referral.completed': { referralId: string; clinicId: string; centerId: string; doctorId: string; status: string; userId?: string; cost?: any; platformFee?: any };
  'diagnostics.result_ready': { referralId: string; resultId: string; clinicId: string; centerId: string; doctorId: string; userId?: string };
  'diagnostics.result_confirmed': { referralId: string; resultId: string; clinicId: string; centerId?: string; doctorId: string; userId?: string; confirmedBy?: string; confirmedAt?: string };
  'diagnostics.result_amended': { referralId: string; clinicId: string; centerId: string; doctorId: string; userId: string; version: number; requiresRedelivery: boolean };
  'labOrder.shipment_created': { clinicId: string; labOrderId: string; laboratoryId: string; shipmentId: string; method: string; userId?: string };
  'labOrder.delivery_confirmed': { clinicId: string; labOrderId: string; laboratoryId: string; shipmentId: string; method: string; userId?: string };
  'diagnostics.booking.created': { centerId: string; bookingId: string; status: string; source?: 'PUBLIC_ONLINE' | 'WALK_IN' | 'CLINIC_REFERRAL' | 'LEGACY'; branchId?: string; userId?: string };
  'diagnostics.booking.status_changed': { centerId: string; bookingId: string; status: string; previousStatus?: string; source?: string; branchId?: string; userId?: string };
  'diagnostics.encounter.status_changed': { centerId: string; encounterId: string; bookingId: string; status: string; previousStatus: string; userId: string; branchId?: string };
  'diagnostics.encounter.result_signed': { centerId: string; encounterId: string; bookingId: string; resultId: string; userId: string; branchId?: string };
  'diagnostics.encounter.result_amended': { centerId: string; encounterId: string; bookingId: string; resultId: string; previousVersion: number; version: number; userId: string; branchId?: string; requiresRedelivery: true };
  'labOrder.created': { clinicId: string; labOrderId: string; patientId?: string; doctorId?: string; treatmentCaseId?: string; userId?: string };
  'labOrder.status_changed': { clinicId: string; labOrderId: string; patientId?: string; doctorId?: string; treatmentCaseId?: string; status: string; previousStatus?: string; userId?: string };
  'labOrder.assigned': { clinicId: string; labOrderId: string; laboratoryId: string; laboratoryName: string; partnerConnectionId?: string; partnerWorkLocationId?: string; partnerServiceMappingId?: string; patientId?: string; doctorId?: string; treatmentCaseId?: string; userId?: string };
  'labOrder.qc_passed': { clinicId: string; labOrderId: string; laboratoryId: string; status: string; previousStatus: string; userId?: string };
  'labOrder.qc_failed': { clinicId: string; labOrderId: string; laboratoryId: string; status: string; previousStatus: string; userId?: string };
  'labOrder.remake_requested': { clinicId: string; labOrderId: string; laboratoryId: string; requestId: string; userId?: string };
  'labOrder.remake_response': { clinicId: string; labOrderId: string; laboratoryId: string; requestId: string; decision: 'accept' | 'reject'; userId?: string };
  'labOrder.clinic_accepted': { clinicId: string; labOrderId: string; laboratoryId: string; shipmentId: string; remakeRequestId: string | null; hasFeedback: boolean; userId?: string };
  'labOrder.invoice_issued': { clinicId: string; labOrderId: string; laboratoryId: string; invoiceId: string; userId?: string };
  'medicalLabOrder.created': { orderId: string; clinicId?: string | null; clinicBranchId?: string | null; patientId?: string | null; treatmentCaseId?: string | null; labId?: string | null; partnerConnectionId?: string; partnerWorkLocationId?: string; partnerServiceMappingId?: string; partnerAgreementId?: string | null; partnerAgreementVersion?: number | null; partnerPriceMinorSnapshot?: string | null; userId?: string };
  'medicalLabOrder.status_changed': { orderId: string; clinicId?: string | null; fromStatus: string; toStatus: string; userId?: string };
  'medicalLabOrder.assigned': { orderId: string; labId: string; assignmentRole: 'validator' | 'doctor'; assigneeUserId: string; assignedByUserId: string };
  'medicalLabOrder.assignment_revoked': { orderId: string; labId: string; assignmentId: string; userId: string };
  'medicalLabResult.ready': { orderId: string; clinicId?: string | null; patientId?: string | null; treatmentCaseId?: string | null; userId?: string };
  'medicalLabResult.verified': { orderId: string; clinicId?: string | null; patientId?: string | null; treatmentCaseId?: string | null; userId?: string };
  'medicalLabResult.interpreted': { orderId: string; clinicId?: string | null; patientId?: string | null; treatmentCaseId?: string | null; userId?: string; source?: string };
  'medicalLabQuality.completed': { orderId: string; clinicId?: string | null; patientId?: string | null; decision: 'passed' | 'failed'; userId?: string };
  'medicalLabSpecimen.accessioned': { orderId: string; specimenId: string; labId: string; accessionNumber: string; userId: string };
  'medicalLabSpecimen.scanned': { orderId: string; specimenId: string; labId: string; action: 'received' | 'rejected'; orderAdvanced: boolean; userId: string };
  'medicalLabSpecimen.aliquot_created': { orderId: string; specimenId: string; parentSpecimenId: string; labId: string; userId: string };
  'medicalLabDirectIntake.created': { intakeId: string; labId: string; branchId: string; testId: string; source: 'WALK_IN' | 'PUBLIC_ONLINE'; userId?: string };
  'medicalLabDirectIntake.statusChanged': { intakeId: string; labId: string; status: string; userId?: string };
  'dentalLab.inquiry.created': { inquiryId: string; labId: string; branchId?: string; source: 'DIRECT_B2B'; userId?: string };
  'dentalLab.inquiry.status_changed': { inquiryId: string; labId: string; branchId?: string | null; fromStatus: string; toStatus: string; userId?: string };
  'dentalLab.direct_order.accepted': { directOrderId: string; inquiryId: string; labId: string; branchId?: string; source: 'DIRECT_B2B'; userId?: string };
  'dentalLab.direct_order.status_changed': { directOrderId: string; labId: string; branchId?: string; fromStatus: string; toStatus: string; userId?: string };
  'dentalLab.direct_order.technician_assigned': { directOrderId: string; labId: string; technicianId?: string; userId?: string };
  'growth.event': GrowthEventPayload;
}

export type DomainEventName = keyof DomainEventMap;
function safeErrorKind(error: unknown): 'Error' | 'NonError' {
  return error instanceof Error ? 'Error' : 'NonError';
}

const emitter = new EventEmitter();
emitter.setMaxListeners(50);

export function publish<E extends DomainEventName>(event: E, payload: DomainEventMap[E]): void {
  setImmediate(() => { try { emitter.emit(event, payload); } catch (err) { console.error(`[events] emit failed for "${event}" (${safeErrorKind(err)})`); } });
}

export function publishGrowthEvent(payload: GrowthEventPayload): void {
  publish('growth.event', { ...payload, occurredAt: payload.occurredAt ?? new Date().toISOString() });
}

export const emit = publish;

export function subscribe<E extends DomainEventName>(event: E, handler: (payload: DomainEventMap[E]) => void | Promise<void>): void {
  emitter.on(event, (payload: DomainEventMap[E]) => {
    Promise.resolve().then(() => handler(payload)).catch((err) => console.error(`[events] handler failed for "${event}" (${safeErrorKind(err)})`));
  });
}

export const eventBus = { publish, publishGrowthEvent, subscribe };