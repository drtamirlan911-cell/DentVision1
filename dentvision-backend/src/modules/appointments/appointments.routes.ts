import { Router } from 'express';
import type { Response as ExpressResponse } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { publish, publishGrowthEvent } from '../../lib/events.js';
import { ensurePatientAssignment } from '../../lib/patientAssignment.js';
import { auditFromReq } from '../compliance/audit.service.js';
import { uid, paginate, paginatedResponse } from '../../lib/helpers.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import {
  buildMeta,
  findScheduleConflicts,
  hasClinicalAppointmentFields,
  parseMeta,
  serializeAppointmentForRole,
  toDbStatus,
} from '../crm/appointmentMeta.js';
import { permissionsSatisfy } from '../../lib/permissions.js';
import { resolveUserPermissions } from '../../lib/resolvePermissions.js';
import { metaFromClosedVisit } from '../crm/payroll.js';
import { resolveDeductionPlan, applyDeductionPlan } from '../inventory/deductionRules.js';
import { loadClinicAccess, blockClinicWrites, requireClinicWritable } from '../../middleware/planGate.js';
import { resolveClinicBranchAccess } from '../../lib/clinicBranchAccess.js';
import { isClinicMember } from '../../lib/orgContext.js';

export const appointmentsRouter = Router();

appointmentsRouter.use(authenticate);
appointmentsRouter.use(loadClinicAccess);
appointmentsRouter.use(blockClinicWrites);

const patientSelect = { id: true, firstName: true, lastName: true, phone: true } as const;

async function requireClinicalAppointmentWrite(
  req: AuthRequest,
  res: ExpressResponse,
  body: Record<string, unknown>,
): Promise<boolean> {
  if (!hasClinicalAppointmentFields(body)) return true;

  const user = req.user;
  if (!user?.id) {
    res.status(401).json({ ok: false, error: 'Требуется авторизация' } satisfies ApiResponse);
    return false;
  }

  const permissions = await resolveUserPermissions(
    user.id,
    user.organizationId || user.clinicId,
    String(user.role || ''),
  );
  if (permissionsSatisfy(new Set(permissions), 'medical.write')) return true;

  res.status(403).json({
    ok: false,
    error: 'Запись диагноза и номера зуба доступна только клиническим ролям',
  } satisfies ApiResponse);
  return false;
}

async function branchScope(req: AuthRequest, clinicId: string): Promise<Record<string, unknown>> {
  const role = String(req.user?.role || '').toUpperCase();
  if (role === 'SUPERADMIN') return {};

  const access = await resolveClinicBranchAccess({
    userId: req.user?.id || '',
    clinicId,
    organizationId: req.user?.organizationId,
    role,
    requestedBranchId: req.user?.branchId,
  });
  if (!access) return { branchId: '__NO_BRANCH_ACCESS__' };

  // Organization-wide roles may read all active branches only when no branch
  // is selected. A selected branch narrows even OWNER/ADMIN calendar queries.
  if (access.roleScope === 'ORGANIZATION' && !access.branchId) return {};
  if (access.branchId) return { branchId: access.branchId };
  return { branchId: '__NO_BRANCH_ACCESS__' };
}


appointmentsRouter.get('/', requirePermission('appointment.read'), async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);
    const page = parseInt(req.query.page as string) || 1;
    const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
    const { skip, take } = paginate(page, limit);
    const { from, to, doctorId, status } = req.query as Record<string, string | undefined>;
    const where: Record<string, unknown> = { clinicId, ...(await branchScope(req, clinicId)) };
    if (from || to) where.date = { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) };
    if (doctorId) where.doctorId = doctorId;
    if (status) where.status = toDbStatus(status);
    const [appointments, total] = await Promise.all([
      prisma.appointment.findMany({ where, skip, take, include: { patient: { select: patientSelect } }, orderBy: [{ date: 'asc' }, { time: 'asc' }] }),
      prisma.appointment.count({ where }),
    ]);
    return res.json({ ok: true, data: paginatedResponse(appointments.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role)), total, page, limit) } satisfies ApiResponse);
  } catch (error) {
    console.error('List appointments error:', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при получении списка записей' } satisfies ApiResponse);
  }
});

