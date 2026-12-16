import { describe, expect, it } from 'vitest';
import { hasDiagnosticBookingTimeConflict } from './diagnosticBookingSlots.js';

describe('diagnostic appointment interval conflicts', () => {
  it('rejects overlaps even when the start times differ', () => {
    expect(hasDiagnosticBookingTimeConflict(
      [{ time: '10:00', durationMin: 60 }],
      '10:30',
      30,
    )).toBe(true);
    expect(hasDiagnosticBookingTimeConflict(
      [{ time: '10:30', durationMin: 30 }],
      '10:00',
      60,
    )).toBe(true);
  });

  it('allows adjacent intervals when one appointment ends exactly as the next starts', () => {
    expect(hasDiagnosticBookingTimeConflict(
      [{ time: '10:00', durationMin: 30 }],
      '10:30',
      30,
    )).toBe(false);
  });

  it('uses a safe default for missing durations and rejects malformed times', () => {
    expect(hasDiagnosticBookingTimeConflict([{ time: '10:00', durationMin: null }], '10:15', 15)).toBe(true);
    expect(hasDiagnosticBookingTimeConflict([], '25:00', 30)).toBe(true);
  });

  it('supports late-day intervals and caps pathological durations', () => {
    expect(hasDiagnosticBookingTimeConflict([{ time: '23:30', durationMin: 30 }], '23:45', 15)).toBe(true);
    expect(hasDiagnosticBookingTimeConflict([{ time: '10:00', durationMin: 1440 }], '20:00', 15)).toBe(true);
  });
});
