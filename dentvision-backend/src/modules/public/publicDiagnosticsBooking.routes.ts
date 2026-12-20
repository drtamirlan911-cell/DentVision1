import { safeErrorKind } from '../../lib/safeError.js';
import { createMedicalLabPublicStatusCredential, verifyMedicalLabPublicStatusCredential } from './medicalLabPublicStatusAccess.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import prisma from '../../lib/prisma.js';
import { uid } from '../../lib/helpers.js';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';
import { parseTengeToMinor } from '../../lib/money.js';
import { authenticate } from '../../middleware/auth.js';
import { emit } from '../../lib/events.js';
import { getCenter, listLaboratories } from '../diagnostics/diagnostics.service.js';
import {
  isPublicMedicalLabOrderableTest,
  normalizeMedicalLabPublicCustomerName,
  normalizeMedicalLabPublicPhone,
  resolvePublicMedicalLabBranch,
} from '../lab/medicalLabPublicIntake.js';
import {
  centerBookingScopeWhere,
  resolveCenterBookingAccess,
  hasCenterBookingWriteAccess,
  hasCenterBookingStaffWriteAccess,
  hasCenterBookingFinanceReadAccess,
  hasCenterBookingFinanceManageAccess,
  resolveCenterBookingCreateBranch,
  resolvePublicCenterBookingBranch,
} from './diagnosticCenterBookingAccess.js';
import { authorizeDiagnosticCenterStatusTransition, canReadDiagnosticCenterClinicalDetail } from '../diagnostics/diagnosticCenterWorkflow.js';
import {
  canManageDiagnosticEncounterAssignments,
  canCancelDiagnosticCenterEncounter,
  canAmendDiagnosticCenterResult,
  validateDiagnosticResultAmendmentReason,
  diagnosticEncounterBookingStatus,
  normalizeEncounterAssignmentId,
  validateDiagnosticCenterReport,
  validateDiagnosticResultDelivery,
  type DiagnosticCenterEncounterStatus,
} from './diagnosticCenterEncounterWorkflow.js';
import { writeAuditLog } from '../compliance/audit.service.js';
import { hasDiagnosticBookingTimeConflict } from './diagnosticBookingSlots.js';
import { buildDiagnosticBookingAvailability, isDiagnosticBookingTimeAllowed, resolveDiagnosticBranchBookingSchedule } from './diagnosticBookingSchedule.js';

type AuthRequest = any;

/** Log only Prisma classification metadata; never error messages, SQL values or PHI. */
function safeDatabaseErrorContext(error: unknown): Record<string, string> {
  if (!error || typeof error !== 'object') return { name: 'NonError' };
  const candidate = error as { name?: unknown; code?: unknown; meta?: unknown; message?: unknown; stack?: unknown };
  const meta = candidate.meta && typeof candidate.meta === 'object'
    ? candidate.meta as Record<string, unknown>
    : {};
  const context: Record<string, string> = {
    name: typeof candidate.name === 'string' ? candidate.name : 'UnknownError',
  };
  if (typeof candidate.code === 'string') context.code = candidate.code;
  if (typeof meta.modelName === 'string') context.modelName = meta.modelName;
  if (typeof meta.field_name === 'string') context.field = meta.field_name;
  if (typeof meta.target === 'string') context.target = meta.target;
  else if (Array.isArray(meta.target)) {
    const fields = meta.target.filter((value): value is string => typeof value === 'string');
    if (fields.length) context.target = fields.join(',');
  }

  // Convert only fixed-shape TypeError messages to safe symbolic hints.
  if (typeof candidate.message === 'string') {
    const message = candidate.message;
    const readPrefixes = ["Cannot read properties of undefined (reading '", "Cannot read properties of null (reading '"];
    const readSuffix = "')";
    const readPrefix = readPrefixes.find((prefix) => message.startsWith(prefix));
    if (readPrefix && message.endsWith(readSuffix)) {
      const property = message.slice(readPrefix.length, -readSuffix.length);
      if (/^[A-Za-z_$][\w$]*$/.test(property)) {
        context.typeError = `read-${readPrefix.includes('undefined') ? 'undefined' : 'null'}-${property}`;
      }
    } else if (message.endsWith(' is not a function')) {
      const target = message.slice(0, -' is not a function'.length);
      if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(target)) context.typeError = `not-callable-${target}`;
    }
  }

  // Retain only known source-file frames: no exception text, SQL values, URLs, or PHI.
  if (typeof candidate.stack === 'string') {
    const allowedFiles = [
      'src/modules/public/publicDiagnosticsBooking.routes.ts',
      'src/modules/diagnostics/diagnosticCenterEncounterWorkflow.ts',
      'src/modules/compliance/audit.service.ts',
    ];
    const frames = candidate.stack.split('\n').slice(1, 6)
      .map((frame) => frame.trim().replace(/^at /, ''))
      .filter((frame) => allowedFiles.some((file) => frame.includes(file)))
      .slice(0, 3);
    if (frames.length) context.frames = frames.join(' <- ');
  }
  return context;
}

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Слишком много заявок. Подождите минуту.' },
});

const trackingLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Слишком много запросов. Подождите минуту.' },
});

const walkInLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Слишком много регистраций за минуту. Подождите немного.' },
});

export const publicDiagnosticsBookingRouter = Router();

/** Materialize a standalone RIS case from a centre-owned booking inside its write transaction. */
async function ensureDirectDiagnosticEncounter(
  tx: any,
  booking: any,
  actorUserId: string | null,
) {
  if (!booking || !['PUBLIC_ONLINE', 'WALK_IN'].includes(String(booking.source || ''))) return null;
  if (!booking.centerId || !booking.studyId) throw new Error('Самостоятельный визит не связан с центром и исследованием');

  const existing = await tx.diagnosticCenterEncounter.findUnique({ where: { bookingId: booking.id } });
  if (existing) return existing;

  const study = await tx.diagnosticStudy.findFirst({
    where: { id: booking.studyId, centerId: booking.centerId },
    select: { id: true, name: true },
  });
  if (!study) throw new Error('Исследование не принадлежит этому диагностическому центру');

  const scheduledAt = booking.date instanceof Date && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(booking.time || ''))
    ? new Date(`${booking.date.toISOString().slice(0, 10)}T${booking.time}:00.000Z`)
    : null;
  const encounter = await tx.diagnosticCenterEncounter.create({
    data: {
      id: uid(),
      bookingId: booking.id,
      centerId: booking.centerId,
      branchId: booking.branchId || null,
      studyId: booking.studyId,
      source: booking.source,
      patientNameSnapshot: booking.patientName,
      patientPhoneSnapshot: booking.patientPhone || null,
      studyNameSnapshot: study.name,
      priceMinorSnapshot: booking.priceMinorSnapshot ?? null,
      status: 'ACCEPTED',
      acceptedAt: new Date(),
      scheduledAt,
      operatorUserId: null,
      events: {
        create: {
          id: uid(),
          actorUserId,
          action: 'CREATED_FROM_DIRECT_BOOKING',
          details: {
            source: booking.source,
            branchId: booking.branchId || null,
            scheduledDate: booking.date instanceof Date ? booking.date.toISOString().slice(0, 10) : null,
            scheduledTime: booking.time || null,
          },
        },
      },
    },
  });
  return encounter;
}

function diagnosticEncounterScopeWhere(centerId: string, access: any) {
  if (access.scope === 'branch') return { centerId, branchId: access.branchId };
  if (access.scope === 'assigned') return { centerId, radiologistUserId: access.userId };
  return { centerId };
}

function canManageDiagnosticCenterCancellations(roleKeys: readonly string[]) {
  const roles = new Set(['DIAGNOSTIC_OWNER', 'DIAGNOSTIC_ADMIN', 'DIAGNOSTIC_MANAGER', 'DIAGNOSTIC_OPERATOR', 'DIAGNOSTIC_RECEPTION']);
  return roleKeys.some((key) => roles.has(String(key || '').trim().toUpperCase()));
}

function normalizeDiagnosticEncounterRoleKeys(access: any): string[] {
  return (access?.roleKeys || []).map((key: unknown) => String(key || '').trim().toLowerCase()).filter(Boolean);
}

function normalizePhone(phone: unknown): string {
  return String(phone || '').replace(/\D/g, '');
}

function validDate(value: unknown): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

async function notifyCenterStaff(centerId: string, title: string, message: string) {
  try {
    const [legacy, org] = await Promise.all([
      (prisma as any).diagnosticCenterMember.findMany({ where: { centerId }, select: { userId: true } }),
      prisma.organization.findFirst({
        where: { originalType: 'DiagnosticCenter', originalId: centerId },
        select: { id: true },
      }),
    ]);

    const unified = org
      ? await prisma.person.findMany({ where: { organizationId: org.id }, select: { userId: true } })
      : [];
    const userIds = [...new Set([...legacy, ...unified].map((row: any) => row.userId).filter(Boolean))];
    if (!userIds.length) return;

    await prisma.notification.createMany({
      data: userIds.map((userId) => ({
        id: uid(),
        userId,
        type: 'system',
        title,
        message,
        link: '/diagnostics',
      })),
    });
  } catch (error) {
    console.warn('[Diagnostics] center notification failed', safeErrorKind(error));
  }
}