appointmentsRouter.get('/conflicts', requirePermission('appointment.read'), async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);
    const { doctorId, date, time, duration, excludeId, patientId, chairId } = req.query as Record<string, string>;
    if (!date || !time) return res.status(400).json({ ok: false, error: 'date и time обязательны' } satisfies ApiResponse);
    const dayStart = new Date(date), dayEnd = new Date(date);
    dayEnd.setHours(23, 59, 59, 999);
    const conflicts = findScheduleConflicts({
      candidates: await prisma.appointment.findMany({ where: { clinicId, ...(await branchScope(req, clinicId)), date: { gte: dayStart, lte: dayEnd }, status: { notIn: ['cancelled', 'no_show'] }, ...(excludeId ? { id: { not: excludeId } } : {}) }, include: { patient: { select: patientSelect } } }),
      doctorId, patientId, chairId, time, duration: parseInt(duration || '30', 10) || 30, excludeId,
    });
    return res.json({ ok: true, data: { hasConflict: conflicts.length > 0, conflicts: conflicts.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role)) } } satisfies ApiResponse);
  } catch (error) {
    console.error('Appointment conflicts error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось проверить конфликты' } satisfies ApiResponse);
  }
});

appointmentsRouter.post('/', requirePermission('appointment.write'), requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);
    const body = req.body || {};
    if (!(await requireClinicalAppointmentWrite(req, res, body))) return;
    const { id, patientId: bodyPatientId, doctorId: bodyDoctorId, date: bodyDate, time, duration, type, notes, status, force, chairId } = body;
    const existing = id ? await prisma.appointment.findFirst({ where: { id, clinicId, ...(await branchScope(req, clinicId)) } }) : null;
    const patientId = bodyPatientId || existing?.patientId;
    const doctorId = bodyDoctorId || existing?.doctorId;
    const date = bodyDate || (existing?.date ? existing.date.toISOString().slice(0, 10) : undefined);
    if (!patientId || !doctorId || !date) return res.status(400).json({ ok: false, error: 'Пациент, врач и дата обязательны' } satisfies ApiResponse);
    const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId, ...(await branchScope(req, clinicId)) }, select: { id: true, branchId: true } });
    if (!patient) return res.status(404).json({ ok: false, error: 'Пациент не найден' } satisfies ApiResponse);
    const doctorHasBranchAccess = patient.branchId
      ? Boolean(await resolveClinicBranchAccess({
        userId: doctorId,
        clinicId,
        organizationId: req.user?.organizationId,
        role: 'DOCTOR',
        requestedBranchId: patient.branchId,
      }))
      : await isClinicMember(doctorId, clinicId);
    if (!doctorHasBranchAccess) {
      return res.status(400).json({
        ok: false,
        error: 'Указанный врач не имеет доступа к филиалу пациента',
      } satisfies ApiResponse);
    }
    const apptTime = time || existing?.time || '09:00';
    const apptDuration = duration || existing?.duration || 30;
    const dayStart = new Date(date), dayEnd = new Date(date);
    dayEnd.setHours(23, 59, 59, 999);
    const slotChanged = Boolean(bodyPatientId || bodyDoctorId || bodyDate || time !== undefined || duration !== undefined || chairId !== undefined);
    let scheduleWarnings: ReturnType<typeof serializeAppointmentForRole>[] = [];
    if (!force && slotChanged) {
      const candidates = await prisma.appointment.findMany({ where: { clinicId, ...(await branchScope(req, clinicId)), date: { gte: dayStart, lte: dayEnd }, status: { notIn: ['cancelled', 'no_show'] }, ...(id ? { id: { not: id } } : {}) } });
      const conflicts = findScheduleConflicts({ candidates, doctorId, patientId, chairId: chairId || body.chairId, time: apptTime, duration: apptDuration, excludeId: id });
      if (conflicts.length > 0) {
        const clinicSettings = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { settings: true } });
        const mode = String(((clinicSettings?.settings && typeof clinicSettings.settings === 'object' ? (clinicSettings.settings as Record<string, unknown>).scheduleConflictMode : '') || 'warn'));
        if (mode === 'block') return res.status(409).json({ ok: false, error: 'Конфликт записи: врач, пациент или кресло уже заняты в это время', data: { conflicts: conflicts.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role)) } });
        scheduleWarnings = conflicts.map((appointment) => serializeAppointmentForRole(appointment, req.user?.role));
      }
    }
    const meta = buildMeta(body, parseMeta(existing?.meta));
    const serviceLabel = meta.serviceName || type || existing?.type || null;
    const branchId = patient?.branchId ?? existing?.branchId ?? null;
    const appointment = existing
      ? await prisma.appointment.update({ where: { id: existing.id }, data: { patientId, doctorId, date: new Date(date), time: apptTime, duration: apptDuration, type: serviceLabel, notes: notes ?? existing.notes, status: status ? toDbStatus(status) : existing.status, meta: meta as any, branchId }, include: { patient: { select: patientSelect } } })
      : await prisma.appointment.create({ data: { id: id || uid(), clinicId, patientId, doctorId, date: new Date(date), time: apptTime, duration: apptDuration, type: serviceLabel, notes: notes || null, status: toDbStatus(status), meta: meta as any, branchId }, include: { patient: { select: patientSelect } } });
    if (!existing) {
      publish('appointment.created', { clinicId, appointmentId: appointment.id, patientId: appointment.patientId, doctorId: appointment.doctorId, userId: req.user?.id });
      const appointmentCount = await prisma.appointment.count({ where: { clinicId } });
      if (appointmentCount === 1) publishGrowthEvent({ event: 'FIRST_APPOINTMENT_CREATED', userId: req.user?.id, clinicId, entityId: appointment.id, source: 'appointments.create' });
    } else {
      await ensurePatientAssignment({ clinicId, patientId: appointment.patientId, userId: appointment.doctorId });
      await auditFromReq(req, { action: 'appointment.updated', entity: 'appointment', entityId: appointment.id });
    }
    return res.status(existing ? 200 : 201).json({ ok: true, data: serializeAppointmentForRole(appointment, req.user?.role), ...(scheduleWarnings.length > 0 ? { warnings: { conflicts: scheduleWarnings } } : {}) } satisfies ApiResponse);
  } catch (error) {
    console.error('Upsert appointment error:', error);
    const prismaError = error as { code?: string; meta?: { target?: unknown } };
    const target = Array.isArray(prismaError.meta?.target) ? prismaError.meta?.target.map(String) : [];
    if (prismaError.code === 'P2002' && target.includes('clinicId') && target.includes('patientId') && target.includes('date') && target.includes('time')) {
      return res.status(409).json({ ok: false, error: 'Такая запись на это время уже существует' } satisfies ApiResponse);
    }
    return res.status(500).json({ ok: false, error: 'Ошибка при сохранении записи' } satisfies ApiResponse);
  }
});

