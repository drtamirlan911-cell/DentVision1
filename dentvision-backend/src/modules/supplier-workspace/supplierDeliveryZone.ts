export interface SupplierDeliveryZoneInput {
  name?: string;
  cities?: string[];
  cost?: number;
  freeFrom?: number | null;
  estimatedDays?: number | null;
  isActive?: boolean;
}

export type SupplierDeliveryZoneParseResult =
  | { ok: true; data: SupplierDeliveryZoneInput }
  | { ok: false; error: string };

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function parseInteger(value: unknown, label: string, minimum: number, maximum: number): number | null {
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const parsed = typeof value === 'number' ? value : Number(value.trim());
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) return null;
  return parsed;
}

export function parseSupplierDeliveryZoneInput(
  input: unknown,
  partial = false,
): SupplierDeliveryZoneParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Некорректные данные зоны доставки' };
  }

  const body = input as Record<string, unknown>;
  const data: SupplierDeliveryZoneInput = {};

  if (hasOwn(body, 'name')) {
    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 100) {
      return { ok: false, error: 'Название зоны должно содержать от 2 до 100 символов' };
    }
    data.name = body.name.trim();
  } else if (!partial) {
    return { ok: false, error: 'Название зоны обязательно' };
  }

  if (hasOwn(body, 'cities')) {
    if (!Array.isArray(body.cities) || body.cities.length < 1 || body.cities.length > 30) {
      return { ok: false, error: 'Укажите от 1 до 30 городов или регионов' };
    }
    const cities: string[] = [];
    const seen = new Set<string>();
    for (const rawCity of body.cities) {
      if (typeof rawCity !== 'string' || rawCity.trim().length < 2 || rawCity.trim().length > 80) {
        return { ok: false, error: 'Название каждого города должно содержать от 2 до 80 символов' };
      }
      const city = rawCity.trim();
      const key = city.toLocaleLowerCase('ru-RU');
      if (!seen.has(key)) {
        seen.add(key);
        cities.push(city);
      }
    }
    if (!cities.length) return { ok: false, error: 'Укажите хотя бы один город или регион' };
    data.cities = cities;
  } else if (!partial) {
    return { ok: false, error: 'Укажите города или регионы доставки' };
  }

  if (hasOwn(body, 'cost')) {
    const cost = parseInteger(body.cost, 'Стоимость', 0, 10_000_000);
    if (cost === null) return { ok: false, error: 'Стоимость должна быть целым числом от 0 до 10 000 000 ₸' };
    data.cost = cost;
  } else if (!partial) {
    return { ok: false, error: 'Стоимость доставки обязательна' };
  }

  if (hasOwn(body, 'freeFrom')) {
    if (body.freeFrom === null || body.freeFrom === '') {
      data.freeFrom = null;
    } else {
      const freeFrom = parseInteger(body.freeFrom, 'Порог бесплатной доставки', 1, 1_000_000_000);
      if (freeFrom === null) return { ok: false, error: 'Порог бесплатной доставки должен быть положительным целым числом' };
      data.freeFrom = freeFrom;
    }
  }

  if (hasOwn(body, 'estimatedDays')) {
    if (body.estimatedDays === null || body.estimatedDays === '') {
      data.estimatedDays = null;
    } else {
      const days = parseInteger(body.estimatedDays, 'Срок доставки', 1, 365);
      if (days === null) return { ok: false, error: 'Срок доставки должен быть от 1 до 365 дней' };
      data.estimatedDays = days;
    }
  }

  if (hasOwn(body, 'isActive')) {
    if (typeof body.isActive !== 'boolean') return { ok: false, error: 'Статус зоны должен быть булевым значением' };
    data.isActive = body.isActive;
  }

  if (partial && Object.keys(data).length === 0) {
    return { ok: false, error: 'Нет данных для обновления зоны' };
  }

  return { ok: true, data };
}
