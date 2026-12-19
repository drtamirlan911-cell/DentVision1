/**
 * Parse payout amounts already expressed in minor currency units.
 *
 * JSON numbers above Number.MAX_SAFE_INTEGER may already be rounded before
 * reaching the API. Prefer decimal strings for large minor-unit amounts and
 * accept numeric input only when it is an exact safe integer.
 */
export function parsePayoutAmountMinor(value: unknown): bigint {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('amountMinor must be a safe integer or a decimal integer string');
    }
    return BigInt(value);
  }

  if (typeof value === 'string') {
    const normalized = value.trim();
    if (!/^\d+$/.test(normalized)) {
      throw new TypeError('amountMinor must be a non-negative decimal integer string');
    }
    return BigInt(normalized);
  }

  throw new TypeError('amountMinor must be a safe integer or a decimal integer string');
}