appointmentsRouter.patch('/:id/status', requirePermission('appointment.write'), requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);
    const existing = await prisma.appointment.findFirst({ where: { id: req.params.id as string, clinicId, ...(await branchScope(req, clinicId)) } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Запись не найдена' } satisfies ApiResponse);
    const status = req.body?.status;
    const appointment = await prisma.appointment.update({ where: { id: existing.id }, data: { status: toDbStatus(status), meta: buildMeta({ status }, parseMeta(existing.meta)) as any }, include: { patient: { select: patientSelect } } });
    await auditFromReq(req, { action: 'appointment.status_changed', entity: 'appointment', entityId: appointment.id, details: { from: existing.status, to: appointment.status } });
    return res.json({ ok: true, data: serializeAppointmentForRole(appointment, req.user?.role) } satisfies ApiResponse);
  } catch (error) {
    console.error('Update appointment status error:', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при обновлении статуса записи' } satisfies ApiResponse);
  }
});

appointmentsRouter.post('/:id/close', requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId, userId = req.user?.id;
    if (!clinicId || !userId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);
    const existing = await prisma.appointment.findFirst({ where: { id: req.params.id as string, clinicId, ...(await branchScope(req, clinicId)) }, include: { patient: { select: patientSelect } } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Запись не найдена' } satisfies ApiResponse);
    const role = String(req.user?.role || '').toUpperCase();
    if (!['OWNER', 'ADMIN', 'MANAGER', 'SUPERADMIN'].includes(role) && existing.doctorId !== userId) return res.status(403).json({ ok: false, error: 'Можно закрыть только свои приёмы' } satisfies ApiResponse);
    const body = (req.body || {}) as Record<string, unknown>;
    if (!(await requireClinicalAppointmentWrite(req, res, body))) return;
    const prevMeta = parseMeta(existing.meta), meta = metaFromClosedVisit(prevMeta, body);
    const deducted: string[] = [], shortages: Array<{ itemId: string; name: string; requested: number; taken: number }> = [];
    const firstClose = await prisma.appointment.updateMany({ where: { id: existing.id, clinicId, ...(await branchScope(req, clinicId)), status: { not: 'completed' } }, data: { status: 'completed' } });
    if (firstClose.count === 1 && !prevMeta.inventoryDeducted) {
      const plan = await resolveDeductionPlan(prisma, { clinicId, serviceCodes: (meta.services || []).map((line) => (line as { code?: string }).code).filter((code): code is string => typeof code === 'string' && code.length > 0), diagnosisText: meta.diagnosis });
      if (plan.length > 0) {
        const outcome = await prisma.$transaction((tx) => applyDeductionPlan(tx, { clinicId, appointmentId: existing.id, plan, userId }));
        for (const line of outcome.deducted) deducted.push(line.unit ? `${line.name} × ${line.quantity} ${line.unit}` : `${line.name} × ${line.quantity}`);
        shortages.push(...outcome.short);
        if (outcome.deducted.length > 0) meta.inventoryDeducted = true;
      }
    }
    const appointment = await prisma.appointment.update({ where: { id: existing.id }, data: { status: 'completed', notes: body.notes !== undefined ? String(body.notes) : existing.notes, type: meta.serviceName || existing.type, meta: meta as any }, include: { patient: { select: patientSelect } } });
    await auditFromReq(req, { action: 'appointment.closed', entity: 'appointment', entityId: appointment.id, details: { deducted, shortages } });
    return res.json({ ok: true, data: { appointment: serializeAppointmentForRole(appointment, req.user?.role), deducted, shortages } } satisfies ApiResponse);
  } catch (error) {
    console.error('Close appointment error:', error);
    return res.status(500).json({ ok: false, error: 'Не удалось закрыть приём' } satisfies ApiResponse);
  }
});

appointmentsRouter.delete('/:id', requirePermission('appointment.write'), requireClinicWritable, async (req: AuthRequest, res) => {
  try {
    const clinicId = req.user?.clinicId;
    if (!clinicId) return res.status(400).json({ ok: false, error: 'Клиника не указана' } satisfies ApiResponse);
    const existing = await prisma.appointment.findFirst({ where: { id: req.params.id as string, clinicId, ...(await branchScope(req, clinicId)) } });
    if (!existing) return res.status(404).json({ ok: false, error: 'Запись не найдена' } satisfies ApiResponse);
    const appointment = await prisma.appointment.update({ where: { id: existing.id }, data: { status: 'cancelled' }, include: { patient: { select: patientSelect } } });
    await auditFromReq(req, { action: 'appointment.cancelled', entity: 'appointment', entityId: appointment.id });
    return res.json({ ok: true, data: serializeAppointmentForRole(appointment, req.user?.role) } satisfies ApiResponse);
  } catch (error) {
    console.error('Cancel appointment error:', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при отмене записи' } satisfies ApiResponse);
  }
});