/** Public availability is branch-scoped and contains no patient information. */
publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/availability', trackingLimiter, async (req, res) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const studyId = String(req.query.studyId || '').trim();
    const date = String(req.query.date || '').trim();
    const requestedBranchId = String(req.query.branchId || '').trim() || undefined;
    if (!centerId || !studyId || !validDate(date)) return res.status(400).json({ ok: false, error: 'Укажите центр, исследование и дату YYYY-MM-DD' });
    const center = await getCenter(centerId);
    if (!center) return res.status(404).json({ ok: false, error: 'Диагностический центр не найден' });
    const study = center.studies.find((candidate) => candidate.id === studyId);
    if (!study) return res.status(404).json({ ok: false, error: 'Исследование недоступно в выбранном центре' });
    const branchResolution = await resolvePublicCenterBookingBranch(centerId, requestedBranchId);
    if (branchResolution.ok === false) return res.status(409).json({ ok: false, error: 'Выберите активный филиал', code: branchResolution.reason });
    const branch = branchResolution.branchId
      ? await prisma.branch.findFirst({ where: { id: branchResolution.branchId, active: true }, select: { settings: true } })
      : null;
    const schedule = resolveDiagnosticBranchBookingSchedule(branch?.settings);
    if (!schedule.configured) return res.json({ ok: true, data: { date, branchId: branchResolution.branchId, scheduleConfigured: false, onlineBookingEnabled: false, slots: [] } });
    if (!schedule.valid) return res.status(409).json({ ok: false, error: 'Расписание филиала требует корректировки', code: 'BOOKING_SCHEDULE_INVALID' });
    if (!schedule.enabled) return res.json({ ok: true, data: { date, branchId: branchResolution.branchId, scheduleConfigured: true, onlineBookingEnabled: false, slots: [], workingDay: false } });

    const dayStart = new Date(date + 'T00:00:00.000Z');
    const dayEnd = new Date(date + 'T23:59:59.999Z');
    const occupied = await prisma.diagnosticBooking.findMany({
      where: { centerId, branchId: branchResolution.branchId, date: { gte: dayStart, lte: dayEnd }, status: { in: ['pending', 'confirmed', 'in_progress'] } },
      select: { time: true, durationMin: true },
    });
    const availability = buildDiagnosticBookingAvailability({ date, durationMin: study.durationMin, schedule, occupied });
    return res.json({ ok: true, data: {
      date,
      branchId: branchResolution.branchId,
      scheduleConfigured: true,
      onlineBookingEnabled: true,
      workingDay: availability.workingDay,
      timezone: availability.timezone,
      slotMinutes: schedule.settings?.bookingSlotMinutes || 30,
      slots: availability.slots,
    } });
  } catch (error) {
    console.error('[Public] diagnostic availability', safeDatabaseErrorContext(error));
    return res.status(500).json({ ok: false, error: 'Не удалось проверить свободное время' });
  }
});

/** Public diagnostic order. Creates a real DiagnosticBooking; no medical data is accepted. */
publicDiagnosticsBookingRouter.post('/diagnostics/order', limiter, async (req, res) => {
  try {
    const body = req.body || {};
    const centerId = String(body.centerId || '').trim();
    const studyId = String(body.studyId || '').trim();
    const patientName = String(body.patientName || '').trim();
    const patientPhone = normalizePhone(body.patientPhone || body.phone);
    const date = String(body.date || '').trim();
    const time = String(body.time || '').trim();
    const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;
    const privacyNoticeAccepted = body.privacyNoticeAccepted === true;
    if (!privacyNoticeAccepted) {
      return res.status(400).json({ ok: false, error: 'Подтвердите согласие на обработку контактных данных для записи' });
    }

    if (!centerId || !studyId || !patientName || !patientPhone || !validDate(date) || !time) {
      return res.status(400).json({ ok: false, error: 'Заполните исследование, ФИО, телефон, дату и время' });
    }
    if (patientName.length < 2 || patientName.length > 120) {
      return res.status(400).json({ ok: false, error: 'Некорректное ФИО' });
    }
    if (patientPhone.length < 10 || patientPhone.length > 15) {
      return res.status(400).json({ ok: false, error: 'Некорректный номер телефона' });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return res.status(400).json({ ok: false, error: 'Некорректное время' });
    }

    const center = await getCenter(centerId);
    if (!center) return res.status(404).json({ ok: false, error: 'Диагностический центр не найден или не принимает публичные заявки' });
    const study = center.studies.find((candidate) => candidate.id === studyId);
    if (!study) return res.status(404).json({ ok: false, error: 'Исследование недоступно в выбранном центре' });
    const requestedBranchId = String(body.branchId || '').trim() || undefined;
    const branchResolution = await resolvePublicCenterBookingBranch(centerId, requestedBranchId);
    if (branchResolution.ok === false) {
      return res.status(409).json({
        ok: false,
        error: branchResolution.reason === 'BRANCH_REQUIRED'
          ? 'Выберите филиал диагностического центра для записи'
          : 'Выбранный филиал больше недоступен',
        code: branchResolution.reason,
      });
    }
    const branch = branchResolution.branchId
      ? await prisma.branch.findFirst({ where: { id: branchResolution.branchId, active: true }, select: { settings: true } })
      : null;
    const bookingSchedule = resolveDiagnosticBranchBookingSchedule(branch?.settings);
    if (bookingSchedule.configured) {
      if (!bookingSchedule.valid) return res.status(409).json({ ok: false, error: 'Расписание филиала требует корректировки', code: 'BOOKING_SCHEDULE_INVALID' });
      if (!bookingSchedule.enabled) return res.status(403).json({ ok: false, error: 'Онлайн-запись временно отключена этим филиалом', code: 'ONLINE_BOOKING_DISABLED' });
      if (!isDiagnosticBookingTimeAllowed({ date, time, durationMin: study.durationMin, schedule: bookingSchedule })) {
        return res.status(409).json({ ok: false, error: 'Выбранное время не входит в рабочее расписание или уже прошло', code: 'BOOKING_TIME_OUTSIDE_SCHEDULE' });
      }
    }

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);
    if (Number.isNaN(dayStart.getTime())) return res.status(400).json({ ok: false, error: 'Некорректная дата' });
    if (dayStart < new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z')) {
      return res.status(400).json({ ok: false, error: 'Нельзя выбрать прошедшую дату' });
    }

    const slotLockKey = `diagnostics-booking:${centerId}:${branchResolution.branchId || 'unassigned'}:${date}`;
    const bookingOutcome = await prisma.$transaction(async (tx) => {
      // Serialize the selected branch/day so interval-overlapping studies cannot race.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${slotLockKey}, 0)) IS NULL AS locked`;
      const occupiedSlots = await tx.diagnosticBooking.findMany({
        where: {
          centerId,
          branchId: branchResolution.branchId,
          date: { gte: dayStart, lte: dayEnd },
          status: { in: ['pending', 'confirmed', 'in_progress'] },
        },
        select: { time: true, durationMin: true },
      });
      if (hasDiagnosticBookingTimeConflict(occupiedSlots, time, study.durationMin)) {
        return { kind: 'conflict' as const };
      }
      const row = await tx.diagnosticBooking.create({
        data: {
          id: uid(),
          centerId,
          studyId,
          patientName,
          patientPhone,
          date: dayStart,
          time,
          durationMin: study.durationMin,
          notes,
          status: 'pending',
          source: 'PUBLIC_ONLINE',
          branchId: branchResolution.branchId,
          priceMinorSnapshot: parseTengeToMinor(String(study.price ?? 0)),
          privacyNoticeAcceptedAt: new Date(),
        },
      });
      return { kind: 'created' as const, row };
    });
    if (bookingOutcome.kind === 'conflict') {
      return res.status(409).json({ ok: false, error: 'Это время уже занято. Выберите другое.' });
    }
    const row = bookingOutcome.row;

    await emit('diagnostics.booking.created', {
      centerId,
      bookingId: row.id,
      status: row.status,
      source: 'PUBLIC_ONLINE',
      branchId: branchResolution.branchId || undefined,
      userId: 'system',
    });

    await notifyCenterStaff(
      centerId,
      'Новая заявка на диагностику',
      'Поступила новая заявка на диагностику. Откройте раздел диагностики для подробностей.',
    );

    return res.status(201).json({
      ok: true,
      data: {
        id: row.id,
        centerId,
        centerName: center.name,
        studyId,
        studyName: study.name,
        price: Number(row.priceMinorSnapshot || 0) / 100,
        priceMinorSnapshot: row.priceMinorSnapshot?.toString() ?? null,
        patientName: row.patientName,
        patientPhone: row.patientPhone,
        date,
        time,
        status: row.status,
        source: row.source,
      },
    });
  } catch (error) {
    console.error('[Public] diagnostics order', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать заявку на исследование' });
  }
});

/** Public booking status is read-only. Phone stays in the POST body and the response is data-minimized. */
publicDiagnosticsBookingRouter.post('/diagnostics/order/:id/status', trackingLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const phone = normalizePhone(req.body?.phone);
    if (!id || phone.length < 10 || phone.length > 15) {
      return res.status(400).json({ ok: false, error: 'Укажите номер заявки и телефон' });
    }

    const booking = await prisma.diagnosticBooking.findFirst({
      where: { id, patientPhone: phone },
      select: {
        id: true,
        date: true,
        time: true,
        status: true,
        center: { select: { name: true, city: true } },
        study: { select: { id: true, name: true, category: true, durationMin: true } },
      },
    });
    if (!booking) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });

    return res.json({
      ok: true,
      data: {
        id: booking.id,
        date: booking.date.toISOString().slice(0, 10),
        time: booking.time,
        status: booking.status,
        center: booking.center,
        study: booking.study,
      },
    });
  } catch (error) {
    console.error('[Public] diagnostics order status', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить статус заявки' });
  }
});

