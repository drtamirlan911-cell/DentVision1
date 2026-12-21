export const PARTNER_AGREEMENT_SETTLEMENT_CYCLES = [
  'ON_COMPLETION',
  'WEEKLY',
  'MONTHLY',
] as const;

export const PARTNER_AGREEMENT_FULFILLMENT_METHODS = [
  'PICKUP',
  'PARTNER_DELIVERY',
  'CLINIC_COURIER',
  'COURIER',
] as const;

export type PartnerAgreementSettlementCycle = typeof PARTNER_AGREEMENT_SETTLEMENT_CYCLES[number];
export type PartnerAgreementFulfillmentMethod = typeof PARTNER_AGREEMENT_FULFILLMENT_METHODS[number];

export interface PartnerAgreementTerms {
  currency: 'KZT';
  paymentTermDays: number;
  commissionBps: number;
  settlementCycle: PartnerAgreementSettlementCycle;
  fulfillmentMethod: PartnerAgreementFulfillmentMethod;
  standardTurnaroundValue: number | null;
  standardTurnaroundUnit: 'MINUTES' | 'HOURS' | 'DAYS' | null;
  servicePriceOverrides: Record<string, string>;
  notes: string | null;
}

export function parsePartnerAgreementTerms(value: unknown):
  | { ok: true; terms: PartnerAgreementTerms }
  | { ok: false; error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Передайте условия партнёрского соглашения' };
  }
  const raw = value as Record<string, unknown>;
  const allowed = new Set([
    'currency',
    'paymentTermDays',
    'commissionBps',
    'settlementCycle',
    'fulfillmentMethod',
    'standardTurnaroundValue',
    'standardTurnaroundUnit',
    'servicePriceOverrides',
    'notes',
  ]);
  if (Object.keys(raw).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'Соглашение содержит недопустимые поля' };
  }

  const currency = raw.currency == null || raw.currency === '' ? 'KZT' : String(raw.currency).trim().toUpperCase();
  if (currency !== 'KZT') return { ok: false, error: 'На текущем этапе поддерживается только валюта KZT' };

  const paymentTermDays = raw.paymentTermDays === undefined ? 0 : Number(raw.paymentTermDays);
  if (!Number.isSafeInteger(paymentTermDays) || paymentTermDays < 0 || paymentTermDays > 365) {
    return { ok: false, error: 'Срок оплаты должен быть целым числом от 0 до 365 дней' };
  }

  const commissionBps = raw.commissionBps === undefined ? 0 : Number(raw.commissionBps);
  if (!Number.isSafeInteger(commissionBps) || commissionBps < 0 || commissionBps > 10000) {
    return { ok: false, error: 'Комиссия должна находиться в диапазоне от 0 до 100%' };
  }

  const settlementCycle = raw.settlementCycle == null || raw.settlementCycle === ''
    ? 'ON_COMPLETION'
    : String(raw.settlementCycle).trim().toUpperCase();
  if (!PARTNER_AGREEMENT_SETTLEMENT_CYCLES.includes(settlementCycle as PartnerAgreementSettlementCycle)) {
    return { ok: false, error: 'Выберите допустимый цикл расчётов' };
  }

  const fulfillmentMethod = raw.fulfillmentMethod == null || raw.fulfillmentMethod === ''
    ? 'PICKUP'
    : String(raw.fulfillmentMethod).trim().toUpperCase();
  if (!PARTNER_AGREEMENT_FULFILLMENT_METHODS.includes(fulfillmentMethod as PartnerAgreementFulfillmentMethod)) {
    return { ok: false, error: 'Выберите допустимый способ передачи результата или заказа' };
  }

  const turnaroundValue = raw.standardTurnaroundValue === undefined || raw.standardTurnaroundValue === null || raw.standardTurnaroundValue === ''
    ? null
    : Number(raw.standardTurnaroundValue);
  if (turnaroundValue !== null && (!Number.isSafeInteger(turnaroundValue) || turnaroundValue < 0 || turnaroundValue > 36500)) {
    return { ok: false, error: 'Стандартный срок выполнения должен быть целым числом от 0 до 36500' };
  }
  const turnaroundUnit = raw.standardTurnaroundUnit == null || raw.standardTurnaroundUnit === ''
    ? null
    : String(raw.standardTurnaroundUnit).trim().toUpperCase();
  if (turnaroundUnit !== null && !['MINUTES', 'HOURS', 'DAYS'].includes(turnaroundUnit)) {
    return { ok: false, error: 'Неизвестная единица стандартного срока' };
  }
  if ((turnaroundValue === null) !== (turnaroundUnit === null)) {
    return { ok: false, error: 'Стандартный срок и единицу измерения нужно указывать вместе' };
  }

  const rawOverrides = raw.servicePriceOverrides === undefined ? {} : raw.servicePriceOverrides;
  if (!rawOverrides || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) {
    return { ok: false, error: 'Индивидуальные цены должны быть объектом с идентификаторами услуг' };
  }
  const entries = Object.entries(rawOverrides as Record<string, unknown>);
  if (entries.length > 100) return { ok: false, error: 'Допускается не более 100 индивидуальных цен услуг' };
  const servicePriceOverrides: Record<string, string> = {};
  for (const [serviceId, rawPrice] of entries) {
    if (!serviceId.trim() || serviceId.length > 120 || typeof rawPrice !== 'string' || !/^\d{1,15}$/.test(rawPrice)) {
      return { ok: false, error: 'Цена каждой услуги должна быть целым неотрицательным количеством тиынов' };
    }
    try {
      const amount = BigInt(rawPrice);
      if (amount > 999999999999999n) return { ok: false, error: 'Индивидуальная цена превышает допустимое значение' };
      servicePriceOverrides[serviceId] = amount.toString();
    } catch {
      return { ok: false, error: 'Некорректная индивидуальная цена услуги' };
    }
  }

  const notes = raw.notes == null || raw.notes === '' ? null : raw.notes;
  if (notes !== null && (typeof notes !== 'string' || notes.trim().length > 3000)) {
    return { ok: false, error: 'Примечания должны быть текстом не длиннее 3000 символов' };
  }

  return {
    ok: true,
    terms: {
      currency: 'KZT',
      paymentTermDays,
      commissionBps,
      settlementCycle: settlementCycle as PartnerAgreementSettlementCycle,
      fulfillmentMethod: fulfillmentMethod as PartnerAgreementFulfillmentMethod,
      standardTurnaroundValue: turnaroundValue,
      standardTurnaroundUnit: turnaroundUnit as PartnerAgreementTerms['standardTurnaroundUnit'],
      servicePriceOverrides,
      notes: typeof notes === 'string' ? notes.trim() || null : null,
    },
  };
}
