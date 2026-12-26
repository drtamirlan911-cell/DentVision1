export type PartnerLocationEditDraft = {
  locationType: string;
  name: string;
  city: string;
  address: string;
  latitude: string;
  longitude: string;
  contactPhone: string;
  serviceCategories: string;
  serviceModes: string[];
  coverageCities: string;
  isAddressPublic: boolean;
  isContactPublic: boolean;
  serviceArea?: Record<string, unknown> | null;
};

type EditablePartnerLocation = {
  locationType?: unknown;
  name?: unknown;
  city?: unknown;
  address?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  contactPhone?: unknown;
  serviceCategories?: unknown;
  serviceModes?: unknown;
  serviceArea?: unknown;
  isAddressPublic?: unknown;
  isContactPublic?: unknown;
};

export type PartnerLocationPatchResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

export const PARTNER_LOCATION_SERVICE_MODES = [
  'ON_SITE',
  'VISIT_CLINIC',
  'SPECIMEN_PICKUP',
  'DELIVERY',
  'COURIER',
  'REMOTE',
] as const;

function inputText(value: unknown): string {
  return value == null ? '' : String(value);
}

function splitUniqueCsv(value: string): string[] {
  return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))];
}

export function createPartnerLocationEditDraft(location: EditablePartnerLocation): PartnerLocationEditDraft {
  const serviceArea = location.serviceArea && typeof location.serviceArea === 'object'
    ? location.serviceArea as { cities?: unknown }
    : {};
  const cities = Array.isArray(serviceArea.cities)
    ? serviceArea.cities.filter((city): city is string => typeof city === 'string')
    : [];
  const serviceModes = Array.isArray(location.serviceModes)
    ? location.serviceModes.filter((mode): mode is string =>
        typeof mode === 'string' && PARTNER_LOCATION_SERVICE_MODES.includes(mode as typeof PARTNER_LOCATION_SERVICE_MODES[number]))
    : [];

  return {
    locationType: inputText(location.locationType),
    name: inputText(location.name),
    city: inputText(location.city),
    address: inputText(location.address),
    latitude: inputText(location.latitude),
    longitude: inputText(location.longitude),
    contactPhone: inputText(location.contactPhone),
    serviceCategories: Array.isArray(location.serviceCategories)
      ? location.serviceCategories.filter((item): item is string => typeof item === 'string').join(', ')
      : '',
    serviceModes,
    coverageCities: cities.join(', '),
    serviceArea: location.serviceArea && typeof location.serviceArea === 'object' && !Array.isArray(location.serviceArea)
      ? { ...(location.serviceArea as Record<string, unknown>) }
      : null,
    isAddressPublic: location.isAddressPublic === true,
    isContactPublic: location.isContactPublic === true,
  };
}

export function buildPartnerWorkLocationPatch(draft: PartnerLocationEditDraft): PartnerLocationPatchResult {
  const name = draft.name.trim();
  const city = draft.city.trim();
  const address = draft.address.trim();
  const contactPhone = draft.contactPhone.trim();
  const serviceCategories = splitUniqueCsv(draft.serviceCategories);
  const serviceModes = [...new Set(draft.serviceModes)];

  if (name.length < 2 || name.length > 140) {
    return { ok: false, error: 'Название точки должно содержать от 2 до 140 символов.' };
  }
  if (city.length > 100 || address.length > 240 || contactPhone.length > 32) {
    return { ok: false, error: 'Проверьте длину города, адреса и контактного телефона.' };
  }
  if (serviceCategories.length === 0 || serviceCategories.length > 30 || serviceCategories.some((item) => item.length > 80)) {
    return { ok: false, error: 'Укажите от 1 до 30 корректных категорий услуг.' };
  }
  if (serviceModes.length === 0 || serviceModes.some((mode) =>
    !PARTNER_LOCATION_SERVICE_MODES.includes(mode as typeof PARTNER_LOCATION_SERVICE_MODES[number]))) {
    return { ok: false, error: 'Выберите хотя бы один допустимый способ обслуживания.' };
  }

  const latitudeText = draft.latitude.trim().replace(',', '.');
  const longitudeText = draft.longitude.trim().replace(',', '.');
  if (Boolean(latitudeText) !== Boolean(longitudeText)) {
    return { ok: false, error: 'Широту и долготу нужно указывать вместе.' };
  }

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (latitudeText && longitudeText) {
    latitude = Number(latitudeText);
    longitude = Number(longitudeText);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      return { ok: false, error: 'Широта должна быть числом от -90 до 90.' };
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return { ok: false, error: 'Долгота должна быть числом от -180 до 180.' };
    }
  }

  const coverageCities = splitUniqueCsv(draft.coverageCities);
  if (coverageCities.length > 30 || coverageCities.some((item) => item.length > 100)) {
    return { ok: false, error: 'Проверьте список городов зоны обслуживания.' };
  }
  const serviceArea = { ...(draft.serviceArea || {}) };
  if (coverageCities.length) serviceArea.cities = coverageCities;
  else delete serviceArea.cities;

  if (['HOSTED_AT_CLINIC'].includes(draft.locationType) && (!city || !address)) {
    return { ok: false, error: 'Для точки на территории клиники обязательны город и адрес.' };
  }
  if (['MOBILE_SERVICE', 'DELIVERY_AREA', 'PICKUP_POINT'].includes(draft.locationType)
    && !city && coverageCities.length === 0) {
    return { ok: false, error: 'Для выезда, доставки или пункта выдачи укажите город или зону обслуживания.' };
  }

  return {
    ok: true,
    data: {
      name,
      city: city || null,
      address: address || null,
      latitude,
      longitude,
      contactPhone: contactPhone || null,
      serviceCategories,
      serviceModes,
      serviceArea: Object.keys(serviceArea).length ? serviceArea : null,
      isAddressPublic: draft.isAddressPublic,
      isContactPublic: draft.isContactPublic,
    },
  };
}