/** Authenticated partner-side catalogue for reception intake. */
publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings/catalog', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!centerId || !access) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к рабочей очереди этого диагностического центра' });
    }
    const studies = await prisma.diagnosticStudy.findMany({
      where: { centerId, active: true },
      select: { id: true, name: true, category: true, price: true, durationMin: true },
      orderBy: { name: 'asc' },
    });
    return res.json({ ok: true, data: { studies } });
  } catch (error) {
    console.error('[Diagnostics] center intake catalogue', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить услуги центра' });
  }
});

/** Reception walk-in: a center-owned intake record with no clinic or referral. */
publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/bookings/walk-in', walkInLimiter, authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    if (!centerId) return res.status(400).json({ ok: false, error: 'centerId обязателен' });
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) {
      return res.status(403).json({ ok: false, error: 'Нужна активная роль владельца, администратора, управляющего, оператора или регистратуры этого центра' });
    }
    // Branch selection is not a write grant. Quality and finance roles may
    // have an organization/branch read scope but cannot register walk-ins.
    if (!hasCenterBookingWriteAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Для регистрации самостоятельного визита требуется эффективное право diagnostics.write' });
    }
    const branchResolution = await resolveCenterBookingCreateBranch(access, req.user);
    if (branchResolution.ok === false) {
      return res.status(409).json({ ok: false, error: 'Выберите активный филиал для регистрации визита', code: branchResolution.reason });
    }

    const body = req.body || {};
    const studyId = String(body.studyId || '').trim();
    const patientName = String(body.patientName || '').trim();
    const patientPhone = normalizePhone(body.patientPhone || body.phone);
    const date = String(body.date || '').trim();
    const time = String(body.time || '').trim();
    const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;
    const privacyNoticeAccepted = body.privacyNoticeAccepted === true;

    if (!privacyNoticeAccepted) {
      return res.status(400).json({ ok: false, error: 'Подтвердите, что пациент уведомлён об обработке данных для записи' });
    }
    if (!studyId || patientName.length < 2 || patientName.length > 120
        || patientPhone.length < 10 || patientPhone.length > 15
        || !validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return res.status(400).json({ ok: false, error: 'Проверьте услугу, ФИО, телефон, дату и время приёма' });
    }

    const center = await prisma.diagnosticCenter.findFirst({
      where: { id: centerId, active: true },
      select: { id: true, name: true },
    });
    if (!center) return res.status(404).json({ ok: false, error: 'Диагностический центр недоступен' });

    const study = await prisma.diagnosticStudy.findFirst({
      where: { id: studyId, centerId, active: true },
      select: { id: true, name: true, price: true, durationMin: true },
    });
    if (!study) return res.status(404).json({ ok: false, error: 'Услуга не принадлежит этому центру или отключена' });

    const visitDate = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(visitDate.getTime())) return res.status(400).json({ ok: false, error: 'Некорректная дата' });
    if (visitDate < new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z')) {
      return res.status(400).json({ ok: false, error: 'Нельзя зарегистрировать визит на прошедшую дату' });
    }
    const visitEnd = new Date(visitDate.getTime() + 24 * 60 * 60 * 1000 - 1);
    const slotLockKey = `diagnostics-booking:${centerId}:${branchResolution.branchId || 'unassigned'}:${date}`;
    const created = await prisma.$transaction(async (tx) => {
      // Share the branch/day lock with public self-booking and check full duration overlap.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${slotLockKey}, 0)) IS NULL AS locked`;
      const occupiedSlots = await tx.diagnosticBooking.findMany({
        where: {
          centerId,
          branchId: branchResolution.branchId,
          date: { gte: visitDate, lte: visitEnd },
          status: { in: ['pending', 'confirmed', 'in_progress'] },
        },
        select: { time: true, durationMin: true },
      });
      if (hasDiagnosticBookingTimeConflict(occupiedSlots, time, study.durationMin)) {
        return { kind: 'conflict' as const };
      }
      const row = await tx.diagnosticBooking.create({
        data: {
          id: uid(),
          centerId,
          studyId,
          patientName,
          patientPhone,
          date: visitDate,
          time,
          durationMin: study.durationMin,
          notes,
          status: 'confirmed',
          source: 'WALK_IN',
          branchId: branchResolution.branchId,
          priceMinorSnapshot: parseTengeToMinor(String(study.price ?? 0)),
          createdByUserId: req.user!.id,
          privacyNoticeAcceptedAt: new Date(),
        },
      });
      const encounter = await ensureDirectDiagnosticEncounter(tx, row, req.user!.id);
      return { kind: 'created' as const, row, encounter };
    });
    if (created.kind === 'conflict') {
      return res.status(409).json({ ok: false, error: 'Это время уже занято в выбранном филиале' });
    }
    const { row, encounter } = created;

    await emit('diagnostics.booking.created', {
      centerId,
      bookingId: row.id,
      status: row.status,
      source: 'WALK_IN',
      branchId: branchResolution.branchId || undefined,
      userId: req.user!.id,
    });
    await notifyCenterStaff(
      centerId,
      'Зарегистрирован пациент без направления',
      'Регистратура добавила самостоятельный визит. Откройте очередь центра для обработки.',
    );

    return res.status(201).json({
      ok: true,
      data: {
        id: row.id,
        centerId,
        centerName: center.name,
        studyId,
        studyName: study.name,
        price: Number(row.priceMinorSnapshot || 0) / 100,
        priceMinorSnapshot: row.priceMinorSnapshot?.toString() ?? null,
        patientName: row.patientName,
        patientPhone: row.patientPhone,
        date,
        time,
        status: row.status,
        source: row.source,
        branchId: row.branchId,
        encounter: encounter ? { id: encounter.id, status: encounter.status } : null,
      },
    });
  } catch (error) {
    console.error('[Diagnostics] center walk-in intake', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось зарегистрировать самостоятельный визит' });
  }
});

publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/bookings', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    if (!centerId) return res.status(400).json({ ok: false, error: 'centerId required' });
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к рабочей очереди этого диагностического центра' });
    }
    const bookingScope = centerBookingScopeWhere(centerId, access);
    const canReadFinance = hasCenterBookingFinanceReadAccess(access);
    const canManageBilling = hasCenterBookingFinanceManageAccess(access);
    const canManageBookings = access.scope !== 'assigned' && hasCenterBookingWriteAccess(access);
    const canReadClinicalDetail = canReadDiagnosticCenterClinicalDetail(access.roleKeys)
      && (access.permissions.includes('diagnostics.read') || access.permissions.includes('*'));
    const canManageAssignments = canManageDiagnosticEncounterAssignments(access.roleKeys)
      && canManageBookings
      && hasCenterBookingStaffWriteAccess(access);
    // Finance-only users see only direct customer bookings. Referral records
    // can contain wider clinic/patient context and are outside their remit.
    const dataScope = {
      ...bookingScope,
      ...(canManageBookings ? {} : { source: { in: ['WALK_IN', 'PUBLIC_ONLINE'] } }),
    };

    const status = String(req.query.status || '').trim();
    const allowedStatuses = new Set(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'declined']);
    if (status && !allowedStatuses.has(status)) {
      return res.status(400).json({ ok: false, error: 'Некорректный статус' });
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

    const bookings = await (prisma as any).diagnosticBooking.findMany({
      where: { ...dataScope, ...(status ? { status } : {}) },
      select: {
        id: true,
        studyId: true,
        patientName: true,
        patientPhone: true,
        date: true,
        time: true,
        durationMin: true,
        notes: true,
        status: true,
        source: true,
        branchId: true,
        priceMinorSnapshot: true,
        createdAt: true,
        updatedAt: true,
        study: { select: { id: true, name: true, category: true, price: true, durationMin: true } },
      },
              encounter: {
          select: {
            id: true,
            status: true,
            operatorUserId: true,
            radiologistUserId: true,
            modalityId: true,
            scheduledAt: true,
            arrivedAt: true,
            startedAt: true,
            completedAt: true,
            deliveredAt: true,
            result: { select: { id: true, conclusion: true, signedAt: true, version: true } },
          },
        },
      orderBy: [{ date: 'asc' }, { time: 'asc' }, { createdAt: 'desc' }],
      take: limit,
    });

    const paymentRows = bookings.length
      ? await prisma.payment.findMany({
          where: { refType: 'diagnostic_booking', refId: { in: bookings.map((booking: any) => booking.id) } },
          select: { id: true, refId: true, status: true, amount: true, meta: true, externalId: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    // Refund totals are finance data. Never expose them to reception, quality
    // or technical users that lack the effective billing.manage capability.
    const refundRows = canManageBilling && paymentRows.length > 0
      ? await prisma.transaction.findMany({
          where: {
            type: 'refund',
            status: 'completed',
            refType: 'payment',
            refId: { in: paymentRows.map((payment) => payment.id) },
          },
          select: { refId: true, amount: true },
        })
      : [];
    const refundedByPayment = new Map<string, bigint>();
    for (const refund of refundRows) {
      const paymentId = String(refund.refId || '');
      if (!paymentId) continue;
      refundedByPayment.set(paymentId, (refundedByPayment.get(paymentId) || 0n) + refund.amount);
    }
    const latestPaymentByBooking = new Map<string, any>();
    for (const payment of paymentRows) {
      const bookingId = String(payment.refId || '');
      if (!bookingId || latestPaymentByBooking.has(bookingId)) continue;
      const meta = payment.meta && typeof payment.meta === 'object' && !Array.isArray(payment.meta)
        ? payment.meta as Record<string, unknown>
        : {};
      const refundedMinor = refundedByPayment.get(payment.id) || 0n;
      latestPaymentByBooking.set(bookingId, {
        id: payment.id,
        status: payment.status,
        amountMinor: payment.amount.toString(),
        ...(canManageBilling ? {
          refundedMinor: refundedMinor.toString(),
          remainingMinor: (payment.amount - refundedMinor).toString(),
        } : {}),
        ...(canReadFinance ? {
          qr: typeof meta.qr === 'string' ? meta.qr : null,
          externalId: payment.externalId,
          createdAt: payment.createdAt,
          providerProvisioning: meta.providerProvisioning && typeof meta.providerProvisioning === 'object'
            ? meta.providerProvisioning
            : null,
          meta: {
            qr: typeof meta.qr === 'string' ? meta.qr : null,
            providerProvisioning: meta.providerProvisioning && typeof meta.providerProvisioning === 'object'
              ? meta.providerProvisioning
              : null,
          },
        } : {}),
      });
    }
    const canReadClinicalResult = Boolean(access.superAdmin) || access.permissions.includes('medical.read');
    const bookingsWithPayment = bookings.map((booking: any) => ({
      ...booking,
      // Finance, quality, reception and technical roles do not receive clinical
      // identifiers or the report conclusion unless medical.read is effective.
      ...(!canReadClinicalDetail ? {
        patientName: 'Клиент самостоятельной записи',
        patientPhone: null,
        notes: null,
      } : {}),
      study: booking.study ? {
        ...booking.study,
        price: canReadFinance ? booking.study.price : null,
      } : null,
      encounter: booking.encounter ? {
        ...booking.encounter,
        result: booking.encounter.result
          ? (canReadClinicalResult
            ? booking.encounter.result
            : { id: booking.encounter.result.id, signedAt: booking.encounter.result.signedAt, version: booking.encounter.result.version })
          : null,
        canSignResult: Boolean(
          access.roleKeys.some((key) => String(key).toUpperCase() === 'RADIOLOGIST')
          && booking.encounter.radiologistUserId === req.user!.id
          && access.permissions.includes('medical.read')
          && access.permissions.includes('diagnostics.write'),
        ),
      } : null,
      priceMinorSnapshot: !canReadFinance || booking.priceMinorSnapshot == null
        ? null
        : booking.priceMinorSnapshot.toString(),
      payment: canReadFinance ? latestPaymentByBooking.get(booking.id) || null : null,
    }));

    const counts = await Promise.all(
      [...allowedStatuses].map(async (value) => [value, await (prisma as any).diagnosticBooking.count({ where: { ...dataScope, status: value } })] as const),
    );

    return res.json({
      ok: true,
      data: {
        bookings: bookingsWithPayment,
        counts: Object.fromEntries(counts),
        branchScope: access.scope === 'branch' ? access.branchId : null,
        accessScope: access.scope,
        capabilities: {
          canManageBilling, canManageBookings, canReadClinicalDetail, canManageAssignments,
          canWorkAssignedEncounters: access.scope === 'assigned',
        },
      },
    });
  } catch (error) {
    console.error('[Diagnostics] center booking inbox', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить заявки' });
  }
});

publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/bookings/:id', authenticate, async (req: AuthRequest, res: any) => {
  let failureStage = 'validate-request';
  try {
    const centerId = String(req.params.centerId || '').trim();
    const id = String(req.params.id || '').trim();
    if (!centerId || !id) return res.status(400).json({ ok: false, error: 'centerId и booking id обязательны' });
    failureStage = 'resolve-center-access';
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к рабочей очереди этого диагностического центра' });
    }
    // A radiologist can operate only on their assigned encounter, not accept,
    // decline or reschedule arbitrary front-desk bookings.
    if (access.scope === 'assigned' || !hasCenterBookingWriteAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Для изменения входящей записи требуется операционное право центра' });
    }
    const bookingScope = centerBookingScopeWhere(centerId, access);
    const requestedStatus = String(req.body?.status || '').trim();

    failureStage = 'load-booking';
    const current = await prisma.diagnosticBooking.findFirst({
      where: { id, ...bookingScope },
      select: {
        id: true, centerId: true, branchId: true, source: true, status: true,
        patientName: true, patientPhone: true, studyId: true, date: true, time: true,
        durationMin: true, notes: true, priceMinorSnapshot: true,
      },
    });
    if (!current) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    const directBooking = ['WALK_IN', 'PUBLIC_ONLINE'].includes(String(current.source || ''));

    const legacyTransitions: Record<string, string[]> = {
      pending: ['confirmed', 'declined', 'cancelled'],
      confirmed: ['in_progress', 'cancelled'],
      in_progress: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
      declined: [],
    };
    const directTransitions: Record<string, string[]> = {
      pending: ['confirmed', 'declined', 'cancelled'],
      confirmed: ['cancelled'],
      in_progress: ['cancelled'],
      completed: [],
      cancelled: [],
      declined: [],
    };
    const transitions = directBooking ? directTransitions : legacyTransitions;
    if (!requestedStatus || !Object.prototype.hasOwnProperty.call(transitions, current.status) || !transitions[current.status].includes(requestedStatus)) {
      if (directBooking && ['in_progress', 'completed'].includes(requestedStatus)) {
        return res.status(409).json({
          ok: false,
          code: 'DIAGNOSTIC_ENCOUNTER_WORKFLOW_REQUIRED',
          error: 'Самостоятельное исследование проходит через рабочий случай центра и завершается только после подписания заключения рентгенологом.',
        });
      }
      return res.status(409).json({ ok: false, error: `Переход ${current.status} → ${requestedStatus} недоступен` });
    }

    failureStage = 'claim-booking';
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.diagnosticBooking.updateMany({
        where: { id, ...bookingScope, status: current.status },
        data: { status: requestedStatus },
      });
      if (claimed.count !== 1) {
        throw Object.assign(new Error('Заявка уже была изменена другим сотрудником. Обновите очередь.'), {
          status: 409, code: 'DIAGNOSTIC_BOOKING_CONCURRENT_CHANGE',
        });
      }

      let encounter: any = null;
      if (directBooking && requestedStatus === 'confirmed') {
        failureStage = 'create-direct-encounter';
        encounter = await ensureDirectDiagnosticEncounter(tx, current, req.user?.id || null);
      } else if (directBooking && requestedStatus === 'cancelled') {
        encounter = await tx.diagnosticCenterEncounter.findUnique({
          where: { bookingId: id },
          include: { result: { select: { signedAt: true } } },
        });
        if (encounter && encounter.status !== 'CANCELLED') {
          if (!canCancelDiagnosticCenterEncounter({
            status: encounter.status as DiagnosticCenterEncounterStatus,
            hasSignedResult: Boolean(encounter.result?.signedAt),
          })) {
            throw Object.assign(new Error('Подписанное или завершённое исследование нельзя отменить из карточки записи. Используйте отдельный финансовый возврат при необходимости.'), {
              status: 409, code: 'DIAGNOSTIC_SIGNED_ENCOUNTER_CANCELLATION_BLOCKED',
            });
          }
          const cancelled = await tx.diagnosticCenterEncounter.updateMany({
            where: { id: encounter.id, centerId, status: encounter.status },
            data: { status: 'CANCELLED' },
          });
          if (cancelled.count !== 1) {
            throw Object.assign(new Error('Состояние диагностического случая уже изменилось. Обновите очередь.'), {
              status: 409, code: 'DIAGNOSTIC_ENCOUNTER_CONCURRENT_CHANGE',
            });
          }
          await tx.diagnosticCenterEncounterEvent.create({
            data: {
              id: uid(), encounterId: encounter.id, actorUserId: req.user!.id,
              action: 'CANCELLED',
              details: { reason: String(req.body?.reason || '').trim().slice(0, 400) || null },
            },
          });
          encounter = { ...encounter, status: 'CANCELLED' };
        }
      }

      failureStage = 'reload-booking';
      const saved = await tx.diagnosticBooking.findFirst({
        where: { id, ...bookingScope },
        select: {
          id: true, centerId: true, branchId: true, studyId: true, patientName: true, patientPhone: true,
          date: true, time: true, durationMin: true, notes: true, status: true, source: true,
          priceMinorSnapshot: true, createdAt: true, updatedAt: true,
        },
      });
      if (!saved) throw Object.assign(new Error('Заявка не найдена'), { status: 404 });
      if (directBooking) {
        failureStage = 'write-booking-audit';
        await writeAuditLog({
          userId: req.user!.id,
          action: requestedStatus === 'confirmed' ? 'DIAGNOSTIC_DIRECT_BOOKING_ACCEPTED'
            : requestedStatus === 'cancelled' ? 'DIAGNOSTIC_DIRECT_BOOKING_CANCELLED'
              : requestedStatus === 'declined' ? 'DIAGNOSTIC_DIRECT_BOOKING_DECLINED'
                : 'DIAGNOSTIC_DIRECT_BOOKING_STATUS_CHANGED',
          entity: 'diagnostic_booking',
          entityId: id,
          details: { centerId, branchId: current.branchId, source: current.source, previousStatus: current.status, status: requestedStatus, encounterId: encounter?.id || null },
          ip: req.ip || req.socket?.remoteAddress,
        }, tx);
      }
      return { booking: saved, encounter };
    });

    failureStage = 'publish-status-event';
    await emit('diagnostics.booking.status_changed', {
      centerId,
      bookingId: result.booking.id,
      status: result.booking.status,
      previousStatus: current.status,
      source: result.booking.source,
      branchId: result.booking.branchId || undefined,
      userId: req.user?.id || 'system',
    });

    if (requestedStatus === 'confirmed' || requestedStatus === 'declined') {
      failureStage = 'notify-center-staff';
      await notifyCenterStaff(
        centerId,
        requestedStatus === 'confirmed' ? 'Заявка на диагностику подтверждена' : 'Заявка на диагностику отклонена',
        'Статус заявки на диагностику изменён. Откройте раздел диагностики для подробностей.',
      );
    }

    failureStage = 'send-response';
    return res.json({
      ok: true,
      data: {
        ...result.booking,
        // Prisma returns BigInt for the money snapshot; JSON.stringify cannot serialize it.
        priceMinorSnapshot: result.booking.priceMinorSnapshot == null ? null : result.booking.priceMinorSnapshot.toString(),
        encounter: result.encounter ? { id: result.encounter.id, status: result.encounter.status } : null,
      },
    });
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    if (status === 404 || status === 409) {
      return res.status(status).json({ ok: false, error: (error as Error).message, code: (error as { code?: string }).code });
    }
    console.error('[Diagnostics] center booking update', safeErrorKind(error), { stage: failureStage, ...safeDatabaseErrorContext(error) });
    return res.status(500).json({ ok: false, error: 'Не удалось изменить заявку' });
  }
});



