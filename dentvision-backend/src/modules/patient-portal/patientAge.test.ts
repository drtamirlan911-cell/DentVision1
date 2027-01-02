import { describe, expect, it } from 'vitest';
import { isAdultPatient } from './patientAge.js';

describe('isAdultPatient', () => {
  const asOf = new Date('2026-12-27T12:00:00.000Z');

  it('returns false for missing, invalid or future birth dates', () => {
    expect(isAdultPatient(null, asOf)).toBe(false);
    expect(isAdultPatient(undefined, asOf)).toBe(false);
    expect(isAdultPatient('not-a-date', asOf)).toBe(false);
    expect(isAdultPatient('2030-01-01', asOf)).toBe(false);
  });

  it('uses the exact eighteenth birthday boundary', () => {
    expect(isAdultPatient('2008-12-28', asOf)).toBe(false);
    expect(isAdultPatient('2008-12-27', asOf)).toBe(true);
    expect(isAdultPatient('2000-01-01', asOf)).toBe(true);
  });
});
