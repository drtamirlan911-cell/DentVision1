import { safeErrorKind } from '../../lib/safeError.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import prisma from '../../lib/prisma.js';
import { uid } from '../../lib/helpers.js';
import { authenticate } from '../../middleware/auth.js';
import { emit } from '../../lib/events.js';
import { getCenter } from '../diagnostics/diagnostics.service.js';
import { PARTNER_ROLE_BY_KEY } from '../../lib/roleAccessRegistry.js';

type AuthRequest = any;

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

function normalizePhone(phone: unknown): string {
  return String(phone || '').replace(/\D/g, '');
}

function validDate(value: unknown): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function hasCenterClaim(user: any, centerId: string): boolean {
  return user?.role === 'SUPERADMIN' ||
    (user?.organizationType === 'DIAGNOSTIC_CENTER' && user?.organizationId === centerId);
}

async function canAccessCenter(user: any, centerId: string): Promise<boolean> {
  if (user?.role === 'SUPERADMIN') return true;
  if (hasCenterClaim(user, centerId)) return true;

  const member = await (prisma as any).diagnosticCenterMember.findFirst({
    where: { centerId, userId: user?.id },
    select: { id: true },
  });
  if (member) return true;

  const org = await prisma.organization.findFirst({
    where: { originalType: 'DiagnosticCenter', originalId: centerId },
    select: { id: true },
  });
  if (!org) return false;
  const person = await prisma.person.findFirst({
    where: { userId: user?.id, organizationId: org.id },
    select: { id: true },
  });
  return !!person;
}

async function canCreateCenterWalkIn(user: any, centerId: string): Promise<boolean> {
  if (!user || !centerId) return false;
  if (String(user.role || '').toUpperCase() === 'SUPERADMIN') return true;

  const organization = await prisma.organization.findFirst({
    where: { type: 'DIAGNOSTIC_CENTER', originalType: 'DiagnosticCenter', originalId: centerId },
    select: { id: true },
  });
  if (!organization) return false;

  // A membership in another center is not sufficient. The request must execute
  // inside the active organization context for this exact center.
  const organizationType = String(user.organizationType || '').toUpperCase();
  const organizationId = String(user.organizationId || '');
  const originalId = String(user.organizationOriginalId || '');
  if (organizationType !== 'DIAGNOSTIC_CENTER'
      || (organizationId !== organization.id && organizationId !== centerId && originalId !== centerId)) {
    return false;
  }

  const personRoles = await prisma.personRole.findMany({
    where: {
      scopeType: 'organization',
      scopeId: organization.id,
      person: { userId: user.id, organizationId: organization.id },
    },
    select: { role: { select: { key: true } } },
  });
  const allowedKeys = new Set([
    'DIAGNOSTIC_OWNER',
    'DIAGNOSTIC_ADMIN',
    'DIAGNOSTIC_MANAGER',
    'DIAGNOSTIC_OPERATOR',
    'DIAGNOSTIC_RECEPTION',
  ]);
  const hasCanonicalWriteRole = personRoles.some((membership) => {
    const key = String(membership.role?.key || '').trim().toUpperCase();
    return allowedKeys.has(key)
      && Boolean(PARTNER_ROLE_BY_KEY[key]?.permissions.includes('diagnostics.write'));
  });
  if (hasCanonicalWriteRole) return true;

  // Narrow compatibility for pre-IAM center memberships during migration.
  const legacyMember = await (prisma as any).diagnosticCenterMember.findFirst({
    where: { centerId, userId: user.id },
    select: { role: true },
  });
  const legacyRole = String(legacyMember?.role || '').trim().toLowerCase();
  return ['owner', 'admin', 'manager', 'operator', 'reception', 'registrar', 'diagnostic_reception'].includes(legacyRole);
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

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);
    if (Number.isNaN(dayStart.getTime())) return res.status(400).json({ ok: false, error: 'Некорректная дата' });
    if (dayStart < new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z')) {
      return res.status(400).json({ ok: false, error: 'Нельзя выбрать прошедшую дату' });
    }

    const conflict = await prisma.diagnosticBooking.findFirst({
      where: {
        centerId,
        date: { gte: dayStart, lte: dayEnd },
        time,
        status: { in: ['pending', 'confirmed'] },
      },
      select: { id: true },
    });
    if (conflict) return res.status(409).json({ ok: false, error: 'Это время уже занято. Выберите другое.' });

    const row = await prisma.diagnosticBooking.create({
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
      },
    });

    await emit('diagnostics.booking.created', {
      centerId,
      bookingId: row.id,
      status: row.status,
      source: 'PUBLIC_ONLINE',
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
        price: study.price,
        patientName: row.patientName,
        patientPhone: row.patientPhone,
        date,
        time,
        status: row.status,
      },
    });
  } catch (error) {
    console.error('[Public] diagnostics order', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать заявку на исследование' });
  }
});

