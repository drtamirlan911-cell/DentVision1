import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { authenticate } from '../../middleware/auth.js';
import { loadClinicAccess, blockClinicWrites } from '../../middleware/planGate.js';
import { requirePermission } from '../../middleware/rbac.js';
import type { AuthRequest, ApiResponse } from '../../types/index.js';
import {
  listActiveSessions,
  expireSession,
  expireAllSessions,
} from './session.service.js';
import {
  getConsents,
  getRequiredConsents,
  getConsentHistory,
  upsertConsent,
  getConsentAuditEvidence,
  getConsentCatalogItem,
  getMedicalFileAccess,
  logMedicalFileAccess,
  getAIActions,
  confirmAIAction,
  getSecurityDashboard,
  runComplianceCheck,
} from './compliance.service.js';
import {
  audienceForRole,
  audienceMatches,
  consentAuditDetails,
} from './consent.catalog.js';
import { auditFromReq } from './audit.service.js';
import { canReadAiActionAggregate, canReadLegacyAiActionDetails } from './aiActionVisibility.js';
import { resolvePatientForUser } from '../patient-portal/patientLink.js';
import { isAdultPatient } from '../patient-portal/patientAge.js';

export const complianceRouter = Router();
complianceRouter.use(authenticate);

// ═══════════════════════════════════════════════════════════════
// SESSION MANAGEMENT
// ═══════════════════════════════════════════════════════════════

