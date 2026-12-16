export interface DiagnosticBookedSlot {
  time: string;
  durationMin: number | null | undefined;
}

function toMinuteOfDay(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function positiveDuration(value: number | null | undefined, fallback: number): number {
  const duration = Number(value);
  return Number.isFinite(duration) && duration > 0 ? Math.min(Math.ceil(duration), 24 * 60) : fallback;
}

/**
 * Detect overlapping diagnostic booking intervals in one center/branch/day.
 * The caller must scope the database query to that same center, branch and day.
 */
export function hasDiagnosticBookingTimeConflict(
  existing: readonly DiagnosticBookedSlot[],
  requestedTime: string,
  requestedDurationMin: number | null | undefined,
): boolean {
  const requestedStart = toMinuteOfDay(requestedTime);
  if (requestedStart === null) return true;
  const requestedEnd = requestedStart + positiveDuration(requestedDurationMin, 30);

  return existing.some((booking) => {
    const existingStart = toMinuteOfDay(booking.time);
    if (existingStart === null) return true;
    const existingEnd = existingStart + positiveDuration(booking.durationMin, 30);
    return requestedStart < existingEnd && existingStart < requestedEnd;
  });
}
