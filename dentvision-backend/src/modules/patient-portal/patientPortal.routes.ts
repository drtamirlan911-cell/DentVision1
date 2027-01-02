import { Router } from 'express';
import { createHash } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { requireConsent } from '../../middleware/consentGate.js';
import { getRequiredConsents } from '../compliance/compliance.service.js';
import { decryptPatientFields, encryptMedicalHistory, isClientSuppliedEncryptedMedicalHistory, isStructuredMedicalHistoryRoot } from '../../lib/phi.js';
import { resolvePatientForUser } from './patientLink.js';
import { isStorageKey, keyFromStorageUrl, signedDownloadUrl, storageConfigured } from '../../lib/storage.js';
import * as crossClinicSvc from '../cross-clinic/cross-clinic.service.js';
import * as portalSvc from './patientPortal.service.js';
import { resolveClinicAccess as resolveClinicSubscriptionAccess } from '../billing/planEntitlements.js';
import type { AuthRequest } from '../../types/index.js';

function safeErrorKind(error: unknown): 'Error' | 'NonError' {
  return error instanceof Error ? 'Error' : 'NonError';
}

export const patientPortalRouter = Router();
patientPortalRouter.use(authenticate);

/** Patient invitation claims run before the medical-data consent gate, but never return clinical data. */
/** Claim only with a short-lived, single-use invitation issued by clinic staff. */
patientPortalRouter.post('/claim', async (req: AuthRequest, res) => {
  try {
    const token = String(req.body?.token || '').trim();
    if (!/^[A-Za-z0-9_-]{40,128}$/.test(token)) {
      return res.status(400).json({ ok: false, error: 'Ссылка для привязки недействительна или истекла' });
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const now = new Date();
    const result = await prisma.$transaction(async (tx: any) => {
      const invitation = await tx.patientPortalLinkToken.findFirst({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        select: { id: true, patientId: true },
      });
      if (!invitation) return { kind: 'invalid' as const };

      const patient = await tx.patient.findFirst({
        where: { id: invitation.patientId, deletedAt: null },
        select: { id: true, clinicId: true, userId: true },
      });
      if (!patient) return { kind: 'invalid' as const };
      if (patient.userId && patient.userId !== req.user!.id) return { kind: 'claimed' as const };

      const existing = await tx.patient.findFirst({
        where: { userId: req.user!.id, clinicId: patient.clinicId, deletedAt: null },
        select: { id: true },
      });
      if (existing && existing.id !== patient.id) return { kind: 'account-conflict' as const };

      if (!patient.userId) {
        const linked = await tx.patient.updateMany({
          where: { id: patient.id, userId: null, deletedAt: null },
          data: { userId: req.user!.id },
        });
        if (linked.count !== 1) return { kind: 'claimed' as const };
      }

      const consumed = await tx.patientPortalLinkToken.updateMany({
        where: { id: invitation.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) throw new Error('PATIENT_PORTAL_INVITATION_RACE');
      return { kind: 'linked' as const, clinicId: patient.clinicId };
    });

    if (result.kind === 'invalid') return res.status(404).json({ ok: false, error: 'Ссылка для привязки недействительна или истекла' });
    if (result.kind === 'claimed') return res.status(409).json({ ok: false, error: 'Эта ссылка уже использована. Попросите клинику выдать новую.' });
    if (result.kind === 'account-conflict') return res.status(409).json({ ok: false, error: 'В этом аккаунте уже связана другая карта этой клиники.' });
    return res.json({ ok: true, data: { linked: true, clinicId: result.clinicId, matchedBy: 'clinic_invitation' } });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: 'Не удалось привязать карту. Попробуйте позже.' });
  }
});

patientPortalRouter.post('/link', async (req: AuthRequest, res) => { try { const body = req.body || {}; const clinicId = body.clinicId as string; if (!clinicId) return res.status(400).json({ ok: false, error: 'clinicId обязателен' }); if (await isClinicOrganizationArchived(clinicId)) return res.status(404).json({ ok: false, error: 'Клиника не найдена' }); const clinic = await (prisma as any).clinic.findUnique({ where: { id: clinicId }, select: { id: true, name: true } }); if (!clinic) return res.status(404).json({ ok: false, error: 'Клиника не найдена' }); const match = await resolvePatientForUser(req.user!, { clinicId: clinic.id }); if (match) return res.json({ ok: true, data: { clinicName: clinic.name, alreadyLinked: match.via === 'userId', linkedExisting: match.via !== 'userId', matchedBy: match.via } }); return res.status(403).json({ ok: false, error: 'Аккаунт ещё не связан с картой. Попросите клинику выдать одноразовую ссылку для привязки' }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });

// Consent status is non-clinical metadata and must be available before the patient can accept.
patientPortalRouter.get('/consents/required', async (req: AuthRequest, res) => {
  try {
    const status = await getRequiredConsents(req.user!.id, 'patient');
    return res.json({ ok: true, data: { audience: 'patient', ...status } });
  } catch {
    return res.status(503).json({ ok: false, error: 'Не удалось проверить документы пациента', code: 'CONSENT_STATUS_UNAVAILABLE' });
  }
});

// Return only a no-record marker before the link is established. Once a card is linked,
// the response is gated by patient-specific consent before any clinical fields are selected.
patientPortalRouter.get('/me', async (req: AuthRequest, res) => {
  try {
    const match = await resolvePatientForUser(req.user!);
    if (!match) return res.json({ ok: true, data: { noPatientRecord: true } });

    const status = await getRequiredConsents(req.user!.id, 'patient');
    if (!status.allSatisfied) {
      return res.status(403).json({
        ok: false,
        error: 'Для доступа к медицинским данным необходимо актуальное согласие пациента.',
        code: 'CONSENT_REQUIRED',
        data: {
          pending: status.pending,
          items: status.items.filter((item) => item.mandatory && item.status !== 'accepted'),
          acceptUrl: '/api/compliance/consents',
        },
      });
    }

    const patient = await getPatientRecord(req.user!);
    if (!patient) return res.json({ ok: true, data: { noPatientRecord: true } });
    return res.json({ ok: true, data: patient });
  } catch {
    return res.status(503).json({ ok: false, error: 'Не удалось проверить доступ к карте пациента', code: 'CONSENT_STATUS_UNAVAILABLE' });
  }
});

patientPortalRouter.get('/clinics', async (req: AuthRequest, res) => { try { const search = String(req.query.search || '').trim(); if (!search || search.length < 2) return res.json({ ok: true, data: [] }); const clinics = await (prisma as any).clinic.findMany({ where: { name: { contains: search, mode: 'insensitive' } }, select: { id: true, name: true, city: true }, take: 50 }); const archivedRows = clinics.length ? await prisma.organization.findMany({ where: { originalType: 'Clinic', originalId: { in: clinics.map((clinic: any) => clinic.id) }, archivedAt: { not: null } }, select: { originalId: true } }) : []; const archivedIds = new Set(archivedRows.map((row) => row.originalId)); return res.json({ ok: true, data: clinics.filter((clinic: any) => !archivedIds.has(clinic.id)).slice(0, 10) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });

patientPortalRouter.use(requireConsent('patient'));

async function getPatientRecord(user: { id: string; email?: string | null; phone?: string | null }) {
  const match = await resolvePatientForUser(user);
  if (!match) return null;
  const patient = await (prisma as any).patient.findUnique({ where: { id: match.id }, select: { id: true, firstName: true, lastName: true, phone: true, email: true, iin: true, birthDate: true, gender: true, address: true, medicalHistory: true, clinicId: true, clinic: { select: { id: true, name: true } } } });
  return decryptPatientFields(patient);
}



async function getPatientSummary(user: { id: string; email?: string | null; phone?: string | null }) {
  const match = await resolvePatientForUser(user);
  if (!match) return null;
  return (prisma as any).patient.findUnique({
    where: { id: match.id },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      birthDate: true,
      gender: true,
      address: true,
      clinicId: true,
      clinic: { select: { id: true, name: true } },
    },
  });
}

patientPortalRouter.get('/me/summary', async (req: AuthRequest, res) => {
  try {
    const patient = await getPatientSummary(req.user!);
    if (!patient) return res.json({ ok: true, data: { noPatientRecord: true } });
    return res.json({ ok: true, data: patient });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить профиль. Попробуйте позже.' });
  }
});


function getPortalPageOptions(req: AuthRequest) {
  return {
    limit: Number.parseInt(String(req.query.limit ?? '50'), 10),
    offset: Number.parseInt(String(req.query.offset ?? '0'), 10),
  };
}

function resolvePatientId(req: AuthRequest): string | null { return (req as any)._patientId || req.user?.id || null; }
async function ensurePatient(req: AuthRequest, res: any, next: any) { const match = await resolvePatientForUser(req.user!); if (!match) return res.status(403).json({ ok: false, error: 'Patient record not found. Ask your clinic to link your account.' }); (req as any)._patientId = match.id; return next(); }

patientPortalRouter.get('/medical-history', ensurePatient, async (req: AuthRequest, res) => {
  try {
    const patientId = resolvePatientId(req)!;
    const patient = await (prisma as any).patient.findUnique({
      where: { id: patientId },
      select: { medicalHistory: true, notes: true, updatedAt: true },
    });
    if (!patient) return res.status(404).json({ ok: false, error: 'Карточка пациента не найдена' });
    const decoded = decryptPatientFields(patient);
    const medicalHistory = decoded?.medicalHistory ?? null;
    const historyRecord = medicalHistory && typeof medicalHistory === 'object' && !Array.isArray(medicalHistory)
      ? medicalHistory as Record<string, unknown>
      : null;
    let teeth = historyRecord?.teeth && typeof historyRecord.teeth === 'object' && !Array.isArray(historyRecord.teeth)
      ? historyRecord.teeth as Record<string, unknown>
      : {};

    // Older cards may have Tooth rows even when the JSON history envelope has
    // no chart yet. Preserve the patient-visible chart from the canonical rows.
    if (Object.keys(teeth).length === 0) {
      const toothRows = await prisma.tooth.findMany({
        where: { patientId },
        select: { number: true, condition: true, diagnosis: true, notes: true },
        orderBy: { number: 'asc' },
      });
      teeth = Object.fromEntries(toothRows.map((row) => {
        let note = row.notes ?? null;
        let surfaces: Record<string, unknown> = {};
        if (typeof note === 'string') {
          try {
            const parsed = JSON.parse(note);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              const record = parsed as Record<string, unknown>;
              if (record.surfaces && typeof record.surfaces === 'object' && !Array.isArray(record.surfaces)) {
                surfaces = record.surfaces as Record<string, unknown>;
              }
              note = typeof record.note === 'string' ? record.note : null;
            }
          } catch {
            // Legacy plain-text tooth notes remain readable as notes.
          }
        }
        return [String(row.number), {
          status: row.condition ?? undefined,
          diagnosis: row.diagnosis ?? null,
          notes: note,
          surfaces,
        }];
      }));
    }

    return res.json({
      ok: true,
      data: {
        medicalHistory,
        clinicNotes: decoded?.notes ?? null,
        teeth,
        updatedAt: patient.updatedAt,
      },
    });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить медицинскую историю. Попробуйте позже.' });
  }
});

patientPortalRouter.get('/appointments', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getAppointments(resolvePatientId(req), getPortalPageOptions(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/treatments', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getTreatments(resolvePatientId(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/treatment-plans', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getTreatmentPlans(resolvePatientId(req), getPortalPageOptions(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/visits', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getVisits(resolvePatientId(req), getPortalPageOptions(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/invoices', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getInvoices(resolvePatientId(req), getPortalPageOptions(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/documents', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getDocuments(resolvePatientId(req), getPortalPageOptions(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/documents/:id/content', ensurePatient, async (req: AuthRequest, res) => { try { const pid = resolvePatientId(req); const doc = await (prisma as any).document.findFirst({ where: { id: req.params.id, patientId: pid }, select: { url: true, type: true, name: true } }); if (!doc) return res.status(404).json({ ok: false, error: 'Документ не найден' }); const url = String(doc.url || ''); if (url.startsWith('data:text/plain')) { const base64Match = url.match(/;base64,(.+)$/); const content = base64Match ? Buffer.from(base64Match[1], 'base64').toString('utf-8') : decodeURIComponent(url.replace(/^data:text\/plain;charset=utf-8,/, '')); res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.name || 'document')}.txt"`); return res.send(content); } if (url.startsWith('http://') || url.startsWith('https://')) return res.redirect(url); if (isStorageKey(url)) { if (!storageConfigured()) return res.status(503).json({ ok: false, error: 'Файловое хранилище не настроено' }); return res.redirect(await signedDownloadUrl(keyFromStorageUrl(url))); } return res.status(410).json({ ok: false, error: 'Документ недоступен для скачивания' }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/diagnostics', ensurePatient, async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await portalSvc.getDiagnostics(resolvePatientId(req), getPortalPageOptions(req)) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.put('/me/profile', ensurePatient, async (req: AuthRequest, res) => {
  try {
    const pid = resolvePatientId(req);
    const clinicId = pid ? await resolvePatientClinicId(pid) : null;
    if (!clinicId) return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    if (!(await ensureClinicWritableForPatient(req, res, clinicId))) return;

    const body = req.body || {};
    const data: Record<string, unknown> = {};
    if (body.phone !== undefined) data.phone = String(body.phone);
    if (body.email !== undefined) data.email = String(body.email);
    if (body.address !== undefined) data.address = String(body.address);
    if (body.medicalHistory !== undefined) {
      const history = body.medicalHistory;
      if (isClientSuppliedEncryptedMedicalHistory(history)) {
        return res.status(400).json({ ok: false, error: 'Передайте медицинскую историю в исходном формате' });
      }
      if (history !== null && !isStructuredMedicalHistoryRoot(history)) {
        return res.status(400).json({ ok: false, error: 'Медицинская история должна быть объектом' });
      }
      data.medicalHistory = encryptMedicalHistory(history);
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ ok: false, error: 'Нет полей для обновления' });
    }

    const current = await (prisma as any).patient.findFirst({
      where: { id: pid },
      select: { id: true, clinicId: true, updatedAt: true },
    });
    if (!current) return res.status(404).json({ ok: false, error: 'Карточка пациента не найдена' });
    const updated = await (prisma as any).patient.updateMany({
      where: { id: pid, clinicId: current.clinicId, updatedAt: current.updatedAt },
      data,
    });
    if (updated.count !== 1) {
      return res.status(409).json({ ok: false, error: 'Данные пациента изменились параллельно. Обновите страницу и повторите.' });
    }
    return res.json({ ok: true, data: { updated: Object.keys(data) } });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' });
  }
});
patientPortalRouter.post('/appointments/:id/cancel', ensurePatient, async (req: AuthRequest, res) => { try { const patientId = resolvePatientId(req); const clinicId = patientId ? await resolvePatientClinicId(patientId) : null; if (!clinicId) return res.status(404).json({ ok: false, error: 'Клиника не найдена' }); if (!(await ensureClinicWritableForPatient(req, res, clinicId))) return; const result = await portalSvc.cancelAppointment(patientId, String(req.params.id)); return res.json({ ok: true, data: result }); } catch (e: any) { if (e instanceof portalSvc.PortalActionError) return res.status(e.code === 'NOT_FOUND' ? 404 : 400).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
async function resolvePatientClinicId(patientId: string): Promise<string | null> { const patient = await (prisma as any).patient.findUnique({ where: { id: patientId }, select: { clinicId: true } }); return patient?.clinicId ?? null; }

async function isClinicOrganizationArchived(clinicId: string): Promise<boolean> {
  const organization = await prisma.organization.findFirst({
    where: { originalType: 'Clinic', originalId: clinicId, archivedAt: { not: null } },
    select: { id: true },
  });
  return Boolean(organization);
}

async function ensureClinicWritableForPatient(req: AuthRequest, res: any, clinicId: string): Promise<boolean> {
  try {
    if (await isClinicOrganizationArchived(clinicId)) {
      res.status(410).json({ ok: false, error: 'Организация архивирована', code: 'ORGANIZATION_ARCHIVED' });
      return false;
    }
    const access = await resolveClinicSubscriptionAccess(clinicId);
    if (!access) { res.status(404).json({ ok: false, error: 'Клиника не найдена' }); return false; }
    if (access.writeBlocked) { res.status(402).json({ ok: false, error: 'Клиника работает в режиме только для чтения после окончания пробного периода.', code: 'SUBSCRIPTION_EXPIRED' }); return false; }
    return true;
  } catch (error) {
    console.error('[patient-portal] clinic subscription guard (' + safeErrorKind(error) + ')');
    res.status(503).json({ ok: false, error: 'Не удалось проверить подписку клиники', code: 'CLINIC_ACCESS_UNVERIFIED' });
    return false;
  }
}
patientPortalRouter.get('/available-slots', ensurePatient, async (req: AuthRequest, res) => {
  try {
    const patientId = resolvePatientId(req)!;
    const patient = await (prisma as any).patient.findUnique({
      where: { id: patientId },
      select: { clinicId: true, branchId: true },
    });
    const clinicId = patient?.clinicId || null;
    const branchId = patient?.branchId || null;
    if (!clinicId || await isClinicOrganizationArchived(clinicId)) {
      return res.status(404).json({ ok: false, error: 'Клиника не найдена' });
    }
    if (!branchId) {
      return res.status(409).json({
        ok: false,
        error: 'Филиал карточки пациента ещё не определён. Обратитесь в клинику.',
        code: 'PATIENT_BRANCH_UNASSIGNED',
      });
    }
    if (!(await portalSvc.isActiveClinicBranch(clinicId, branchId))) {
      return res.status(409).json({
        ok: false,
        error: 'Филиал карточки пациента больше не доступен для записи.',
        code: 'PATIENT_BRANCH_INACTIVE',
      });
    }
    const date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ ok: false, error: 'Ожидается дата в формате YYYY-MM-DD' });
    }
    const doctorId = req.query.doctorId ? String(req.query.doctorId) : null;
    return res.json({
      ok: true,
      data: await portalSvc.getAvailableSlots(clinicId, date, doctorId, branchId, patientId),
    });
  } catch (e: any) {
    if (e instanceof portalSvc.PortalActionError) {
      return res.status(e.code === 'NOT_FOUND' ? 404 : 400).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' });
    }
    return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' });
  }
});
patientPortalRouter.post('/appointments/request', ensurePatient, async (req: AuthRequest, res) => { try { const patientId = resolvePatientId(req)!; const clinicId = await resolvePatientClinicId(patientId); if (!clinicId) return res.status(404).json({ ok: false, error: 'Клиника не найдена' }); if (!(await ensureClinicWritableForPatient(req, res, clinicId))) return; const body = (req.body || {}) as Record<string, unknown>; const date = String(body.date || ''); const time = String(body.time || '').trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ ok: false, error: 'Ожидается дата в формате YYYY-MM-DD' }); if (!time) return res.status(400).json({ ok: false, error: 'Не выбрано время' }); const result = await portalSvc.requestAppointment({ patientId, clinicId, date, time, doctorId: body.doctorId ? String(body.doctorId) : null, serviceName: body.serviceName ? String(body.serviceName).slice(0, 200) : null, notes: body.notes ? String(body.notes).slice(0, 500) : null, releaseId: body.releaseId ? String(body.releaseId) : null }); return res.json({ ok: true, data: result }); } catch (e: any) { if (e instanceof portalSvc.PortalActionError) return res.status(e.code === 'NOT_FOUND' ? 404 : 400).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/access-requests', async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await crossClinicSvc.listAccessRequests(req.user!.id) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.post('/access-requests/:grantId/approve', async (req: AuthRequest, res) => { try { const ok = await crossClinicSvc.approveRequest(String(req.params.grantId), req.user!.id); if (!ok) return res.status(404).json({ ok: false, error: 'Запрос не найден' }); return res.json({ ok: true, data: { approved: true } }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.post('/access-requests/:grantId/decline', async (req: AuthRequest, res) => { try { const ok = await crossClinicSvc.declineRequest(String(req.params.grantId), req.user!.id); if (!ok) return res.status(404).json({ ok: false, error: 'Запрос не найден' }); return res.json({ ok: true, data: { declined: true } }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/access-grants', async (req: AuthRequest, res) => { try { return res.json({ ok: true, data: await crossClinicSvc.listAccessGrants(req.user!.id) }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.post('/access-grants/:grantId/revoke', async (req: AuthRequest, res) => { try { const ok = await crossClinicSvc.revokeGrant(String(req.params.grantId), req.user!.id); if (!ok) return res.status(404).json({ ok: false, error: 'Доступ не найден' }); return res.json({ ok: true, data: { revoked: true } }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
patientPortalRouter.get('/access-log', async (req: AuthRequest, res) => { try { const log = await crossClinicSvc.getAccessLog(req.user!.id); return res.json({ ok: true, data: log }); } catch (e: any) { return res.status(500).json({ ok: false, error: 'Не удалось выполнить запрос. Попробуйте позже.' }); } });
