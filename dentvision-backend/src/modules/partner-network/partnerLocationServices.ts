export const PARTNER_SERVICE_VERTICALS = [
  'DIAGNOSTIC_STUDY',
  'MEDICAL_LAB_TEST',
  'DENTAL_LAB_SERVICE',
] as const;

export type PartnerServiceVertical = typeof PARTNER_SERVICE_VERTICALS[number];
export type PartnerTurnaroundUnit = 'MINUTES' | 'HOURS' | 'DAYS';

export type PartnerLocationServiceInput = {
  vertical: PartnerServiceVertical;
  serviceId: string;
  priceMinorOverride: string | null;
  turnaroundValue: number | null;
  turnaroundUnit: PartnerTurnaroundUnit | null;
};

const ALLOWED_FIELDS = new Set([
  'vertical',
  'serviceId',
  'priceMinorOverride',
  'turnaroundValue',
  'turnaroundUnit',
]);

const EXPECTED_TURNAROUND_UNIT: Record<PartnerServiceVertical, PartnerTurnaroundUnit> = {
  DIAGNOSTIC_STUDY: 'MINUTES',
  MEDICAL_LAB_TEST: 'HOURS',
  DENTAL_LAB_SERVICE: 'DAYS',
};

function parseNonNegativeInteger(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return Number.NaN;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : Number.NaN;
}

function parsePriceMinor(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const raw = String(value).trim();
  if (!/^\d{1,15}$/.test(raw)) return undefined;
  try {
    const amount = BigInt(raw);
    if (amount > 999999999999999n) return undefined;
    return amount.toString();
  } catch {
    return undefined;
  }
}

export function parsePartnerLocationServices(
  value: unknown,
): { ok: true; services: PartnerLocationServiceInput[] } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length > 100) {
    return { ok: false, error: 'Передайте до 100 услуг рабочей точки' };
  }

  const result: PartnerLocationServiceInput[] = [];
  const seen = new Set<string>();

  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Каждая услуга должна быть объектом' };
    }
    const item = raw as Record<string, unknown>;
    if (Object.keys(item).some((key) => !ALLOWED_FIELDS.has(key))) {
      return { ok: false, error: 'Услуга содержит недопустимые поля' };
    }

    const vertical = typeof item.vertical === 'string'
      ? item.vertical.trim().toUpperCase()
      : '';
    if (!PARTNER_SERVICE_VERTICALS.includes(vertical as PartnerServiceVertical)) {
      return { ok: false, error: 'Выбран неизвестный тип услуги' };
    }
    const serviceId = typeof item.serviceId === 'string' ? item.serviceId.trim() : '';
    if (!serviceId || serviceId.length > 120) {
      return { ok: false, error: 'Укажите корректный идентификатор услуги' };
    }

    const priceMinorOverride = item.priceMinorOverride === undefined
      ? null
      : parsePriceMinor(item.priceMinorOverride);
    if (priceMinorOverride === undefined) {
      return { ok: false, error: 'Цена должна быть целым неотрицательным значением в тиынах' };
    }
    const turnaroundValue = parseNonNegativeInteger(item.turnaroundValue);
    if (typeof turnaroundValue === 'number' && !Number.isFinite(turnaroundValue)) {
      return { ok: false, error: 'Срок выполнения должен быть целым неотрицательным числом' };
    }
    const rawUnit = item.turnaroundUnit === undefined || item.turnaroundUnit === null || item.turnaroundUnit === ''
      ? null
      : typeof item.turnaroundUnit === 'string' ? item.turnaroundUnit.trim().toUpperCase() : '';
    if (rawUnit !== null && !['MINUTES', 'HOURS', 'DAYS'].includes(rawUnit)) {
      return { ok: false, error: 'Неизвестная единица срока выполнения' };
    }
    const normalizedValue = turnaroundValue === undefined ? null : turnaroundValue;
    if ((normalizedValue === null) !== (rawUnit === null)) {
      return { ok: false, error: 'Укажите срок выполнения и его единицу измерения вместе' };
    }
    if (rawUnit && rawUnit !== EXPECTED_TURNAROUND_UNIT[vertical as PartnerServiceVertical]) {
      return { ok: false, error: 'Единица срока не соответствует типу услуги' };
    }

    const key = vertical + ':' + serviceId;
    if (seen.has(key)) return { ok: false, error: 'Одна услуга не может быть добавлена дважды' };
    seen.add(key);

    result.push({
      vertical: vertical as PartnerServiceVertical,
      serviceId,
      priceMinorOverride: priceMinorOverride === undefined ? null : priceMinorOverride,
      turnaroundValue: normalizedValue,
      turnaroundUnit: rawUnit as PartnerTurnaroundUnit | null,
    });
  }

  return { ok: true, services: result };
}

export function partnerServiceVerticalForOrganization(input: {
  type: string;
  originalType?: string | null;
  settings?: unknown;
}): 'DIAGNOSTIC_CENTER' | 'MEDICAL_LAB' | 'DENTAL_LAB' | null {
  const type = String(input.type || '').trim().toUpperCase();
  if (type === 'DIAGNOSTIC_CENTER' && input.originalType === 'DiagnosticCenter') {
    return 'DIAGNOSTIC_CENTER';
  }
  if (type !== 'LABORATORY' || input.originalType !== 'Laboratory') return null;

  const settings = input.settings && typeof input.settings === 'object' && !Array.isArray(input.settings)
    ? input.settings as Record<string, unknown>
    : {};
  const subtype = String(settings.laboratoryType || settings.selfServiceType || '').trim().toUpperCase();
  if (!subtype) return null;
  if (subtype.includes('DENTAL')) return 'DENTAL_LAB';
  if (subtype.includes('MEDICAL') || subtype.includes('CLINICAL')) return 'MEDICAL_LAB';
  return null;
}

export function serviceIdFieldForVertical(vertical: PartnerServiceVertical):
  'diagnosticStudyId' | 'laboratoryTestId' | 'dentalLabServiceId' {
  if (vertical === 'DIAGNOSTIC_STUDY') return 'diagnosticStudyId';
  if (vertical === 'MEDICAL_LAB_TEST') return 'laboratoryTestId';
  return 'dentalLabServiceId';
}

export function serviceVerticalAllowedForPartner(
  partnerVertical: 'DIAGNOSTIC_CENTER' | 'MEDICAL_LAB' | 'DENTAL_LAB',
  serviceVertical: PartnerServiceVertical,
): boolean {
  if (partnerVertical === 'DIAGNOSTIC_CENTER') return serviceVertical === 'DIAGNOSTIC_STUDY';
  if (partnerVertical === 'MEDICAL_LAB') return serviceVertical === 'MEDICAL_LAB_TEST';
  return serviceVertical === 'DENTAL_LAB_SERVICE';
}
