import { describe, expect, it } from 'vitest';
import { getAppointmentPaymentAmount } from './appointmentPaymentAmount';

describe('getAppointmentPaymentAmount', () => {
  it.each([null, undefined, '', '   ', 0, '0', -1, '-25', Number.NaN, Number.POSITIVE_INFINITY, true, {}])(
    'rejects an unavailable or invalid amount: %s',
    (value) => {
      expect(getAppointmentPaymentAmount(value)).toBeNull();
    },
  );

  it.each([
    [1, 1],
    [1250, 1250],
    ['1250', 1250],
    ['1250.50', 1250.5],
    [' 250.25 ', 250.25],
  ])('accepts a positive amount %s', (value, expected) => {
    expect(getAppointmentPaymentAmount(value)).toBe(expected);
  });
});
