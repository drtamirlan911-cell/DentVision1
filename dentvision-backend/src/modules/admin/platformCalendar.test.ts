import { describe, expect, it } from 'vitest';
import { startOfNextZonedDay, startOfZonedDay, startOfZonedMonth } from './platformCalendar.js';

describe('platform calendar boundaries', () => {
  it('uses Almaty local midnight rather than UTC midnight', () => {
    const now = new Date('2026-12-15T04:00:00.000Z');
    expect(startOfZonedDay(now, 'Asia/Almaty').toISOString()).toBe('2026-12-14T19:00:00.000Z');
    expect(startOfNextZonedDay(now, 'Asia/Almaty').toISOString()).toBe('2026-12-15T19:00:00.000Z');
  });

  it('normalizes the last day of a month and year before resolving the next midnight', () => {
    const almatyLastDay = new Date('2026-12-31T18:59:59.999Z');
    expect(startOfNextZonedDay(almatyLastDay, 'Asia/Almaty').toISOString())
      .toBe('2026-12-31T19:00:00.000Z');

    const almatyNewYear = new Date('2027-01-01T18:59:59.999Z');
    expect(startOfNextZonedDay(almatyNewYear, 'Asia/Almaty').toISOString())
      .toBe('2027-01-01T19:00:00.000Z');
  });

  it('calculates month start using the same configured timezone', () => {
    const now = new Date('2026-12-15T04:00:00.000Z');
    expect(startOfZonedMonth(now, 'Asia/Almaty').toISOString()).toBe('2026-11-30T19:00:00.000Z');
  });

  it('preserves local calendar boundaries across a DST-shortened day', () => {
    const now = new Date('2026-03-29T12:00:00.000Z');
    expect(startOfZonedDay(now, 'Europe/Berlin').toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(startOfNextZonedDay(now, 'Europe/Berlin').toISOString()).toBe('2026-03-29T22:00:00.000Z');
  });

  it('supports other timezones with daylight-saving changes', () => {
    const now = new Date('2026-07-15T12:00:00.000Z');
    const start = startOfZonedDay(now, 'Europe/Berlin');
    expect(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(start)).toContain('00:00');
  });
});