/** Public status lookup requires both booking ID and the phone used for the order. */
publicDiagnosticsBookingRouter.get('/diagnostics/order/:id', trackingLimiter, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const phone = normalizePhone(req.query.phone);
    if (!id || phone.length < 10 || phone.length > 15) {
      return res.status(400).json({ ok: false, error: 'Укажите номер заявки и телефон' });
    }

    const booking = await prisma.diagnosticBooking.findFirst({
      where: { id, patientPhone: phone },
      include: {
        center: { select: { id: true, name: true, city: true, address: true, phone: true } },
        study: { select: { id: true, name: true, category: true, price: true, durationMin: true } },
      },
    });
    if (!booking) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });

    return res.json({
      ok: true,
      data: {
        id: booking.id,
        patientName: booking.patientName,
        patientPhone: booking.patientPhone,
        date: booking.date.toISOString().slice(0, 10),
        time: booking.time,
        status: booking.status,
        source: booking.source,
        notes: booking.notes,
        center: booking.center,
        study: booking.study,
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt,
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
    if (!centerId || !(await canAccessCenter(req.user, centerId))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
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
    if (!(await canCreateCenterWalkIn(req.user, centerId))) {
      return res.status(403).json({ ok: false, error: 'Нужна активная роль регистратуры или управления этого центра' });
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

    const row = await prisma.diagnosticBooking.create({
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
        createdByUserId: req.user!.id,
        privacyNoticeAcceptedAt: new Date(),
      },
    });

    await emit('diagnostics.booking.created', {
      centerId,
      bookingId: row.id,
      status: row.status,
      source: 'WALK_IN',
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
        price: study.price,
        patientName: row.patientName,
        patientPhone: row.patientPhone,
        date,
        time,
        status: row.status,
        source: row.source,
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
    if (!(await canAccessCenter(req.user, centerId))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
    }

    const status = String(req.query.status || '').trim();
    const allowedStatuses = new Set(['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'declined']);
    if (status && !allowedStatuses.has(status)) {
      return res.status(400).json({ ok: false, error: 'Некорректный статус' });
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

    const bookings = await (prisma as any).diagnosticBooking.findMany({
      where: { centerId, ...(status ? { status } : {}) },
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
        createdAt: true,
        updatedAt: true,
        study: { select: { id: true, name: true, category: true, price: true, durationMin: true } },
      },
      orderBy: [{ date: 'asc' }, { time: 'asc' }, { createdAt: 'desc' }],
      take: limit,
    });

    const counts = await Promise.all(
      [...allowedStatuses].map(async (value) => [value, await (prisma as any).diagnosticBooking.count({ where: { centerId, status: value } })] as const),
    );

    return res.json({ ok: true, data: { bookings, counts: Object.fromEntries(counts) } });
  } catch (error) {
    console.error('[Diagnostics] center booking inbox', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить заявки' });
  }
});

publicDiagnosticsBookingRouter.patch('/diagnostics/center/:centerId/bookings/:id', authenticate, async (req: AuthRequest, res: any) => {
  try {
    const centerId = String(req.params.centerId || '').trim();
    const id = String(req.params.id || '').trim();
    if (!centerId || !id) return res.status(400).json({ ok: false, error: 'centerId и booking id обязательны' });
    if (!(await canAccessCenter(req.user, centerId))) {
      return res.status(403).json({ ok: false, error: 'Нет доступа к диагностическому центру' });
    }

    const requestedStatus = String(req.body?.status || '').trim();
    const allowedTransitions: Record<string, string[]> = {
      pending: ['confirmed', 'declined', 'cancelled'],
      confirmed: ['in_progress', 'cancelled'],
      in_progress: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
      declined: [],
    };

    const current = await (prisma as any).diagnosticBooking.findFirst({
      where: { id, centerId },
      select: { id: true, centerId: true, status: true, patientName: true, studyId: true, date: true, time: true },
    });
    if (!current) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    if (!requestedStatus || !Object.prototype.hasOwnProperty.call(allowedTransitions, current.status) || !allowedTransitions[current.status].includes(requestedStatus)) {
      return res.status(409).json({ ok: false, error: `Переход ${current.status} → ${requestedStatus} недоступен` });
    }

    const updated = await (prisma as any).diagnosticBooking.update({
      where: { id },
      data: { status: requestedStatus },
      select: { id: true, centerId: true, studyId: true, patientName: true, patientPhone: true, date: true, time: true, durationMin: true, notes: true, status: true, createdAt: true, updatedAt: true },
    });

    await emit('diagnostics.booking.status_changed', {
      centerId,
      bookingId: updated.id,
      status: updated.status,
      previousStatus: current.status,
      userId: req.user?.id || 'system',
    });

    if (requestedStatus === 'confirmed' || requestedStatus === 'declined') {
      await notifyCenterStaff(
        centerId,
        requestedStatus === 'confirmed' ? 'Заявка на диагностику подтверждена' : 'Заявка на диагностику отклонена',
        'Статус заявки на диагностику изменён. Откройте раздел диагностики для подробностей.',
      );
    }

    return res.json({ ok: true, data: updated });
  } catch (error) {
    console.error('[Diagnostics] center booking update', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось изменить заявку' });
  }
});