/** Staff directory for a center's independently acquired diagnostic cases. */
publicDiagnosticsBookingRouter.get('/diagnostics/center/:centerId/encounters/staff', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
    if (access.scope === 'assigned' || !canManageDiagnosticEncounterAssignments(access.roleKeys) || !hasCenterBookingWriteAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Назначать сотрудников и оборудование может только владелец, администратор или управляющий центра' });
    }

    const [operators, radiologists, modalities] = await Promise.all([
      prisma.operator.findMany({
        where: { centerId, active: true },
        select: { id: true, userId: true, specialty: true, user: { select: { firstName: true, lastName: true, email: true } } },
        orderBy: [{ specialty: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.radiologist.findMany({
        where: { centerId, active: true },
        select: { id: true, userId: true, specialty: true, license: true, user: { select: { firstName: true, lastName: true, email: true } } },
        orderBy: [{ specialty: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.diagnosticModality.findMany({
        where: { centerId, status: 'active' },
        select: { id: true, name: true, kind: true, room: true, status: true },
        orderBy: [{ kind: 'asc' }, { name: 'asc' }],
      }),
    ]);

    const allUserIds = [...new Set([...operators, ...radiologists].map((row) => row.userId))];
    let branchUserIds = new Set(allUserIds);
    if (access.scope === 'branch') {
      const people = await prisma.person.findMany({
        where: { organizationId: access.organizationId, userId: { in: allUserIds } },
        select: { id: true, userId: true },
      });
      const memberships = people.length ? await prisma.branchMember.findMany({
        where: { branchId: access.branchId, active: true, personId: { in: people.map((person) => person.id) } },
        select: { person: { select: { userId: true } } },
      }) : [];
      branchUserIds = new Set(memberships.map((row) => row.person.userId));
    }

    return res.json({
      ok: true,
      data: {
        operators: operators.filter((row) => branchUserIds.has(row.userId)),
        radiologists: radiologists.filter((row) => branchUserIds.has(row.userId)),
        modalities,
        branchScope: access.scope === 'branch' ? access.branchId : null,
      },
    });
  } catch (error) {
    console.error('[Diagnostics] direct encounter staff directory', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить сотрудников и оборудование центра' });
  }
});

/** Assign the center's own operator, radiologist and modality to a direct case. */
publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/encounters/:id/assign', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const id = String(req.params.id || '').trim();
    if (!centerId || !id) return res.status(400).json({ ok: false, error: 'centerId и encounter id обязательны' });
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
    if (access.scope === 'assigned' || !canManageDiagnosticEncounterAssignments(access.roleKeys) || !hasCenterBookingWriteAccess(access)) {
      return res.status(403).json({ ok: false, error: 'Назначение доступно только владельцу, администратору или управляющему центра' });
    }

    const encounterScope = diagnosticEncounterScopeWhere(centerId, access);
    const current = await prisma.diagnosticCenterEncounter.findFirst({
      where: { id, ...encounterScope },
      select: { id: true, status: true, branchId: true, operatorUserId: true, radiologistUserId: true, modalityId: true },
    });
    if (!current) return res.status(404).json({ ok: false, error: 'Самостоятельный случай не найден' });
    if (!['ACCEPTED', 'SCHEDULED', 'PATIENT_ARRIVED'].includes(current.status)) {
      return res.status(409).json({ ok: false, error: 'Назначения можно менять только до начала исследования' });
    }

    const operatorUserId = normalizeEncounterAssignmentId(req.body?.operatorUserId);
    const radiologistUserId = normalizeEncounterAssignmentId(req.body?.radiologistUserId);
    const modalityId = normalizeEncounterAssignmentId(req.body?.modalityId);
    if (operatorUserId === undefined || radiologistUserId === undefined || modalityId === undefined) {
      return res.status(400).json({ ok: false, error: 'Некорректный идентификатор сотрудника или аппарата' });
    }

    const [operator, radiologist, modality] = await Promise.all([
      operatorUserId ? prisma.operator.findFirst({ where: { centerId, userId: operatorUserId, active: true }, select: { userId: true } }) : null,
      radiologistUserId ? prisma.radiologist.findFirst({ where: { centerId, userId: radiologistUserId, active: true }, select: { userId: true } }) : null,
      modalityId ? prisma.diagnosticModality.findFirst({ where: { id: modalityId, centerId, status: 'active' }, select: { id: true } }) : null,
    ]);
    if (operatorUserId && !operator) return res.status(400).json({ ok: false, error: 'Оператор не состоит в активной команде этого центра' });
    if (radiologistUserId && !radiologist) return res.status(400).json({ ok: false, error: 'Рентгенолог не состоит в активной команде этого центра' });
    if (modalityId && !modality) return res.status(400).json({ ok: false, error: 'Аппарат не принадлежит центру или находится на обслуживании' });

    if (access.scope === 'branch') {
      const assignedUsers = [operatorUserId, radiologistUserId].filter((value): value is string => Boolean(value));
      if (assignedUsers.length) {
        const people = await prisma.person.findMany({
          where: { organizationId: access.organizationId, userId: { in: assignedUsers } },
          select: { id: true, userId: true },
        });
        const branchMembers = people.length ? await prisma.branchMember.findMany({
          where: { branchId: access.branchId, active: true, personId: { in: people.map((person) => person.id) } },
          select: { person: { select: { userId: true } } },
        }) : [];
        const allowedUsers = new Set(branchMembers.map((row) => row.person.userId));
        if (assignedUsers.some((userId) => !allowedUsers.has(userId))) {
          return res.status(403).json({ ok: false, error: 'Сотрудник не состоит в том же филиале. Назначение запрещено.' });
        }
      }
      if (current.branchId !== access.branchId) return res.status(404).json({ ok: false, error: 'Случай не найден в активном филиале' });
    }

    const saved = await prisma.$transaction(async (tx) => {
      const changed = await tx.diagnosticCenterEncounter.updateMany({
        where: {
          id, ...encounterScope, status: current.status,
          operatorUserId: current.operatorUserId, radiologistUserId: current.radiologistUserId, modalityId: current.modalityId,
        },
        data: { operatorUserId: operatorUserId === undefined ? current.operatorUserId : operatorUserId,
          radiologistUserId: radiologistUserId === undefined ? current.radiologistUserId : radiologistUserId,
          modalityId: modalityId === undefined ? current.modalityId : modalityId },
      });
      if (changed.count !== 1) throw Object.assign(new Error('Назначение уже изменено другим сотрудником. Обновите случай.'), { status: 409, code: 'DIAGNOSTIC_ENCOUNTER_ASSIGNMENT_CONFLICT' });
      const row = await tx.diagnosticCenterEncounter.findUniqueOrThrow({
        where: { id },
        select: { id: true, status: true, operatorUserId: true, radiologistUserId: true, modalityId: true, updatedAt: true },
      });
      await tx.diagnosticCenterEncounterEvent.create({
        data: { id: uid(), encounterId: id, actorUserId: req.user!.id, action: 'ASSIGNMENT_CHANGED',
          details: { operatorUserId: row.operatorUserId, radiologistUserId: row.radiologistUserId, modalityId: row.modalityId } },
      });
      await writeAuditLog({
        userId: req.user!.id, action: 'DIAGNOSTIC_DIRECT_ENCOUNTER_ASSIGNED',
        entity: 'diagnostic_center_encounter', entityId: id,
        details: { centerId, branchId: current.branchId, operatorUserId: row.operatorUserId, radiologistUserId: row.radiologistUserId, modalityId: row.modalityId },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return row;
    });
    return res.json({ ok: true, data: saved });
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    if (status === 409) return res.status(409).json({ ok: false, error: (error as Error).message });
    console.error('[Diagnostics] direct encounter assignment', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось назначить сотрудников и оборудование' });
  }
});

/** Advance a center-owned encounter. Completion is reserved for the signed-result endpoint. */
publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/encounters/:id/status', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const id = String(req.params.id || '').trim();
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
    if (!hasCenterBookingWriteAccess(access)) return res.status(403).json({ ok: false, error: 'Требуется эффективное право diagnostics.write' });
    const scope = diagnosticEncounterScopeWhere(centerId, access);
    const current = await prisma.diagnosticCenterEncounter.findFirst({
      where: { id, ...scope },
      include: { result: { select: { signedAt: true } } },
    });
    if (!current) return res.status(404).json({ ok: false, error: 'Самостоятельный случай не найден' });

    const requestedStatus = String(req.body?.status || '').trim().toUpperCase();
    const roles = normalizeDiagnosticEncounterRoleKeys(access);
    const isAssignedRadiologist = current.radiologistUserId === req.user!.id;
    let deliveryProof: { method: 'IN_PERSON' | 'PRINTED'; recipient: string } | null = null;
    if (requestedStatus === 'DELIVERED') {
      const proof = validateDiagnosticResultDelivery(req.body?.deliveryMethod, req.body?.deliveryRecipient, req.body?.deliveryConfirmed);
      if (proof.ok === false) {
        return res.status(400).json({
          ok: false,
          code: proof.code,
          error: 'Подтвердите фактическую передачу: способ, имя получателя и отметка сотрудника обязательны.',
        });
      }
      deliveryProof = { method: proof.method, recipient: proof.recipient };
    }
    let nextStatus: DiagnosticCenterEncounterStatus;

    if (requestedStatus === 'CANCELLED') {
      if (!canManageDiagnosticCenterCancellations(access.roleKeys) || ['COMPLETED', 'DELIVERED', 'CANCELLED'].includes(current.status)) {
        return res.status(403).json({ ok: false, error: 'Отменить можно только незавершённый случай уполномоченным сотрудником центра' });
      }
      nextStatus = 'CANCELLED';
    } else {
      const decision = authorizeDiagnosticCenterStatusTransition({
        currentStatus: current.status, nextStatus: requestedStatus, roleKeys: roles,
        resultSignedAt: current.result?.signedAt || null, isAssignedRadiologist,
      });
      if (decision.allowed === false) return res.status(decision.status).json({ ok: false, error: decision.reason, code: decision.code });
      nextStatus = decision.nextStatus;
    }

    if (nextStatus === 'IN_PROGRESS' && !current.radiologistUserId) {
      return res.status(409).json({
        ok: false, code: 'DIAGNOSTIC_RADIOLOGIST_ASSIGNMENT_REQUIRED',
        error: 'Перед началом исследования назначьте ответственного рентгенолога.',
      });
    }
    if (nextStatus === 'DELIVERED' && !deliveryProof) {
      return res.status(400).json({ ok: false, code: 'DIAGNOSTIC_RESULT_HANDOFF_PROOF_REQUIRED', error: 'Не подтверждена передача результата.' });
    }

    const now = new Date();
    const timestampData: {
      scheduledAt?: Date;
      arrivedAt?: Date;
      startedAt?: Date;
      deliveredAt?: Date;
      deliveryMethod?: string;
      deliveryRecipientSnapshot?: string;
      deliveryConfirmedAt?: Date;
    } = {};
    if (nextStatus === 'SCHEDULED' && !current.scheduledAt) timestampData.scheduledAt = now;
    if (nextStatus === 'PATIENT_ARRIVED') timestampData.arrivedAt = now;
    if (nextStatus === 'IN_PROGRESS') timestampData.startedAt = now;
    if (nextStatus === 'DELIVERED') {
      timestampData.deliveredAt = now;
      timestampData.deliveryMethod = deliveryProof!.method;
      timestampData.deliveryRecipientSnapshot = deliveryProof!.recipient;
      timestampData.deliveryConfirmedAt = now;
    }

    const saved = await prisma.$transaction(async (tx) => {
      const changed = await tx.diagnosticCenterEncounter.updateMany({
        where: { id, ...scope, status: current.status, radiologistUserId: current.radiologistUserId },
        data: { status: nextStatus, ...timestampData },
      });
      if (changed.count !== 1) throw Object.assign(new Error('Случай уже изменён другим сотрудником. Обновите рабочую очередь.'), { status: 409 });
      await tx.diagnosticBooking.updateMany({
        where: { id: current.bookingId, centerId },
        data: { status: diagnosticEncounterBookingStatus(nextStatus) },
      });
      const row = await tx.diagnosticCenterEncounter.findUniqueOrThrow({
        where: { id }, select: {
          id: true, status: true, updatedAt: true, completedAt: true, deliveredAt: true,
          deliveryMethod: true, deliveryRecipientSnapshot: true, deliveryConfirmedAt: true,
        },
      });
      await tx.diagnosticCenterEncounterEvent.create({
        data: { id: uid(), encounterId: id, actorUserId: req.user!.id, action: 'STATUS_CHANGED',
          details: {
            previousStatus: current.status, status: nextStatus,
            ...(deliveryProof ? { deliveryMethod: deliveryProof.method, deliveryRecipient: deliveryProof.recipient, deliveryConfirmed: true } : {}),
          } },
      });
      await writeAuditLog({
        userId: req.user!.id, action: 'DIAGNOSTIC_DIRECT_ENCOUNTER_STATUS_CHANGED',
        entity: 'diagnostic_center_encounter', entityId: id,
        details: {
          centerId, previousStatus: current.status, status: nextStatus, bookingId: current.bookingId,
          ...(deliveryProof ? { deliveryMethod: deliveryProof.method, deliveryRecipient: deliveryProof.recipient, deliveryConfirmed: true } : {}),
        },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return row;
    });
    await emit('diagnostics.encounter.status_changed', {
      centerId, encounterId: id, bookingId: current.bookingId, status: nextStatus,
      previousStatus: current.status, userId: req.user!.id, branchId: current.branchId || undefined,
    });
    return res.json({ ok: true, data: saved });
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    if (status === 409) return res.status(409).json({ ok: false, error: (error as Error).message });
    console.error('[Diagnostics] direct encounter transition', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось изменить этап диагностического случая' });
  }
});

/** A signed diagnostic conclusion is the only operation that completes a direct study. */
publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/encounters/:id/result', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const id = String(req.params.id || '').trim();
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
    const roles = normalizeDiagnosticEncounterRoleKeys(access);
    if (!roles.includes('radiologist') || access.permissions.includes('diagnostics.write') !== true) {
      return res.status(403).json({ ok: false, error: 'Подписывать заключение может только рентгенолог с правом diagnostics.write' });
    }
    const validated = validateDiagnosticCenterReport(req.body?.reportText, req.body?.conclusion);
    if (validated.ok === false) return res.status(400).json({ ok: false, code: validated.code, error: 'Заполните заключение: описание не менее 30 символов, вывод не менее 5 символов' });

    const encounter = await prisma.diagnosticCenterEncounter.findFirst({
      where: { id, centerId },
      select: { id: true, centerId: true, bookingId: true, branchId: true, status: true, radiologistUserId: true },
    });
    if (!encounter) return res.status(404).json({ ok: false, error: 'Самостоятельный случай не найден' });
    if (encounter.radiologistUserId !== req.user!.id) return res.status(403).json({ ok: false, error: 'Подписывать можно только назначенное вам исследование' });
    if (encounter.status !== 'IN_PROGRESS') return res.status(409).json({ ok: false, error: 'Подписать заключение можно только после завершения технического этапа исследования' });

    const radiologist = await prisma.radiologist.findFirst({ where: { centerId, userId: req.user!.id, active: true }, select: { id: true } });
    if (!radiologist) return res.status(403).json({ ok: false, error: 'Активный профиль рентгенолога этого центра не найден' });

    const signedAt = new Date();
    const saved = await prisma.$transaction(async (tx) => {
      const claimed = await tx.diagnosticCenterEncounter.updateMany({
        where: { id, centerId, status: 'IN_PROGRESS', radiologistUserId: req.user!.id },
        data: { status: 'COMPLETED', completedAt: signedAt },
      });
      if (claimed.count !== 1) throw Object.assign(new Error('Исследование уже изменено другим сотрудником. Обновите очередь.'), { status: 409 });
      const result = await tx.diagnosticCenterEncounterResult.create({
        data: {
          id: uid(), encounterId: id,
          reportText: validated.reportText, conclusion: validated.conclusion,
          signedByUserId: req.user!.id, signedAt, version: 1,
          versions: { create: {
            id: uid(), version: 1, reportText: validated.reportText, conclusion: validated.conclusion,
            signedByUserId: req.user!.id, signedAt,
          } },
        },
        select: { id: true, encounterId: true, conclusion: true, signedAt: true, version: true },
      });
      await tx.diagnosticBooking.updateMany({ where: { id: encounter.bookingId, centerId }, data: { status: 'completed' } });
      await tx.diagnosticCenterEncounterEvent.create({
        data: { id: uid(), encounterId: id, actorUserId: req.user!.id, action: 'RESULT_SIGNED',
          details: { resultId: result.id, version: result.version, signedAt: signedAt.toISOString() } },
      });
      await writeAuditLog({
        userId: req.user!.id, action: 'DIAGNOSTIC_DIRECT_RESULT_SIGNED',
        entity: 'diagnostic_center_encounter_result', entityId: result.id,
        details: { centerId, encounterId: id, bookingId: encounter.bookingId, version: result.version },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return result;
    });
    await emit('diagnostics.encounter.result_signed', {
      centerId, encounterId: id, bookingId: encounter.bookingId, resultId: saved.id,
      userId: req.user!.id, branchId: encounter.branchId || undefined,
    });
    return res.status(201).json({ ok: true, data: saved });
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    if (status === 409) return res.status(409).json({ ok: false, error: (error as Error).message });
    console.error('[Diagnostics] direct encounter result signing', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось подписать заключение' });
  }
});




/**
 * Append a correction to an independently acquired diagnostic result.
 * The previous signed version remains immutable in the version table and a
 * delivered result returns to COMPLETED so a fresh handoff proof is required.
 */
publicDiagnosticsBookingRouter.post('/diagnostics/center/:centerId/encounters/:id/result/amend', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const id = String(req.params.id || '').trim();
    const access = await resolveCenterBookingAccess(req.user, centerId);
    if (!access) return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });

    const roles = normalizeDiagnosticEncounterRoleKeys(access);
    if (!roles.includes('radiologist') || access.permissions.includes('diagnostics.write') !== true) {
      return res.status(403).json({ ok: false, error: 'Исправлять подписанное заключение может только рентгенолог с правом diagnostics.write' });
    }

    const validated = validateDiagnosticCenterReport(req.body?.reportText, req.body?.conclusion);
    if (validated.ok === false) {
      return res.status(400).json({ ok: false, code: validated.code, error: 'Проверьте описание и заключение перед повторной подписью' });
    }
    const reason = validateDiagnosticResultAmendmentReason(req.body?.changeReason);
    if (reason.ok === false) {
      return res.status(400).json({
        ok: false, code: reason.code,
        error: 'Укажите причину исправления длиной от 10 до 1000 символов',
      });
    }

    const scope = diagnosticEncounterScopeWhere(centerId, access);
    const encounter = await prisma.diagnosticCenterEncounter.findFirst({
      where: { id, ...scope },
      select: {
        id: true, centerId: true, bookingId: true, branchId: true, status: true, radiologistUserId: true,
        result: { select: { id: true, reportText: true, conclusion: true, signedByUserId: true, signedAt: true, version: true } },
      },
    });
    const isAssignedRadiologist = encounter?.radiologistUserId === req.user!.id;
    if (!encounter || !canAmendDiagnosticCenterResult({
      status: encounter.status as DiagnosticCenterEncounterStatus,
      hasSignedResult: Boolean(encounter.result?.id),
      isAssignedRadiologist,
    })) {
      return res.status(409).json({
        ok: false, code: 'DIAGNOSTIC_RESULT_AMENDMENT_NOT_ALLOWED',
        error: 'Исправить можно только своё ранее подписанное заключение завершённого исследования',
      });
    }

    const radiologist = await prisma.radiologist.findFirst({
      where: { centerId, userId: req.user!.id, active: true },
      select: { id: true },
    });
    if (!radiologist) return res.status(403).json({ ok: false, error: 'Активный профиль рентгенолога этого центра не найден' });

    const signedAt = new Date();
    const previousVersion = encounter.result!.version;
    const nextVersion = previousVersion + 1;
    const saved = await prisma.$transaction(async (tx) => {
      const changed = await tx.diagnosticCenterEncounterResult.updateMany({
        where: { id: encounter.result!.id, encounterId: id, version: previousVersion },
        data: {
          reportText: validated.reportText,
          conclusion: validated.conclusion,
          signedByUserId: req.user!.id,
          signedAt,
          version: nextVersion,
        },
      });
      if (changed.count !== 1) {
        throw Object.assign(new Error('Заключение уже исправлено другим запросом. Обновите карточку случая.'), {
          status: 409, code: 'DIAGNOSTIC_RESULT_VERSION_CONFLICT',
        });
      }

      await tx.diagnosticCenterEncounterResultVersion.create({
        data: {
          id: uid(),
          resultId: encounter.result!.id,
          version: nextVersion,
          reportText: validated.reportText,
          conclusion: validated.conclusion,
          signedByUserId: req.user!.id,
          signedAt,
          changeReason: reason.reason,
        },
      });

      const encounterChanged = await tx.diagnosticCenterEncounter.updateMany({
        where: {
          id, ...scope, status: encounter.status, radiologistUserId: req.user!.id,
        },
        data: {
          status: 'COMPLETED',
          completedAt: signedAt,
          deliveredAt: null,
          deliveryMethod: null,
          deliveryRecipientSnapshot: null,
          deliveryConfirmedAt: null,
        },
      });
      if (encounterChanged.count !== 1) {
        throw Object.assign(new Error('Состояние случая изменилось. Обновите рабочую очередь.'), {
          status: 409, code: 'DIAGNOSTIC_ENCOUNTER_AMENDMENT_CONFLICT',
        });
      }

      await tx.diagnosticBooking.updateMany({
        where: { id: encounter.bookingId, centerId },
        data: { status: 'completed' },
      });
      await tx.diagnosticCenterEncounterEvent.create({
        data: {
          id: uid(), encounterId: id, actorUserId: req.user!.id, action: 'RESULT_AMENDED',
          details: { resultId: encounter.result!.id, previousVersion, version: nextVersion, changeReason: reason.reason },
        },
      });
      await writeAuditLog({
        userId: req.user!.id, action: 'DIAGNOSTIC_DIRECT_RESULT_AMENDED',
        entity: 'diagnostic_center_encounter_result', entityId: encounter.result!.id,
        details: { centerId, encounterId: id, bookingId: encounter.bookingId, previousVersion, version: nextVersion, changeReason: reason.reason },
        ip: req.ip || req.socket?.remoteAddress,
      }, tx);
      return tx.diagnosticCenterEncounterResult.findUniqueOrThrow({
        where: { id: encounter.result!.id },
        select: { id: true, encounterId: true, conclusion: true, signedAt: true, version: true, signedByUserId: true },
      });
    });

    await emit('diagnostics.encounter.result_amended', {
      centerId, encounterId: id, bookingId: encounter.bookingId, resultId: saved.id,
      previousVersion, version: saved.version, userId: req.user!.id, branchId: encounter.branchId || undefined,
      requiresRedelivery: true,
    });
    return res.json({ ok: true, data: { ...saved, redeliveryRequired: true } });
  } catch (error) {
    const status = Number((error as { status?: number })?.status);
    if (status === 409) {
      return res.status(409).json({
        ok: false, error: (error as Error).message, code: (error as { code?: string }).code,
      });
    }
    console.error('[Diagnostics] direct encounter result amendment', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось зарегистрировать исправленное заключение' });
  }
});

/**
 * Public medical-laboratory catalogue.
 * Only ecosystem-visible labs, active branches, and explicitly approved self-order tests are shown.
 */
publicDiagnosticsBookingRouter.get('/medical-labs/discover', trackingLimiter, async (req: AuthRequest, res: any) => {
  try {
    const query = String(req.query?.q || '').trim().slice(0, 120).toLocaleLowerCase('ru-RU');
    const city = String(req.query?.city || '').trim().slice(0, 80).toLocaleLowerCase('ru-RU');
    const candidates = await listLaboratories();
    const labIds = candidates.map((lab: any) => String(lab.id));
    if (!labIds.length) return res.json({ ok: true, data: { labs: [] } });

    const [organizations, tests] = await Promise.all([
      prisma.organization.findMany({
        where: {
          type: 'LABORATORY',
          originalType: 'Laboratory',
          originalId: { in: labIds },
          archivedAt: null,
        },
        select: {
          id: true,
          originalId: true,
          settings: true,
          branches: {
            where: { active: true },
            select: { id: true, name: true, city: true, address: true, phone: true, isDefault: true, active: true },
            orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
          },
        },
      }),
      prisma.laboratoryTest.findMany({
        where: {
          labId: { in: labIds },
          active: true,
          directOrderingEnabled: true,
          prescriptionRequired: false,
        },
        select: {
          id: true, labId: true, name: true, category: true, description: true,
          price: true, turnaroundHr: true, preparationInstructions: true,
          active: true, directOrderingEnabled: true, prescriptionRequired: true,
        },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
      }),
    ]);

    const labsById = new Map(candidates.map((lab: any) => [String(lab.id), lab]));
    const testsByLab = new Map<string, typeof tests>();
    for (const test of tests) {
      const id = String(test.labId);
      const grouped = testsByLab.get(id) || [];
      grouped.push(test);
      testsByLab.set(id, grouped);
    }

    const visibleLabs = organizations.flatMap((organization: any) => {
      const labId = String(organization.originalId || '');
      const lab: any = labsById.get(labId);
      const settings = organization.settings && typeof organization.settings === 'object'
        ? organization.settings as Record<string, unknown>
        : {};
      const branches = organization.branches || [];
      const availableTests = (testsByLab.get(labId) || []).filter(isPublicMedicalLabOrderableTest);
      if (!lab || !lab.active || settings.ecosystemVisible !== true || !branches.length || !availableTests.length) return [];

      const defaults = branches.filter((branch: any) => branch.isDefault === true);
      const defaultBranchId = defaults.length === 1
        ? defaults[0].id
        : branches.length === 1 ? branches[0].id : null;
      const result = {
        id: labId,
        name: lab.name,
        city: lab.city || null,
        address: lab.address || null,
        phone: lab.phone || null,
        rating: lab.rating ?? null,
        branches: branches.map((branch: any) => ({
          id: branch.id, name: branch.name, city: branch.city || null,
          address: branch.address || null, phone: branch.phone || null, isDefault: branch.isDefault,
        })),
        defaultBranchId,
        tests: availableTests.map((test: any) => ({
          id: test.id,
          name: test.name,
          category: test.category,
          description: test.description,
          price: test.price == null ? null : Number(test.price),
          turnaroundHr: test.turnaroundHr,
          preparationInstructions: test.preparationInstructions || null,
        })),
      };
      if (city && !String(result.city || '').toLocaleLowerCase('ru-RU').includes(city)
        && !result.branches.some((branch: any) => String(branch.city || '').toLocaleLowerCase('ru-RU').includes(city))) return [];
      if (query) {
        const haystack = [result.name, result.city || '', ...result.tests.map((test: any) => `${test.name} ${test.category || ''}`)]
          .join(' ').toLocaleLowerCase('ru-RU');
        if (!haystack.includes(query)) return [];
      }
      return [result];
    });
    return res.json({ ok: true, data: { labs: visibleLabs.slice(0, 100) } });
  } catch (error) {
    console.error('[public-medical-lab] discovery failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Каталог медицинских лабораторий временно недоступен' });
  }
});

/**
 * Public form stores a lead, not a clinical order. The laboratory verifies
 * identity, clinical eligibility, specimen and preparation before conversion.
 */
publicDiagnosticsBookingRouter.post('/medical-labs/direct-intakes', limiter, async (req: AuthRequest, res: any) => {
  try {
    const labId = String(req.body?.labId || '').trim();
    const testId = String(req.body?.testId || '').trim();
    const requestedBranchId = String(req.body?.branchId || '').trim() || null;
    const customerName = normalizeMedicalLabPublicCustomerName(req.body?.customerName);
    const customerPhone = normalizeMedicalLabPublicPhone(req.body?.customerPhone);
    if (!labId || !testId || customerName.length < 2 || !customerPhone || req.body?.privacyNoticeAccepted !== true) {
      return res.status(400).json({ ok: false, error: 'Укажите лабораторию, анализ, ФИО, корректный телефон и подтвердите уведомление об обработке данных' });
    }

    const candidates = await listLaboratories();
    const lab = candidates.find((item: any) => String(item.id) === labId && item.active);
    if (!lab) return res.status(404).json({ ok: false, error: 'Лаборатория не найдена или не опубликована' });

    const organization = await prisma.organization.findFirst({
      where: { type: 'LABORATORY', originalType: 'Laboratory', originalId: labId, archivedAt: null },
      select: {
        id: true,
        settings: true,
        branches: {
          where: { active: true },
          select: { id: true, isDefault: true, active: true },
        },
      },
    });
    const settings = organization?.settings && typeof organization.settings === 'object'
      ? organization.settings as Record<string, unknown>
      : {};
    if (!organization || settings.ecosystemVisible !== true) {
      return res.status(404).json({ ok: false, error: 'Лаборатория не найдена или не опубликована' });
    }

    const test = await prisma.laboratoryTest.findFirst({
      where: { id: testId, labId, active: true, directOrderingEnabled: true, prescriptionRequired: false },
      select: { id: true, name: true, price: true },
    });
    if (!test) {
      return res.status(409).json({ ok: false, code: 'DIRECT_ORDER_NOT_AVAILABLE', error: 'Этот анализ недоступен для самостоятельного обращения' });
    }

    const branch = resolvePublicMedicalLabBranch(organization.branches, requestedBranchId);
    if (branch.ok === false) {
      return res.status(409).json({
        ok: false,
        code: branch.reason === 'branch_required' ? 'LAB_BRANCH_REQUIRED' : 'LAB_BRANCH_UNAVAILABLE',
        error: branch.reason === 'branch_required' ? 'Выберите филиал лаборатории.' : 'Выбранный филиал недоступен.',
      });
    }

    const rawQuotedPrice = test.price == null ? '0' : String(test.price);
    let priceMinorSnapshot: bigint;
    try {
      priceMinorSnapshot = parseTengeToMinor(rawQuotedPrice);
    } catch {
      return res.status(409).json({ ok: false, error: 'Лаборатория не настроила корректную стоимость анализа' });
    }
    const minorAsNumber = Number(priceMinorSnapshot);
    if (priceMinorSnapshot < 0n || !Number.isSafeInteger(minorAsNumber)) {
      return res.status(409).json({ ok: false, error: 'Лаборатория не настроила корректную стоимость анализа' });
    }
    const quotedPrice = minorAsNumber / 100;
    const intakeId = uid();
    const acceptedAt = new Date();
    const statusCredential = createMedicalLabPublicStatusCredential();

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_direct_intakes"
          ("id","labId","branchId","testId","testNameSnapshot","priceMinorSnapshot",
           "customerName","customerPhone","source","status","privacyNoticeAcceptedAt",
           "createdByUserId","statusTokenHash","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PUBLIC_ONLINE','pending',$9,NULL,$10,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
        intakeId, labId, branch.branchId, test.id, test.name, priceMinorSnapshot,
        customerName, customerPhone, acceptedAt, statusCredential.accessTokenHash,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "medical_lab_direct_intake_events"
          ("id","intakeId","labId","branchId","fromStatus","toStatus","actorUserId","createdAt")
         VALUES ($1,$2,$3,$4,NULL,'pending',NULL,CURRENT_TIMESTAMP)`,
        uid(), intakeId, labId, branch.branchId,
      );
    });

    await emit('medicalLabDirectIntake.created', {
      intakeId, labId, branchId: branch.branchId, testId: test.id, source: 'PUBLIC_ONLINE',
    });
    res.setHeader('Cache-Control', 'no-store, private');
    return res.status(201).json({
      ok: true,
      data: {
        id: intakeId,
        status: 'pending',
        labName: lab.name,
        testName: test.name,
        price: quotedPrice,
        statusAccessToken: statusCredential.accessToken,
      },
    });
  } catch (error) {
    console.error('[public-medical-lab] intake creation failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось отправить заявку в лабораторию' });
  }
});

/** Public status lookup requires the request id and the same normalized phone. */
publicDiagnosticsBookingRouter.get('/medical-labs/direct-intakes/:id/status', trackingLimiter, async (req: AuthRequest, res: any) => {
  try {
    const id = String(req.params.id || '').trim();
    const phone = normalizeMedicalLabPublicPhone(req.query?.phone);
    if (!id || !phone) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    const rows = await prisma.$queryRawUnsafe<Array<{
      id: string; status: string; createdAt: Date; testName: string; labName: string; statusTokenHash: string | null;
    }>>(
      'SELECT intake."id", intake."status", intake."createdAt", intake."testNameSnapshot" AS "testName", lab."name" AS "labName", intake."statusTokenHash" AS "statusTokenHash" FROM "medical_lab_direct_intakes" AS intake JOIN "laboratories" AS lab ON lab."id"=intake."labId" WHERE intake."id"=$1 AND intake."customerPhone"=$2 AND intake."source"=\'PUBLIC_ONLINE\' LIMIT 1',
      id, phone,
    );
    const intake = rows[0];
    // Legacy requests without a credential retain status-only compatibility.
    // Newly created requests must use the credentialed POST endpoint.
    if (!intake || intake.statusTokenHash) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ ok: true, data: {
      id: intake.id, status: intake.status, createdAt: intake.createdAt,
      testName: intake.testName, labName: intake.labName, resultsAvailable: false,
    } });
  } catch (error) {
    console.error('[public-medical-lab] legacy status lookup failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить статус заявки' });
  }
});

publicDiagnosticsBookingRouter.post('/medical-labs/direct-intakes/:id/status', trackingLimiter, async (req: AuthRequest, res: any) => {
  try {
    const id = String(req.params.id || '').trim();
    const phone = normalizeMedicalLabPublicPhone(req.body?.phone);
    const accessToken = req.body?.accessToken;
    if (!id || !phone || typeof accessToken !== 'string') {
      return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    }
    const rows = await prisma.$queryRawUnsafe<Array<{
      id: string; status: string; createdAt: Date; testName: string; labName: string; statusTokenHash: string | null;
    }>>(
      'SELECT intake."id", intake."status", intake."createdAt", intake."testNameSnapshot" AS "testName", lab."name" AS "labName", intake."statusTokenHash" AS "statusTokenHash" FROM "medical_lab_direct_intakes" AS intake JOIN "laboratories" AS lab ON lab."id"=intake."labId" WHERE intake."id"=$1 AND intake."customerPhone"=$2 AND intake."source"=\'PUBLIC_ONLINE\' LIMIT 1',
      id, phone,
    );
    const intake = rows[0];
    if (!intake || !verifyMedicalLabPublicStatusCredential(accessToken, intake.statusTokenHash)) {
      return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    }

    res.setHeader('Cache-Control', 'no-store, private');
    const data: Record<string, unknown> = {
      id: intake.id, status: intake.status, createdAt: intake.createdAt,
      testName: intake.testName, labName: intake.labName, orderStatus: null, resultsAvailable: false,
    };
    const orderRows = await prisma.$queryRawUnsafe<Array<{
      id: string; status: string; verifiedAt: Date | null; interpretation: string | null;
    }>>(
      'SELECT "id","status","verifiedAt","interpretation" FROM "medical_lab_orders" WHERE "sourceIntakeId"=$1 AND "source"=\'PUBLIC_ONLINE\' AND "clinicId" IS NULL LIMIT 1',
      intake.id,
    );
    const order = orderRows[0];
    if (order) {
      data.orderStatus = order.status;
      if (order.status === 'verified' && order.verifiedAt) {
        const tests = await prisma.$queryRawUnsafe<Array<{
          name: string; result: string | null; unit: string | null; referenceRange: string | null;
          flag: string | null; resultText: string | null; verifiedAt: Date | null;
        }>>(
          'SELECT "name","result","unit","referenceRange","flag","resultText","verifiedAt" FROM "medical_lab_order_tests" WHERE "orderId"=$1 ORDER BY "createdAt" ASC,"id" ASC',
          order.id,
        );
        // Fail closed: never publish a partial result set or a row without validator sign-off.
        if (tests.length > 0 && tests.every((test) => Boolean(test.verifiedAt))) {
          data.resultsAvailable = true;
          data.results = tests.map((test) => ({
            name: test.name, result: test.result, unit: test.unit,
            referenceRange: test.referenceRange, flag: test.flag, resultText: test.resultText,
          }));
          data.verifiedAt = order.verifiedAt;
          data.interpretation = order.interpretation;
        }
      }
    }
    return res.json({ ok: true, data });
  } catch (error) {
    console.error('[public-medical-lab] credentialed status lookup failed', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить статус заявки' });
  }
});

