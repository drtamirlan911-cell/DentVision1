import type { AppointmentStatus } from '@prisma/client';

export interface AppointmentMeta {
  serviceId?: string;
  serviceName?: string;
  servicePrice?: number;
  matCost?: number;
  discount?: number;
  paymentStatus?: 'unpaid' | 'paid' | string;
  diagnosis?: string;
  toothNumber?: string | number;
  receiptId?: string;
  reason?: string;
  /** Clinic floor pipeline beyond DB enum: arrived | in_chair */
  flowStatus?: string;
  chairId?: string;
  chairName?: string;
  /** Idempotent flag after KazDent-style auto inventory deduct */
  inventoryDeducted?: boolean;
  services?: Array<{ name: string; price: number; matCost?: number }>;
}

const TO_DB: Record<string, AppointmentStatus> = {
  scheduled: 'pending',
  pending: 'pending',
  confirmed: 'confirmed',
  remindersent: 'confirmed',
  reminderSent: 'confirmed',
  arrived: 'confirmed',
  in_chair: 'confirmed',
  done: 'completed',
  completed: 'completed',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  noshow: 'no_show',
  noShow: 'no_show',
  NO_SHOW: 'no_show',
  PENDING: 'pending',
  CONFIRMED: 'confirmed',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

const FROM_DB: Record<AppointmentStatus, string> = {
  pending: 'scheduled',
  confirmed: 'confirmed',
  completed: 'done',
  cancelled: 'cancelled',
  no_show: 'noShow',
};

export function toDbStatus(status?: string | null): AppointmentStatus {
  if (!status) return 'pending';
  return TO_DB[status] || TO_DB[status.toLowerCase()] || 'pending';
}

export function fromDbStatus(status: AppointmentStatus): string {
  return FROM_DB[status] || 'scheduled';
}

export function parseMeta(raw: unknown): AppointmentMeta {
  if (!raw || typeof raw !== 'object') return {};
  return raw as AppointmentMeta;
}

export function buildMeta(body: Record<string, unknown>, existing?: AppointmentMeta): AppointmentMeta {
  const base = { ...(existing || {}) };
  const keys: (keyof AppointmentMeta)[] = [
    'serviceId', 'serviceName', 'servicePrice', 'matCost', 'discount', 'paymentStatus', 'diagnosis', 'toothNumber',
    'receiptId', 'reason', 'flowStatus', 'chairId', 'chairName', 'inventoryDeducted', 'services',
  ];
  for (const key of keys) {
    if (body[key] !== undefined) (base as any)[key] = body[key];
  }
  // Keep the opaque catalog key separate from the human-readable procedure label.
  // Offline queue payloads retain serviceId while intentionally stripping labels.
  if (body.serviceName && !base.serviceName) base.serviceName = String(body.serviceName);
  else if (body.service && !body.serviceId && !base.serviceName) base.serviceName = String(body.service);
  if (body.chairId === '' || body.chairId === null) {
    delete base.chairId;
    delete base.chairName;
  }
  // Frontend sends arrived/in_chair as status — persist as flowStatus for round-trip.
  if (body.status === 'arrived' || body.status === 'in_chair') {
    base.flowStatus = String(body.status);
  } else if (body.status === 'scheduled' || body.status === 'confirmed' || body.status === 'done' || body.status === 'completed') {
    delete base.flowStatus;
  }
  return base;
}

export function serializeAppointment(row: {
  id: string;
  clinicId: string;
  patientId: string;
  doctorId: string;
  date: Date;
  time: string | null;
  duration: number | null;
  status: AppointmentStatus;
  type: string | null;
  notes: string | null;
  meta?: unknown;
  createdAt?: Date;
  updatedAt?: Date;
  patient?: { id: string; firstName: string; lastName: string; phone: string | null } | null;
}) {
  const meta = parseMeta(row.meta);
  const patientName = row.patient
    ? `${row.patient.firstName} ${row.patient.lastName}`.trim()
    : undefined;
  const flow = meta.flowStatus;
  const status =
    flow === 'arrived' || flow === 'in_chair'
      ? flow
      : fromDbStatus(row.status);
  return {
    id: row.id,
    clinicId: row.clinicId,
    patientId: row.patientId,
    doctorId: row.doctorId,
    date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : row.date,
    time: row.time || '09:00',
    duration: row.duration ?? 30,
    status,
    type: row.type,
    notes: row.notes || '',
    // Preserve the legacy human-readable `service` response for existing API consumers.
    // New clients use `serviceId` for catalog selection and can resolve its label when needed.
    service: meta.serviceName || row.type || '',
    serviceId: meta.serviceId || '',
    serviceName: meta.serviceName || row.type || '',
    servicePrice: meta.servicePrice ?? 0,
    matCost: meta.matCost ?? 0,
    discount: meta.discount ?? 0,
    paymentStatus: meta.paymentStatus || 'unpaid',
    diagnosis: meta.diagnosis || '',
    toothNumber: meta.toothNumber ?? '',
    receiptId: meta.receiptId,
    reason: meta.reason || meta.serviceName || row.type || '',
    chairId: meta.chairId || '',
    chairName: meta.chairName || '',
    services: meta.services || [],
    inventoryDeducted: !!meta.inventoryDeducted,
    patientName,
    patientPhone: row.patient?.phone || undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Clinical fields must never be writable through a generic appointment form by front-desk roles. */
export function hasClinicalAppointmentFields(body: Record<string, unknown> | null | undefined): boolean {
  if (!body) return false;
  return ['diagnosis', 'toothNumber'].some((field) => body[field] !== undefined);
}

/**
 * Clinic schedule reads are shared by clinical and front-desk roles. Roles
 * without clinical-chart access may see the operational appointment slot, but
 * must not receive free-text notes, diagnosis, tooth identifiers or billing
 * details through the shared appointment serializer.
 */
const NON_CLINICAL_SCHEDULE_ROLES = new Set([
  'ASSISTANT',
  'MANAGER',
  'LAB',
  'CASHIER',
  'SUPPORT',
  'STUDENT',
  'PATIENT',
  'RECEPTION',
  'RECEPTIONIST',
]);

export function serializeAppointmentForRole(
  row: Parameters<typeof serializeAppointment>[0],
  role?: string | null,
) {
  const appointment = serializeAppointment(row);
  if (!NON_CLINICAL_SCHEDULE_ROLES.has(String(role || '').trim().toUpperCase())) {
    return appointment;
  }

  return {
    ...appointment,
    notes: undefined,
    serviceId: undefined,
    servicePrice: undefined,
    matCost: undefined,
    discount: undefined,
    paymentStatus: undefined,
    diagnosis: undefined,
    toothNumber: undefined,
    receiptId: undefined,
    reason: appointment.serviceName || appointment.type || '',
    services: undefined,
    inventoryDeducted: undefined,
  };
}

/** Same-day overlap conflicts for doctor, patient, and/or chair. */
export function findScheduleConflicts<T extends {
  id: string;
  doctorId: string;
  patientId: string;
  time: string | null;
  duration: number | null;
  meta?: unknown;
}>(opts: {
  candidates: T[];
  doctorId?: string;
  patientId?: string;
  chairId?: string;
  time: string;
  duration: number;
  excludeId?: string;
}): T[] {
  const { candidates, doctorId, patientId, chairId, time, duration, excludeId } = opts;
  return candidates.filter((c) => {
    if (excludeId && c.id === excludeId) return false;
    if (!timesOverlap(time, duration, c.time || '09:00', c.duration || 30)) return false;
    const meta = parseMeta(c.meta);
    if (doctorId && c.doctorId === doctorId) return true;
    if (patientId && c.patientId === patientId) return true;
    if (chairId && meta.chairId === chairId) return true;
    return false;
  });
}

/** Overlap: same doctor, same calendar day, overlapping time windows. */
export function timesOverlap(
  aTime: string,
  aDuration: number,
  bTime: string,
  bDuration: number,
): boolean {
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const a0 = toMin(aTime);
  const a1 = a0 + (aDuration || 30);
  const b0 = toMin(bTime);
  const b1 = b0 + (bDuration || 30);
  return a0 < b1 && b0 < a1;
}
