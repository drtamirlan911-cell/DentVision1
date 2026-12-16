import { mergeClinicSettings, type ClinicSettingsPayload } from '../clinics/clinicSettings.js';
import { hasDiagnosticBookingTimeConflict, type DiagnosticBookedSlot } from './diagnosticBookingSlots.js';

export const DIAGNOSTIC_BOOKING_TIMEZONE = 'Asia/Almaty';
const ALLOWED_SLOT_STEPS = new Set([10, 15, 20, 30, 60]);
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

type JsonRecord = Record<string, unknown>;

export interface ResolvedDiagnosticBookingSchedule {
  configured: boolean;
  enabled: boolean;
  valid: boolean;
  settings: ClinicSettingsPayload | null;
  error?: string;
}

export interface DiagnosticBookingAvailability {
  dateValid: boolean;
  workingDay: boolean;
  slots: string[];
  timezone: string;
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function minutes(value: string): number {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + mins;
}

function formatTime(total: number): string {
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function validDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T12:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function localDateTime(now: Date, timezone: string): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: [values.year, values.month, values.day].join('-'),
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

export function resolveDiagnosticBranchBookingSchedule(branchSettings: unknown): ResolvedDiagnosticBookingSchedule {
  if (!isRecord(branchSettings) || !isRecord(branchSettings.onlineBooking)) {
    return { configured: false, enabled: false, valid: true, settings: null };
  }

  const raw = branchSettings.onlineBooking;
  const settings = mergeClinicSettings(raw as ClinicSettingsPayload);
  const workStart = String(settings.workStart || '');
  const workEnd = String(settings.workEnd || '');
  const days = raw.workDays;
  const slotStep = Number(settings.bookingSlotMinutes);
  const timezone = String(settings.timezone || DIAGNOSTIC_BOOKING_TIMEZONE);
  const lunchStart = String(settings.lunchStart || '');
  const lunchEnd = String(settings.lunchEnd || '');

  let error: string | undefined;
  if (typeof raw.enabled !== 'boolean') error = 'Укажите, включена ли онлайн-запись';
  else if (!TIME_PATTERN.test(workStart) || !TIME_PATTERN.test(workEnd) || minutes(workStart) >= minutes(workEnd)) {
    error = 'Проверьте время начала и окончания рабочего дня';
  } else if (!Array.isArray(days) || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    error = 'Некорректно указаны рабочие дни';
  } else if (raw.enabled === true && days.length === 0) {
    error = 'Для онлайн-записи выберите хотя бы один рабочий день';
  } else if (!ALLOWED_SLOT_STEPS.has(slotStep)) {
    error = 'Шаг записи должен составлять 10, 15, 20, 30 или 60 минут';
  } else if ((lunchStart && !lunchEnd) || (!lunchStart && lunchEnd)
    || (lunchStart && (!TIME_PATTERN.test(lunchStart) || !TIME_PATTERN.test(lunchEnd)))) {
    error = 'Укажите оба времени перерыва или очистите оба поля';
  } else if (lunchStart && (minutes(lunchStart) >= minutes(lunchEnd)
    || minutes(lunchStart) < minutes(workStart)
    || minutes(lunchEnd) > minutes(workEnd))) {
    error = 'Перерыв должен находиться внутри рабочего дня';
  } else {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    } catch {
      error = 'Укажите корректный часовой пояс';
    }
  }

  return {
    configured: true,
    enabled: raw.enabled === true,
    valid: !error,
    settings,
    ...(error ? { error } : {}),
  };
}

export function validateDiagnosticBranchBookingScheduleSettings(value: unknown): { valid: true } | { valid: false; error: string } {
  if (!isRecord(value) || value.onlineBooking === undefined) return { valid: true };
  const schedule = resolveDiagnosticBranchBookingSchedule(value);
  return schedule.valid ? { valid: true } : { valid: false, error: schedule.error || 'Некорректное расписание онлайн-записи' };
}

export function buildDiagnosticBookingAvailability(input: {
  date: string;
  durationMin: number | null | undefined;
  schedule: ResolvedDiagnosticBookingSchedule;
  occupied?: readonly DiagnosticBookedSlot[];
  now?: Date;
}): DiagnosticBookingAvailability {
  const timezone = input.schedule.settings?.timezone || DIAGNOSTIC_BOOKING_TIMEZONE;
  const dateValid = validDateString(input.date);
  const empty = { dateValid, workingDay: false, slots: [], timezone };
  if (!input.schedule.configured || !input.schedule.valid || !input.schedule.enabled || !dateValid) return empty;

  const settings = input.schedule.settings!;
  const date = new Date(input.date + 'T12:00:00.000Z');
  const day = date.getUTCDay() || 7;
  const workDays = Array.isArray(settings.workDays) ? settings.workDays : [];
  if (!workDays.includes(day)) return empty;

  const start = minutes(String(settings.workStart));
  const end = minutes(String(settings.workEnd));
  const step = Number(settings.bookingSlotMinutes) || 30;
  const durationValue = Number(input.durationMin);
  const duration = Number.isFinite(durationValue) && durationValue > 0
    ? Math.min(Math.ceil(durationValue), 24 * 60)
    : Number(settings.defaultAppointmentDuration) || 30;
  const lunchStart = settings.lunchStart ? minutes(String(settings.lunchStart)) : null;
  const lunchEnd = settings.lunchEnd ? minutes(String(settings.lunchEnd)) : null;
  const current = localDateTime(input.now || new Date(), timezone);
  const slots: string[] = [];

  if (input.date < current.date) return { dateValid: true, workingDay: true, slots, timezone };

  for (let startAt = start; startAt + duration <= end; startAt += step) {
    const endAt = startAt + duration;
    if (lunchStart !== null && lunchEnd !== null && startAt < lunchEnd && endAt > lunchStart) continue;
    if (input.date === current.date && startAt <= current.minute) continue;
    const candidate = formatTime(startAt);
    if (hasDiagnosticBookingTimeConflict(input.occupied || [], candidate, duration)) continue;
    slots.push(candidate);
  }

  return { dateValid: true, workingDay: true, slots, timezone };
}

export function isDiagnosticBookingTimeAllowed(input: {
  date: string;
  time: string;
  durationMin: number | null | undefined;
  schedule: ResolvedDiagnosticBookingSchedule;
  now?: Date;
}): boolean {
  if (!TIME_PATTERN.test(input.time)) return false;
  const availability = buildDiagnosticBookingAvailability({
    date: input.date,
    durationMin: input.durationMin,
    schedule: input.schedule,
    occupied: [],
    now: input.now,
  });
  return availability.dateValid && availability.workingDay && availability.slots.includes(input.time);
}
