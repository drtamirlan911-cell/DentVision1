export interface PublicDentalLabBranchOption {
  id: string;
  name?: string | null;
  city?: string | null;
  address?: string | null;
  isDefault?: boolean;
  active?: boolean;
}
export interface PublicDentalLabInquiryInput {
  practiceName: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string | null;
  doctorName: string | null;
  serviceId: string | null;
  requestedMaterial: string | null;
  quantity: number;
  requestedDueDate: string | null;
  specification: string;
  branchId: string | null;
}
export function normalizeDentalLabPublicPhone(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  return /^\d{10,15}$/.test(digits) ? digits : null;
}
export function isPublishedDentalLabSettings(value: unknown): boolean {
  const settings = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const legal = settings.legal && typeof settings.legal === 'object' && !Array.isArray(settings.legal)
    ? settings.legal as Record<string, unknown> : {};
  // Match organizations.routes.ts: approval sets ACTIVE_VERIFIED + APPROVED
  // only after owner signature and all legal documents are published; it then
  // records the platform signature on the same legal object.
  return settings.laboratoryType === 'DENTAL_LAB'
    && settings.selfServiceType === 'dental_lab'
    && settings.lifecycle === 'ACTIVE_VERIFIED'
    && settings.verification === 'APPROVED'
    && settings.ecosystemVisible === true
    && legal.ownerSigned === true
    && legal.platformSigned === true;
}
export function resolvePublicDentalLabBranch(
  branches: PublicDentalLabBranchOption[],
  requestedBranchId?: string | null,
): { ok: true; branchId: string | null } | { ok: false; reason: 'branch_required' | 'branch_unavailable' } {
  const active = branches.filter((branch) => branch.active !== false);
  if (requestedBranchId) {
    return active.some((branch) => branch.id === requestedBranchId)
      ? { ok: true, branchId: requestedBranchId }
      : { ok: false, reason: 'branch_unavailable' };
  }
  if (active.length === 0) return { ok: true, branchId: null };
  const defaults = active.filter((branch) => branch.isDefault === true);
  if (defaults.length === 1) return { ok: true, branchId: defaults[0].id };
  if (defaults.length > 1 || active.length > 1) return { ok: false, reason: 'branch_required' };
  return { ok: true, branchId: active[0].id };
}
function boundedText(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length >= min && normalized.length <= max ? normalized : null;
}
/** Strict public allow-list: patient names, IINs and clinical identifiers are not accepted. */
export function parsePublicDentalLabInquiry(value: unknown): PublicDentalLabInquiryInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const allowedKeys = new Set([
    'practiceName', 'contactName', 'contactPhone', 'contactEmail', 'doctorName',
    'serviceId', 'requestedMaterial', 'quantity', 'requestedDueDate',
    'specification', 'branchId', 'privacyNoticeAccepted',
  ]);
  if (Object.keys(raw).some((key) => !allowedKeys.has(key)) || raw.privacyNoticeAccepted !== true) return null;
  const practiceName = boundedText(raw.practiceName, 2, 160);
  const contactName = boundedText(raw.contactName, 2, 120);
  const contactPhone = normalizeDentalLabPublicPhone(raw.contactPhone);
  const specification = boundedText(raw.specification, 5, 2000);
  if (!practiceName || !contactName || !contactPhone || !specification) return null;
  const contactEmailRaw = raw.contactEmail === undefined || raw.contactEmail === null ? '' : String(raw.contactEmail).trim().toLowerCase();
  if (contactEmailRaw.length > 254 || (contactEmailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmailRaw))) return null;
  const doctorName = raw.doctorName === undefined || raw.doctorName === null || raw.doctorName === ''
    ? null : boundedText(raw.doctorName, 2, 120);
  if (raw.doctorName && !doctorName) return null;
  const serviceId = raw.serviceId === undefined || raw.serviceId === null || raw.serviceId === ''
    ? null : boundedText(raw.serviceId, 1, 128);
  if (raw.serviceId && !serviceId) return null;
  const requestedMaterial = raw.requestedMaterial === undefined || raw.requestedMaterial === null || raw.requestedMaterial === ''
    ? null : boundedText(raw.requestedMaterial, 2, 100);
  if (raw.requestedMaterial && !requestedMaterial) return null;
  const quantity = raw.quantity === undefined ? 1 : Number(raw.quantity);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500) return null;
  const requestedDueDate = raw.requestedDueDate === undefined || raw.requestedDueDate === null || raw.requestedDueDate === ''
    ? null : String(raw.requestedDueDate).trim();
  if (requestedDueDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDueDate)) return null;
    const parsed = new Date(requestedDueDate + 'T00:00:00.000Z');
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== requestedDueDate) return null;
  }
  const branchId = raw.branchId === undefined || raw.branchId === null || raw.branchId === ''
    ? null : boundedText(raw.branchId, 1, 128);
  if (raw.branchId && !branchId) return null;
  return {
    practiceName, contactName, contactPhone, contactEmail: contactEmailRaw || null,
    doctorName, serviceId, requestedMaterial, quantity, requestedDueDate,
    specification, branchId,
  };
}
export function isDentalLabInquiryTransitionAllowed(fromStatus: unknown, toStatus: unknown): boolean {
  const transitions: Record<string, string[]> = {
    new: ['contacted', 'declined'],
    contacted: ['quoted', 'declined'],
    quoted: ['accepted'],
  };
  if (fromStatus === toStatus) return true;
  return typeof fromStatus === 'string' && typeof toStatus === 'string'
    && (transitions[fromStatus] || []).includes(toStatus);
}