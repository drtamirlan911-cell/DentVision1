/**
 * Returns a safe, positive appointment amount for cashier collection.
 * Missing, blank, non-numeric, zero and negative prices must never start a payment.
 */
export function getAppointmentPaymentAmount(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;

  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}
