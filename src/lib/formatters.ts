/**
 * Currency formatting for the Kazakhstan product locale.
 *
 * API monetary amounts are stored in tiyn (minor units). Keep them as BigInt
 * and insert locale-aware grouping/decimal separators without converting
 * financial values through an imprecise JavaScript Number.
 */
const KZT_LOCALE = 'ru-KZ';

const kztIntegerFormatter = new Intl.NumberFormat(KZT_LOCALE, {
  style: 'currency',
  currency: 'KZT',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const decimalSeparator = new Intl.NumberFormat(KZT_LOCALE, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
  .formatToParts(1.1)
  .find((part) => part.type === 'decimal')?.value ?? ',';

const minusSign = new Intl.NumberFormat(KZT_LOCALE)
  .formatToParts(-1)
  .find((part) => part.type === 'minusSign')?.value ?? '-';

export function formatKztMinor(value: string | number | bigint | null | undefined): string {
  let minor: bigint;
  try {
    minor = BigInt(String(value ?? '0'));
  } catch {
    return '—';
  }

  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n).padStart(2, '0').replace(/0+$/, '');

  const parts = kztIntegerFormatter.formatToParts(whole);
  if (fraction) {
    let lastNumberPart = -1;
    for (let index = 0; index < parts.length; index += 1) {
      if (parts[index].type === 'integer' || parts[index].type === 'group') {
        lastNumberPart = index;
      }
    }
    parts.splice(
      lastNumberPart + 1,
      0,
      { type: 'decimal', value: decimalSeparator },
      { type: 'fraction', value: fraction },
    );
  }

  return `${negative ? minusSign : ''}${parts.map((part) => part.value).join('')}`;
}

/** Formats a decimal amount already expressed in tenge, not tiyn. */
export function formatKztAmount(value: string | number | null | undefined): string {
  const normalized = String(value ?? '').trim().replace(/\\s+/g, '').replace(',', '.');
  const match = /^(-?)(\\d+)(?:\\.(\\d{1,2}))?$/.exec(normalized);
  if (!match) return '—';

  try {
    const whole = BigInt(match[2]);
    const fraction = BigInt((match[3] ?? '').padEnd(2, '0') || '0');
    const absoluteMinor = whole * 100n + fraction;
    return formatKztMinor(match[1] === '-' ? -absoluteMinor : absoluteMinor);
  } catch {
    return '—';
  }
}

/** Integer-tenge display for non-ledger price estimates. */
export function formatKztRounded(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return formatKztAmount(String(Math.round(value)));
}
