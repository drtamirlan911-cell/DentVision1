import { describe, expect, it } from 'vitest';
import { buildDiagnosticBookingAvailability, isDiagnosticBookingTimeAllowed, resolveDiagnosticBranchBookingSchedule } from './diagnosticBookingSchedule.js';

const settings = {
  onlineBooking: {
    enabled: true, timezone: 'Asia/Almaty', workStart: '09:00', workEnd: '18:00',
    workDays: [1, 2, 3, 4, 5, 6], lunchStart: '13:00', lunchEnd: '14:00',
    bookingSlotMinutes: 30, defaultAppointmentDuration: 30,
  },
};

describe('diagnostic branch online booking schedule', () => {
  it('keeps an unset schedule in legacy manual-time mode', () => {
    expect(resolveDiagnosticBranchBookingSchedule({})).toMatchObject({ configured: false, enabled: false, valid: true });
  });
  it('validates work hours and rejects malformed intervals', () => {
    expect(resolveDiagnosticBranchBookingSchedule(settings)).toMatchObject({ configured: true, enabled: true, valid: true });
    expect(resolveDiagnosticBranchBookingSchedule({ onlineBooking: { ...settings.onlineBooking, workEnd: '08:00' } })).toMatchObject({ configured: true, valid: false });
    expect(resolveDiagnosticBranchBookingSchedule({ onlineBooking: { ...settings.onlineBooking, workDays: [] } })).toMatchObject({ configured: true, valid: false });
  });
  it('excludes lunch and starts that cannot fit a long study', () => {
    const schedule = resolveDiagnosticBranchBookingSchedule(settings);
    const result = buildDiagnosticBookingAvailability({ date: '2026-12-17', durationMin: 60, schedule, now: new Date('2026-12-16T07:00:00.000Z') });
    expect(result.workingDay).toBe(true);
    expect(result.slots).toContain('09:00');
    expect(result.slots).not.toContain('12:30');
    expect(result.slots).not.toContain('13:00');
    expect(result.slots).not.toContain('17:30');
  });
  it('returns no slots on closed days and filters past local times', () => {
    const schedule = resolveDiagnosticBranchBookingSchedule(settings);
    expect(buildDiagnosticBookingAvailability({ date: '2026-12-20', durationMin: 30, schedule, now: new Date('2026-12-16T07:00:00.000Z') }).slots).toEqual([]);
    const today = buildDiagnosticBookingAvailability({ date: '2026-12-16', durationMin: 30, schedule, now: new Date('2026-12-16T05:30:00.000Z') });
    expect(today.slots).not.toContain('10:00');
  });
  it('blocks overlapping occupied intervals for long studies', () => {
    const schedule = resolveDiagnosticBranchBookingSchedule(settings);
    const result = buildDiagnosticBookingAvailability({ date: '2026-12-17', durationMin: 60, schedule, occupied: [{ time: '10:00', durationMin: 60 }], now: new Date('2026-12-16T07:00:00.000Z') });
    expect(result.slots).not.toContain('10:00');
    expect(result.slots).not.toContain('10:30');
    expect(result.slots).toContain('11:00');
  });
  it('validates customer-selected time against opening hours and study duration', () => {
    const schedule = resolveDiagnosticBranchBookingSchedule(settings);
    expect(isDiagnosticBookingTimeAllowed({ date: '2026-12-17', time: '12:30', durationMin: 60, schedule, now: new Date('2026-12-16T07:00:00.000Z') })).toBe(false);
    expect(isDiagnosticBookingTimeAllowed({ date: '2026-12-17', time: '17:30', durationMin: 60, schedule, now: new Date('2026-12-16T07:00:00.000Z') })).toBe(false);
    expect(isDiagnosticBookingTimeAllowed({ date: '2026-12-17', time: '11:00', durationMin: 60, schedule, now: new Date('2026-12-16T07:00:00.000Z') })).toBe(true);
  });
});
