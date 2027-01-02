export const PARTNER_WORK_LOCATION_TYPES = [
  'OWN_BRANCH',
  'HOSTED_AT_CLINIC',
  'MOBILE_SERVICE',
  'DELIVERY_AREA',
  'PICKUP_POINT',
] as const;

export type PartnerWorkLocationType = typeof PARTNER_WORK_LOCATION_TYPES[number];

export const PARTNER_SERVICE_MODES = [
  'ON_SITE',
  'VISIT_CLINIC',
  'SPECIMEN_PICKUP',
  'DELIVERY',
  'COURIER',
  'REMOTE',
] as const;

export type PartnerServiceMode = typeof PARTNER_SERVICE_MODES[number];

export interface PartnerWorkLocationInput {
  locationType: PartnerWorkLocationType;
  name: string;
  branchId?: string;
  hostOrganizationId?: string;
  hostBranchId?: string;
  city?: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  contactPhone?: string;
  serviceCategories: string[];
  serviceModes: PartnerServiceMode[];
  serviceArea?: Record<string, unknown>;
  workingHours?: Record<string, unknown>;
  isAddressPublic: boolean;
  isContactPublic: boolean;
}

export type PartnerWorkLocationParseResult =
  | { ok: true; data: PartnerWorkLocationInput }
  | { ok: false; error: string };

const ALLOWED_PATCH_KEYS = new Set([
  'name', 'city', 'address', 'latitude', 'longitude', 'contactPhone',
  'serviceCategories', 'serviceModes', 'serviceArea', 'workingHours',
  'isAddressPublic', 'isContactPublic',
]);

function cleanText(value: unknown, maxLength: number): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized) return undefined;
  if (normalized.length > maxLength || Array.from(normalized).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x08 || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f) || code === 0x7f;
  })) return null;
  return normalized;
}

function cleanJsonObject(value: unknown, maxBytes = 8000): Record<string, unknown> | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    const serialized = JSON.stringify(value);
    if (!serialized || serialized.length > maxBytes) return null;
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function cleanStringArray<T extends string>(
  value: unknown,
  allowed?: readonly T[],
  maxItems = 30,
): T[] | string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const normalized = item.trim().replace(/\s+/g, ' ');
    if (!normalized || normalized.length > 80) return null;
    if (allowed && !allowed.includes(normalized as T)) return null;
    if (!result.includes(normalized)) result.push(normalized);
  }
  return result;
}

function cleanCoordinate(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return Number.NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function parsePartnerWorkLocationCreate(value: unknown): PartnerWorkLocationParseResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Передайте параметры рабочей точки партнёра' };
  }
  const raw = value as Record<string, unknown>;
  const locationType = typeof raw.locationType === 'string' ? raw.locationType.trim().toUpperCase() : '';
  if (!PARTNER_WORK_LOCATION_TYPES.includes(locationType as PartnerWorkLocationType)) {
    return { ok: false, error: 'Укажите допустимый тип рабочей точки' };
  }

  const name = cleanText(raw.name, 140);
  const city = cleanText(raw.city, 100);
  const address = cleanText(raw.address, 240);
  const contactPhone = cleanText(raw.contactPhone, 32);
  const branchId = cleanText(raw.branchId, 100);
  const hostOrganizationId = cleanText(raw.hostOrganizationId, 100);
  const hostBranchId = cleanText(raw.hostBranchId, 100);
  if (!name || name.length < 2) return { ok: false, error: 'Название должно содержать от 2 до 140 символов' };
  if (city === null || address === null || contactPhone === null || branchId === null || hostOrganizationId === null || hostBranchId === null) {
    return { ok: false, error: 'Проверьте текстовые поля рабочей точки' };
  }

  const latitude = cleanCoordinate(raw.latitude);
  const longitude = cleanCoordinate(raw.longitude);
  if (typeof latitude === 'number' && !Number.isFinite(latitude)) return { ok: false, error: 'Широта должна быть числом' };
  if (typeof longitude === 'number' && !Number.isFinite(longitude)) return { ok: false, error: 'Долгота должна быть числом' };
  if ((latitude === undefined) !== (longitude === undefined) || (latitude === null) !== (longitude === null)) {
    return { ok: false, error: 'Широту и долготу нужно указывать вместе' };
  }
  if (typeof latitude === 'number' && (latitude < -90 || latitude > 90)) return { ok: false, error: 'Широта должна быть от -90 до 90' };
  if (typeof longitude === 'number' && (longitude < -180 || longitude > 180)) return { ok: false, error: 'Долгота должна быть от -180 до 180' };

  const serviceCategories = cleanStringArray(raw.serviceCategories);
  const serviceModes = cleanStringArray(raw.serviceModes, PARTNER_SERVICE_MODES);
  const serviceArea = cleanJsonObject(raw.serviceArea);
  const workingHours = cleanJsonObject(raw.workingHours);
  if (!serviceCategories || serviceCategories.length === 0) return { ok: false, error: 'Укажите хотя бы одну категорию услуг' };
  if (!serviceModes) return { ok: false, error: 'Выбраны неизвестные способы обслуживания' };
  if (serviceArea === null || workingHours === null) return { ok: false, error: 'География и график должны быть объектами с корректным размером' };

  if (locationType === 'OWN_BRANCH' && !branchId) {
    return { ok: false, error: 'Для собственного филиала выберите существующий филиал организации' };
  }
  if (locationType === 'HOSTED_AT_CLINIC' && !hostOrganizationId) {
    return { ok: false, error: 'Для работы на территории клиники укажите организацию-хозяина' };
  }
  if (locationType !== 'OWN_BRANCH' && branchId) {
    return { ok: false, error: 'Внешняя рабочая точка не должна создавать или привязывать филиал партнёра' };
  }
  if (locationType !== 'HOSTED_AT_CLINIC' && (hostOrganizationId || hostBranchId)) {
    return { ok: false, error: 'Организация-хозяин допускается только для точки на территории клиники' };
  }
  if (hostBranchId && !hostOrganizationId) {
    return { ok: false, error: 'Филиал клиники требует указать организацию-хозяина' };
  }
  if (['MOBILE_SERVICE', 'DELIVERY_AREA', 'PICKUP_POINT'].includes(locationType) && !city && !serviceArea) {
    return { ok: false, error: 'Укажите город или географию обслуживания' };
  }
  if (locationType === 'HOSTED_AT_CLINIC' && (!city || !address)) {
    return { ok: false, error: 'Для размещения в клинике укажите город и адрес рабочей точки' };
  }

  return {
    ok: true,
    data: {
      locationType: locationType as PartnerWorkLocationType,
      name,
      ...(branchId && { branchId }),
      ...(hostOrganizationId && { hostOrganizationId }),
      ...(hostBranchId && { hostBranchId }),
      ...(city && { city }),
      ...(address && { address }),
      ...(latitude !== undefined && { latitude }),
      ...(longitude !== undefined && { longitude }),
      ...(contactPhone && { contactPhone }),
      serviceCategories,
      serviceModes: serviceModes as PartnerServiceMode[],
      ...(serviceArea && { serviceArea }),
      ...(workingHours && { workingHours }),
      isAddressPublic: raw.isAddressPublic === true,
      isContactPublic: raw.isContactPublic === true,
    },
  };
}

