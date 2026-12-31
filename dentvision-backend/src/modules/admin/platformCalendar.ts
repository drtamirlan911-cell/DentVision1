export type CalendarParts = { year: number; month: number; day: number };

function datePartsInTimeZone(date: Date, timeZone: string): CalendarParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value('year'), month: value('month'), day: value('day') };
}

function zonedMidnightUtc(year: number, month: number, day: number, timeZone: string): Date {
  const targetAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(targetAsUtc));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const localAsUtc = Date.UTC(
    value('year'), value('month') - 1, value('day'),
    value('hour') % 24, value('minute'), value('second'),
  );
  const offsetMs = localAsUtc - targetAsUtc;
  const result = new Date(targetAsUtc - offsetMs);

  // Validate the intended wall-clock boundary. If a timezone has an unusual
  // midnight transition, fail rather than silently report an incorrect day.
  const actual = datePartsInTimeZone(result, timeZone);
  if (actual.year !== year || actual.month !== month || actual.day !== day) {
    throw new Error(`Unable to resolve midnight for ${year}-${month}-${day} in ${timeZone}`);
  }
  return result;
}

export function startOfZonedDay(date: Date, timeZone = 'Asia/Almaty'): Date {
  const { year, month, day } = datePartsInTimeZone(date, timeZone);
  return zonedMidnightUtc(year, month, day, timeZone);
}

export function startOfNextZonedDay(date: Date, timeZone = 'Asia/Almaty'): Date {
  const start = startOfZonedDay(date, timeZone);
  // Advance the local calendar date using UTC date arithmetic so month/year
  // rollover is normalized before zonedMidnightUtc validates the wall clock.
  // Adding 24 hours to the instant would be wrong across DST transitions.
  const { year, month, day } = datePartsInTimeZone(start, timeZone);
  const nextCalendarDate = new Date(Date.UTC(year, month - 1, day + 1));
  return zonedMidnightUtc(
    nextCalendarDate.getUTCFullYear(),
    nextCalendarDate.getUTCMonth() + 1,
    nextCalendarDate.getUTCDate(),
    timeZone,
  );
}

export function startOfZonedMonth(date: Date, timeZone = 'Asia/Almaty'): Date {
  const { year, month } = datePartsInTimeZone(date, timeZone);
  return zonedMidnightUtc(year, month, 1, timeZone);
}