complianceRouter.get('/sessions', async (req: AuthRequest, res) => {
  try {
    const sessions = await listActiveSessions(req.user!.id);
    return res.json({ ok: true, data: sessions } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки сессий' } satisfies ApiResponse);
  }
});

complianceRouter.post('/sessions/:id/expire', async (req: AuthRequest, res) => {
  try {
    const sessionId = String(req.params.id);
    const expired = await expireSession(sessionId, req.user!.id);
    if (!expired) {
      // Do not reveal whether another user's session exists.
      return res.status(404).json({ ok: false, error: 'Сессия не найдена' } satisfies ApiResponse);
    }
    await auditFromReq(req, { action: 'SESSION_EXPIRED', entity: 'session', entityId: sessionId });
    return res.json({ ok: true } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка завершения сессии' } satisfies ApiResponse);
  }
});

complianceRouter.post('/sessions/expire-all', async (req: AuthRequest, res) => {
  try {
    await expireAllSessions(req.user!.id);
    await auditFromReq(req, { action: 'ALL_SESSIONS_EXPIRED', entity: 'session' });
    return res.json({ ok: true } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// CONSENT MANAGEMENT
// ═══════════════════════════════════════════════════════════════

complianceRouter.get('/consents', async (req: AuthRequest, res) => {
  try {
    const consents = await getConsents(req.user!.id);
    return res.json({ ok: true, data: consents } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки согласий' } satisfies ApiResponse);
  }
});

complianceRouter.get('/consents/history', async (req: AuthRequest, res) => {
  try {
    const events = await getConsentHistory(req.user!.id);
    return res.json({ ok: true, data: events } satisfies ApiResponse);
  } catch {
    return res.status(500).json({ ok: false, error: 'Не удалось загрузить историю согласий' } satisfies ApiResponse);
  }
});

complianceRouter.get('/consents/required', async (req: AuthRequest, res) => {
  try {
    // The audience is derived from the authenticated role/context only.
    // A query parameter must never let a caller select another party's consent set.
    let audience = audienceForRole({
      role: req.user!.role,
      organizationType: (req.user as any)?.organizationType,
      personType: (req.user as any)?.personType,
    });
    // Legacy patient portal accounts may retain the safe public STUDENT role.
    // Derive patient audience from an actual linked patient card, never a query flag.
    if (audience !== 'patient' && String(req.user!.role).toUpperCase() === 'STUDENT') {
      const linkedPatient = await prisma.patient.findFirst({
        where: { userId: req.user!.id, deletedAt: null },
        select: { id: true },
      });
      if (linkedPatient) audience = 'patient';
    }
    const status = await getRequiredConsents(req.user!.id, audience);
    return res.json({ ok: true, data: {
      audience,
      organizationId: req.user!.organizationId || null,
      organizationType: (req.user as any)?.organizationType || null,
      ...status,
    } } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки требуемых согласий' } satisfies ApiResponse);
  }
});

complianceRouter.post('/consents', async (req: AuthRequest, res) => {
  try {
    const { type, accepted, version } = req.body as { type: string; accepted: boolean; version?: string };
    if (!type || typeof accepted !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'type и accepted обязательны' } satisfies ApiResponse);
    }

    const catalogItem = await getConsentCatalogItem(type);
    if (!catalogItem) {
      return res.status(400).json({ ok: false, error: 'Неизвестный тип согласия', code: 'UNKNOWN_CONSENT' } satisfies ApiResponse);
    }

    let callerAudience = audienceForRole({
      role: req.user!.role,
      organizationType: (req.user as any)?.organizationType,
      personType: (req.user as any)?.personType,
    });
    let linkedPatientContext: Awaited<ReturnType<typeof resolvePatientForUser>> | null = null;
    if (['data_processing', 'ai_image_analysis'].includes(type) && callerAudience !== 'patient') {
      linkedPatientContext = await resolvePatientForUser(req.user!);
      if (linkedPatientContext) callerAudience = 'patient';
    }
    if (!accepted && !audienceMatches(catalogItem, callerAudience) && ['data_processing', 'ai_image_analysis', 'ai_assistant'].includes(type)) {
      const prior = await prisma.consent.findUnique({
        where: { userId_type: { userId: req.user!.id, type } },
        select: { id: true },
      });
      if (prior) callerAudience = 'patient';
    }
    // Purpose-specific patient permissions must not be accepted through the
    // generic click-wrap endpoint. AI assistant consent has its own route so the
    // patient link and age checks cannot be bypassed.
    if (accepted && type === 'ai_assistant') {
      return res.status(409).json({
        ok: false,
        error: 'Для согласия на ИИ-ассистента используйте отдельный экран пациента.',
        code: 'PURPOSE_SPECIFIC_CONSENT_ENDPOINT_REQUIRED',
      } satisfies ApiResponse);
    }

    // Medical-data processing and image analysis require a verified patient-card
    // link and confirmed adulthood. No guardian workflow exists yet, so minors
    // and unknown ages are denied rather than silently treated as adults.
    if (accepted && ['data_processing', 'ai_image_analysis'].includes(type)) {
      const patient = linkedPatientContext || await resolvePatientForUser(req.user!);
      if (!patient) {
        return res.status(403).json({
          ok: false,
          error: 'Сначала свяжите аккаунт пациента с медицинской картой клиники.',
          code: 'PATIENT_RECORD_LINK_REQUIRED',
        } satisfies ApiResponse);
      }
      if (!isAdultPatient(patient.birthDate)) {
        return res.status(403).json({
          ok: false,
          error: 'Для этого согласия требуется подтверждённое совершеннолетие. Процедура согласия законного представителя пока недоступна.',
          code: 'LEGAL_GUARDIAN_VERIFICATION_REQUIRED',
        } satisfies ApiResponse);
      }
    }

    if (!audienceMatches(catalogItem, callerAudience)) {
      return res.status(403).json({
        ok: false,
        error: 'Этот тип согласия не относится к вашему рабочему пространству',
        code: 'CONSENT_NOT_APPLICABLE',
      } satisfies ApiResponse);
    }

    // Consent is accepted only against the current catalog version. Clients
    // cannot back-date an acceptance to an older document revision.
    const consent = await upsertConsent(req.user!.id, type, accepted, req.ip, version, {
      audience: callerAudience,
      role: String(req.user!.role || ''),
      organizationId: req.user!.organizationId,
      sessionId: req.user!.sessionId,
    });
    const auditEvidence = await getConsentAuditEvidence(req.user!.id, type, consent.version, accepted);
    await auditFromReq(req, {
      action: `CONSENT_${accepted ? 'ACCEPTED' : 'REVOKED'}`,
      entity: 'consent',
      entityId: `${type}@${consent.version}`,
      details: auditEvidence,
    });
    return res.json({ ok: true, data: consent } satisfies ApiResponse);
  } catch (error) {
    const code = (error as { code?: string } | undefined)?.code;
    if (code === 'STALE_CONSENT_VERSION') {
      return res.status(409).json({ ok: false, error: 'Версия согласия устарела. Откройте актуальный текст и подтвердите его заново.', code } satisfies ApiResponse);
    }
    if (code === 'CONSENT_DOCUMENT_NOT_PUBLISHED') {
      return res.status(409).json({ ok: false, error: 'Этот документ ещё не прошёл юридическое утверждение и не может быть принят.', code } satisfies ApiResponse);
    }
    return res.status(500).json({ ok: false, error: 'Ошибка сохранения согласия' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// MEDICAL FILE ACCESS
// ═══════════════════════════════════════════════════════════════

complianceRouter.get('/medical/:patientId', requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const patientId = String(req.params.patientId);
    const clinicId = req.user?.clinicId;
    if (clinicId) {
      const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true } });
      if (!patient || patient.clinicId !== clinicId) return res.status(403).json({ ok: false, error: 'Forbidden' } satisfies ApiResponse);
    }
    const logs = await getMedicalFileAccess(patientId);
    return res.json({ ok: true, data: logs } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

complianceRouter.post('/medical/log', requirePermission('patient.read'), async (req: AuthRequest, res) => {
  try {
    const { patientId, fileType, storagePath, action, viewerId } = req.body as {
      patientId: string; fileType: string; storagePath: string; action: 'UPLOAD' | 'VIEW' | 'DOWNLOAD'; viewerId?: string;
    };
    const clinicId = req.user?.clinicId;
    if (clinicId) {
      const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true } });
      if (!patient || patient.clinicId !== clinicId) return res.status(403).json({ ok: false, error: 'Forbidden' } satisfies ApiResponse);
    }
    const log = await logMedicalFileAccess(patientId, fileType, storagePath, req.user!.id, action, viewerId || req.user!.id);
    return res.json({ ok: true, data: log } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// AI GOVERNANCE
// ═══════════════════════════════════════════════════════════════

complianceRouter.get('/ai', async (req: AuthRequest, res) => {
  try {
    // The legacy AIActionLog stores full request/response JSON without a
    // tenant key. Only a verified clinic context or Super Admin can read it.
    // Platform-wide owner observability uses the redacted AgentActivity API.
    if (!canReadLegacyAiActionDetails(req.user!.role, req.user!.clinicId)) {
      return res.json({ ok: true, data: [] } satisfies ApiResponse);
    }
    const isSuper = req.user!.role === 'SUPERADMIN';
    const actions = await getAIActions({ userId: req.user!.id, clinicId: isSuper ? undefined : req.user!.clinicId || undefined, limit: 50 });
    return res.json({ ok: true, data: actions } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

complianceRouter.post('/ai/:id/confirm', requirePermission('medical.write'), loadClinicAccess, blockClinicWrites, async (req: AuthRequest, res) => {
  try {
    const isSuper = req.user!.role === 'SUPERADMIN';
    if (!isSuper && !req.user!.clinicId) return res.status(403).json({ ok: false, error: 'Клиника не определена' } satisfies ApiResponse);
    const log = await confirmAIAction(String(req.params.id), req.user!.id, isSuper ? null : req.user!.clinicId!);
    await auditFromReq(req, { action: 'AI_ACTION_CONFIRMED', entity: 'ai_action', entityId: String(req.params.id) });
    return res.json({ ok: true, data: log } satisfies ApiResponse);
  } catch (error) {
    const code = (error as { code?: string } | undefined)?.code;
    if (code === 'NOT_FOUND') return res.status(404).json({ ok: false, error: 'Не найдено' } satisfies ApiResponse);
    if (code === 'CLINIC_MISMATCH') return res.status(403).json({ ok: false, error: 'Доступ запрещён' } satisfies ApiResponse);
    return res.status(500).json({ ok: false, error: 'Ошибка подтверждения' } satisfies ApiResponse);
  }
});

complianceRouter.get('/ai/stats', async (req: AuthRequest, res) => {
  try {
    const isSuper = req.user!.role === 'SUPERADMIN';
    if (!canReadAiActionAggregate(req.user!.role, req.user!.clinicId)) {
      return res.status(403).json({ ok: false, error: 'Для просмотра статистики AI требуется контекст клиники' } satisfies ApiResponse);
    }
    const isGlobalOwner = req.user!.role === 'PLATFORM_OWNER' && !req.user!.clinicId;
    const clinicId = isSuper || isGlobalOwner ? undefined : req.user!.clinicId || undefined;
    const scope = clinicId ? { OR: [
      { patient: { clinicId } },
      { patientId: null, user: { memberships: { some: { clinicId } } } },
    ] } : {};
    const [total, todayCount, pendingConfirm] = await Promise.all([
      prisma.aIActionLog.count({ where: scope }),
      prisma.aIActionLog.count({ where: { ...scope, createdAt: { gte: new Date(new Date().setHours(0,0,0,0)) } } }),
      prisma.aIActionLog.count({ where: { ...scope, doctorConfirmed: false } }),
    ]);
    return res.json({ ok: true, data: { total, todayCount, pendingConfirm } } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки статистики' } satisfies ApiResponse);
  }
});

// ═══════════════════════════════════════════════════════════════
// COMPLIANCE CHECKS
// ═══════════════════════════════════════════════════════════════

const ENTITY_TYPES = ['product', 'course', 'supplier'];

complianceRouter.post('/checks', requirePermission('compliance.manage'), async (req: AuthRequest, res) => {
  try {
    const { entityType, entityId } = req.body || {};
    if (!ENTITY_TYPES.includes(entityType) || !entityId) return res.status(400).json({ ok: false, error: 'entityType (product|course|supplier) и entityId обязательны' } satisfies ApiResponse);
    const check = await runComplianceCheck(entityType, entityId);
    return res.status(201).json({ ok: true, data: check } satisfies ApiResponse);
  } catch (error) {
    console.error('Compliance check error:', error);
    return res.status(500).json({ ok: false, error: 'Ошибка при проверке' } satisfies ApiResponse);
  }
});

complianceRouter.get('/checks', requirePermission('compliance.manage'), async (req: AuthRequest, res) => {
  const { entityType, entityId } = req.query as Record<string, string | undefined>;
  const where: Record<string, unknown> = {};
  if (entityType) where.entityType = entityType;
  if (entityId) where.entityId = entityId;
  const checks = await prisma.complianceCheck.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
  return res.json({ ok: true, data: checks } satisfies ApiResponse);
});

// ═══════════════════════════════════════════════════════════════
// SECURITY DASHBOARD
// ═══════════════════════════════════════════════════════════════

complianceRouter.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const dashboard = await getSecurityDashboard(req.user!.id, req.user?.clinicId, req.user!.role);
    return res.json({ ok: true, data: dashboard } satisfies ApiResponse);
  } catch (error) {
    return res.status(500).json({ ok: false, error: 'Ошибка' } satisfies ApiResponse);
  }
});

export default complianceRouter;