export function parsePartnerWorkLocationPatch(value: unknown): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Передайте изменения рабочей точки' };
  }
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).length === 0 || Object.keys(raw).some((key) => !ALLOWED_PATCH_KEYS.has(key))) {
    return { ok: false, error: 'Недопустимое поле или пустое изменение' };
  }

  const data: Record<string, unknown> = {};
  for (const key of ['name', 'city', 'address', 'contactPhone'] as const) {
    if (raw[key] === undefined) continue;
    const limit = key === 'name' ? 140 : key === 'city' ? 100 : key === 'address' ? 240 : 32;
    const cleaned = cleanText(raw[key], limit);
    if (cleaned === null || (key === 'name' && (!cleaned || cleaned.length < 2))) {
      return { ok: false, error: 'Проверьте текстовые поля рабочей точки' };
    }
    data[key] = cleaned ?? null;
  }

  if (raw.latitude !== undefined || raw.longitude !== undefined) {
    const latitude = cleanCoordinate(raw.latitude);
    const longitude = cleanCoordinate(raw.longitude);
    if (typeof latitude === 'number' && !Number.isFinite(latitude)) return { ok: false, error: 'Широта должна быть числом' };
    if (typeof longitude === 'number' && !Number.isFinite(longitude)) return { ok: false, error: 'Долгота должна быть числом' };
    if (raw.latitude === undefined || raw.longitude === undefined || (latitude === null) !== (longitude === null)) {
      return { ok: false, error: 'Для изменения координат передайте широту и долготу вместе' };
    }
    if (typeof latitude === 'number' && (latitude < -90 || latitude > 90)) return { ok: false, error: 'Широта должна быть от -90 до 90' };
    if (typeof longitude === 'number' && (longitude < -180 || longitude > 180)) return { ok: false, error: 'Долгота должна быть от -180 до 180' };
    data.latitude = latitude;
    data.longitude = longitude;
  }

  if (raw.serviceCategories !== undefined) {
    const values = cleanStringArray(raw.serviceCategories);
    if (!values || values.length === 0) return { ok: false, error: 'Укажите хотя бы одну категорию услуг' };
    data.serviceCategories = values;
  }
  if (raw.serviceModes !== undefined) {
    const values = cleanStringArray(raw.serviceModes, PARTNER_SERVICE_MODES);
    if (!values) return { ok: false, error: 'Выбраны неизвестные способы обслуживания' };
    data.serviceModes = values;
  }
  for (const key of ['serviceArea', 'workingHours'] as const) {
    if (raw[key] === undefined) continue;
    const value = cleanJsonObject(raw[key]);
    if (value === null) return { ok: false, error: 'География и график должны быть корректными объектами' };
    data[key] = value ?? null;
  }
  for (const key of ['isAddressPublic', 'isContactPublic'] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== 'boolean') return { ok: false, error: 'Параметр публичности должен быть логическим значением' };
    data[key] = raw[key];
  }
  return { ok: true, data };
}

export function canPublishPartnerWorkLocation(location: {
  publicationStatus: string;
  archivedAt?: Date | null;
  locationType: string;
  hostApprovalStatus: string;
}): boolean {
  return !location.archivedAt
    && location.publicationStatus === 'VERIFIED'
    && (location.locationType !== 'HOSTED_AT_CLINIC' || location.hostApprovalStatus === 'APPROVED');
}

export function haversineDistanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const lat1 = radians(from.latitude);
  const lat2 = radians(to.latitude);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}
