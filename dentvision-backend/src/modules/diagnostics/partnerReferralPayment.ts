import { parseTengeToMinor } from '../../lib/money.js';

export type PartnerReferralPaymentCostResult =
  | { ok: true; amountMinor: bigint; costTenge: string }
  | { ok: false; code: 'INVALID_AMOUNT' | 'PARTNER_AGREED_PRICE_MISMATCH'; error: string };

function formatMinor(amountMinor: bigint): string {
  const whole = amountMinor / 100n;
  const fraction = String(amountMinor % 100n).padStart(2, '0');
  return String(whole) + '.' + fraction;
}

function toMinor(value: unknown): bigint | null {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') return null;
  try {
    const raw = String(value).trim();
    if (!raw) return null;
    return parseTengeToMinor(raw);
  } catch { return null; }
}

/**
 * A partner-agreed price snapshot is authoritative. A cashier may omit the
 * amount (the snapshot is applied automatically) or repeat the same amount,
 * but cannot silently replace the bilateral price. Legacy referrals without
 * a snapshot retain their existing negotiated-cost behaviour.
 */
export function resolvePartnerReferralPaymentCost(input: {
  requestedCost?: unknown;
  existingCost?: unknown;
  priceMinorSnapshot?: bigint | null;
  allowZero: boolean;
}): PartnerReferralPaymentCostResult {
  let amountMinor: bigint | null;
  if (input.priceMinorSnapshot !== undefined && input.priceMinorSnapshot !== null) {
    if (input.priceMinorSnapshot < 0n) return { ok: false, code: 'INVALID_AMOUNT', error: 'Снимок согласованной цены повреждён.' };
    amountMinor = input.priceMinorSnapshot;
    if (input.requestedCost !== undefined) {
      const requested = toMinor(input.requestedCost);
      if (requested === null) return { ok: false, code: 'INVALID_AMOUNT', error: 'Некорректная сумма: используйте не более двух знаков после запятой.' };
      if (requested !== amountMinor) return {
        ok: false,
        code: 'PARTNER_AGREED_PRICE_MISMATCH',
        error: 'Сумма отличается от цены, зафиксированной в партнёрском соглашении. Измените условия отдельным согласованием, а не в кассе.',
      };
    }
  } else {
    const source = input.requestedCost !== undefined ? input.requestedCost : (input.existingCost ?? '0');
    amountMinor = toMinor(source);
  }
  if (amountMinor === null || amountMinor < 0n || (!input.allowZero && amountMinor === 0n)) {
    return {
      ok: false,
      code: 'INVALID_AMOUNT',
      error: input.allowZero
        ? 'Некорректная сумма: используйте неотрицательное значение с точностью до тиына.'
        : 'Стоимость должна быть положительной и содержать не более двух знаков после запятой.',
    };
  }
  return { ok: true, amountMinor, costTenge: formatMinor(amountMinor) };
}