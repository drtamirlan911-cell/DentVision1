export const PARTNER_CONNECTION_STATUSES = [
  'REQUESTED',
  'ACTIVE',
  'PAUSED',
  'REJECTED',
  'TERMINATED',
  'EXPIRED',
] as const;

export type PartnerConnectionStatus = typeof PARTNER_CONNECTION_STATUSES[number];

export const PARTNER_PROVIDER_ORGANIZATION_TYPES = ['DIAGNOSTIC_CENTER', 'LABORATORY'] as const;

export function isSupportedPartnerPair(firstType: string, secondType: string): boolean {
  const first = String(firstType || '').trim().toUpperCase();
  const second = String(secondType || '').trim().toUpperCase();
  return (first === 'CLINIC' && PARTNER_PROVIDER_ORGANIZATION_TYPES.includes(second as typeof PARTNER_PROVIDER_ORGANIZATION_TYPES[number]))
    || (second === 'CLINIC' && PARTNER_PROVIDER_ORGANIZATION_TYPES.includes(first as typeof PARTNER_PROVIDER_ORGANIZATION_TYPES[number]));
}

export function normalizePartnerPair(
  firstOrganizationId: string,
  firstType: string,
  secondOrganizationId: string,
  secondType: string,
): { clinicOrganizationId: string; partnerOrganizationId: string } | null {
  if (!firstOrganizationId || !secondOrganizationId || firstOrganizationId === secondOrganizationId) return null;
  if (!isSupportedPartnerPair(firstType, secondType)) return null;
  return firstType.trim().toUpperCase() === 'CLINIC'
    ? { clinicOrganizationId: firstOrganizationId, partnerOrganizationId: secondOrganizationId }
    : { clinicOrganizationId: secondOrganizationId, partnerOrganizationId: firstOrganizationId };
}

export function canTransitionPartnerConnection(
  current: string,
  next: string,
): boolean {
  const from = String(current || '').trim().toUpperCase();
  const to = String(next || '').trim().toUpperCase();
  if (from === 'ACTIVE') return to === 'PAUSED' || to === 'TERMINATED';
  if (from === 'PAUSED') return to === 'ACTIVE' || to === 'TERMINATED';
  return false;
}

export interface PartnerConnectionScopeInput {
  clinicBranchId: string | null;
  partnerWorkLocationId: string | null;
  serviceCategories: string[];
}

export function parsePartnerConnectionScopes(value: unknown):
  | { ok: true; scopes: PartnerConnectionScopeInput[] }
  | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length > 100) {
    return { ok: false, error: 'Передайте до 100 областей сотрудничества' };
  }
  const scopes: PartnerConnectionScopeInput[] = [];
  const keys = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Каждая область должна быть объектом' };
    }
    const item = raw as Record<string, unknown>;
    if (Object.keys(item).some((key) => !['clinicBranchId', 'partnerWorkLocationId', 'serviceCategories'].includes(key))) {
      return { ok: false, error: 'В области сотрудничества есть неизвестное поле' };
    }
    const clinicBranchId = item.clinicBranchId == null || item.clinicBranchId === ''
      ? null
      : typeof item.clinicBranchId === 'string' ? item.clinicBranchId.trim() : '';
    const partnerWorkLocationId = item.partnerWorkLocationId == null || item.partnerWorkLocationId === ''
      ? null
      : typeof item.partnerWorkLocationId === 'string' ? item.partnerWorkLocationId.trim() : '';
    if (clinicBranchId === '' || partnerWorkLocationId === ''
      || (clinicBranchId && clinicBranchId.length > 120)
      || (partnerWorkLocationId && partnerWorkLocationId.length > 120)) {
      return { ok: false, error: 'Некорректный идентификатор филиала или рабочей точки' };
    }
    const rawCategories = item.serviceCategories === undefined ? [] : item.serviceCategories;
    if (!Array.isArray(rawCategories) || rawCategories.length > 30
      || rawCategories.some((category) => typeof category !== 'string' || !category.trim() || category.trim().length > 80)) {
      return { ok: false, error: 'Категории услуг должны быть массивом строк до 80 символов' };
    }
    const serviceCategories = [...new Set(rawCategories.map((category: string) => category.trim()))];
    const key = [clinicBranchId || '*', partnerWorkLocationId || '*', ...serviceCategories.sort()].join(':');
    if (keys.has(key)) return { ok: false, error: 'Область сотрудничества повторяется' };
    keys.add(key);
    scopes.push({ clinicBranchId, partnerWorkLocationId, serviceCategories });
  }
  return { ok: true, scopes };
}
