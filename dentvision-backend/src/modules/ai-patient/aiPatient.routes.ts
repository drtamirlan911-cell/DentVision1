/**
 * The patient assistant's endpoints.
 *
 * Mounted under the portal rather than under `/api/ai`, deliberately: the
 * staff router carries `guardAiAccess` (a clinic billing gate) and a role
 * surface that has nothing to do with a patient reading their own card. A
 * patient's access to their record should not depend on their clinic's plan.
 */

import { Router } from 'express';
import prisma from '../../lib/prisma.js';
import { uid } from '../../lib/helpers.js';
import { authenticate } from '../../middleware/auth.js';
import { resolvePatientForUser } from '../patient-portal/patientLink.js';
import { isAdultPatient } from '../patient-portal/patientAge.js';
import { runPatientTurn } from './patientAgent.js';
import { decryptAiTranscriptText, encryptAiTranscriptInput } from '../ai/lib/transcriptEncryption.js';
import { consumePatientAi, patientAiRemaining, PATIENT_AI_DAILY_LIMIT } from '../../lib/patientAiQuota.js';
import { upsertConsent } from '../compliance/compliance.service.js';
import { REQUIRED_CONSENTS, audienceForRole, consentAuditDetails, isConsentDocumentPublishable } from '../compliance/consent.catalog.js';
import { auditFromReq } from '../compliance/audit.service.js';
import type { AuthRequest } from '../../types/index.js';

export const aiPatientRouter = Router();
aiPatientRouter.use(authenticate);

const AI_CONSENT_TYPE = 'ai_assistant';
const AI_CONSENT_DOCUMENT = REQUIRED_CONSENTS.find((item) => item.type === AI_CONSENT_TYPE);
const AI_IMAGE_CONSENT_DOCUMENT = REQUIRED_CONSENTS.find((item) => item.type === 'ai_image_analysis');
/** Turns replayed as context. Enough to follow a thread, short enough to stay cheap. */
const HISTORY_TURNS = 12;

async function hasCurrentConsent(userId: string, type: string): Promise<boolean> {
  const document = REQUIRED_CONSENTS.find((item) => item.type === type);
  if (!document || !isConsentDocumentPublishable(document)) return false;
  const row = await prisma.consent.findUnique({
    where: { userId_type: { userId, type } },
    select: { accepted: true, version: true },
  });
  return Boolean(row?.accepted && row.version === document.version);
}

/**
 * The assistant's thread for this patient, reusing the existing AI tables.
 *
 * `AISession.clinicId` is required by the schema, and a patient always has one
 * — it is the clinic holding their card — so this needs no migration.
 */
async function getOrCreateSession(userId: string, clinicId: string) {
  const existing = await prisma.aISession.findFirst({
    where: { userId, clinicId },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await prisma.aISession.create({
    data: { id: uid(), userId, clinicId, messages: [], context: { surface: 'patient-portal' } },
    select: { id: true },
  });
  return created.id;
}

/** Whether the patient has agreed, and how much of today's allowance is left. */
aiPatientRouter.get('/status', async (req: AuthRequest, res) => {
  try {
    const match = await resolvePatientForUser(req.user);
    return res.json({
      ok: true,
      data: {
        linked: Boolean(match),
        ageEligible: Boolean(match && isAdultPatient(match.birthDate)),
        consented: Boolean(match && isAdultPatient(match.birthDate)) && await hasCurrentConsent(req.user.id, AI_CONSENT_TYPE),
        consentDocumentStatus: AI_CONSENT_DOCUMENT?.documentStatus ?? 'DRAFT',
        consentDocumentLink: AI_CONSENT_DOCUMENT?.link ?? null,
        imageAnalysisConsented: Boolean(match && isAdultPatient(match.birthDate)) && await hasCurrentConsent(req.user.id, 'ai_image_analysis'),
        imageConsentDocumentStatus: AI_IMAGE_CONSENT_DOCUMENT?.documentStatus ?? 'DRAFT',
        imageConsentDocumentLink: AI_IMAGE_CONSENT_DOCUMENT?.link ?? null,
        remaining: await patientAiRemaining(req.user.id),
        dailyLimit: PATIENT_AI_DAILY_LIMIT,
      },
    });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

/** The patient can accept or withdraw the separate assistant permission. */
aiPatientRouter.post('/consent', async (req: AuthRequest, res) => {
  try {
    if (typeof req.body?.accepted !== 'boolean') {
      return res.status(400).json({ ok: false, error: 'accepted должен быть true или false' });
    }
    const accepted = req.body.accepted as boolean;
    // Legacy patient accounts may still carry the safe public STUDENT role.
    // A linked patient record is the evidence for the patient-specific audience.
    const linkedPatient = await resolvePatientForUser(req.user);
    const existingConsent = !accepted
      ? await prisma.consent.findUnique({
          where: { userId_type: { userId: req.user.id, type: AI_CONSENT_TYPE } },
          select: { id: true },
        })
      : null;
    const isPatientContext = audienceForRole({ role: req.user?.role }) === 'patient'
      || Boolean(linkedPatient)
      || Boolean(existingConsent);
    if (!isPatientContext) {
      return res.status(403).json({ ok: false, error: 'Это действие доступно только пациенту' });
    }
    // Require a verified patient link before granting access; always allow revocation,
    // even if the clinic link was subsequently removed.
    const patient = accepted ? linkedPatient : null;
    if (accepted && !patient) {
      return res.status(403).json({ ok: false, error: 'Сначала свяжите аккаунт с картой пациента через клинику' });
    }
    if (accepted && !isAdultPatient(patient?.birthDate)) {
      return res.status(403).json({ ok: false, error: 'ИИ-обработка недоступна: возраст пациента не подтверждён или требуется согласие законного представителя' });
    }

    const record = await upsertConsent(req.user.id, AI_CONSENT_TYPE, accepted, req.ip || undefined, undefined, {
      audience: 'patient',
      role: String(req.user.role || 'PATIENT'),
      organizationId: req.user.organizationId,
      sessionId: req.user.sessionId,
    });
    await auditFromReq(req, {
      action: accepted ? 'PATIENT_AI_CONSENT_ACCEPTED' : 'PATIENT_AI_CONSENT_REVOKED',
      entity: 'consent',
      entityId: AI_CONSENT_TYPE + '@' + record.version,
      details: { ...consentAuditDetails(AI_CONSENT_DOCUMENT!, accepted), clinicId: patient?.clinicId ?? null },
    });
    return res.json({ ok: true, data: { consented: accepted, version: record.version } });
  } catch (e: any) {
    if (e?.code === 'CONSENT_DOCUMENT_NOT_PUBLISHED') {
      return res.status(409).json({ ok: false, error: 'Согласие на ИИ-ассистента ещё не утверждено и не может быть принято', code: e.code });
    }
    if (e?.code === 'STALE_CONSENT_VERSION') {
      return res.status(409).json({ ok: false, error: 'Версия согласия изменилась. Обновите страницу и проверьте документ', code: e.code });
    }
    return res.status(500).json({ ok: false, error: 'Не удалось сохранить выбор согласия' });
  }
});

aiPatientRouter.get('/history', async (req: AuthRequest, res) => {
  try {
    const match = await resolvePatientForUser(req.user);
    if (!match) return res.json({ ok: true, data: [] });
    const sessionId = await getOrCreateSession(req.user.id, match.clinicId);
    const rows = await prisma.aIMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: { id: true, role: true, content: true, createdAt: true },
    });
    return res.json({
      ok: true,
      data: rows.map((row) => ({ ...row, content: decryptAiTranscriptText(row.content) })),
    });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});

aiPatientRouter.post('/chat', async (req: AuthRequest, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'Пустое сообщение' });
    if (text.length > 2000) return res.status(400).json({ ok: false, error: 'Сообщение слишком длинное' });

    // Identity first, and only from the session. Everything downstream reads
    // this patient id; nothing reads one from the request body.
    const match = await resolvePatientForUser(req.user);
    if (!match) {
      return res.status(403).json({
        ok: false,
        error: 'Ваш аккаунт ещё не связан с картой пациента. Обратитесь в клинику.',
      });
    }

    if (!isAdultPatient(match.birthDate)) {
      return res.status(403).json({ ok: false, error: 'ИИ-ассистент доступен только совершеннолетним пациентам с подтверждённой датой рождения' });
    }
    if (!(await hasCurrentConsent(req.user.id, AI_CONSENT_TYPE, AI_CONSENT_DOCUMENT?.documentStatus))) {
      return res.status(412).json({ ok: false, error: 'CONSENT_REQUIRED' });
    }

    const remaining = await consumePatientAi(req.user.id);
    if (remaining < 0) {
      return res.status(429).json({
        ok: false,
        error: `Дневной лимит вопросов исчерпан (${PATIENT_AI_DAILY_LIMIT}). Разделы кабинета и связь с клиникой работают как обычно.`,
      });
    }

    const sessionId = await getOrCreateSession(req.user.id, match.clinicId);

    const priorRows = await prisma.aIMessage.findMany({
      where: { sessionId, role: { in: ['user', 'assistant'] } },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_TURNS,
      select: { role: true, content: true },
    });
    const history = priorRows.reverse().map((m: any) => ({
      role: m.role,
      content: decryptAiTranscriptText(m.content),
    }));

    const result = await runPatientTurn(text, history, {
      userId: req.user.id,
      patientId: match.id,
      clinicId: match.clinicId,
    });

    if (result.unavailable) {
      // The provider is down or unconfigured. Say so plainly instead of
      // returning an empty bubble the patient reads as "it ignored me".
      return res.status(503).json({
        ok: false,
        error: 'Ассистент сейчас недоступен. Разделы кабинета работают, а вопрос можно задать клинике напрямую.',
      });
    }

    await prisma.aIMessage.create({
      data: {
        id: uid(),
        sessionId,
        role: 'user',
        content: encryptAiTranscriptInput(text),
        userId: req.user.id,
        clinicId: match.clinicId,
      },
    });
    await prisma.aIMessage.create({
      data: {
        id: uid(),
        sessionId,
        role: 'assistant',
        content: encryptAiTranscriptInput(result.reply),
        userId: req.user.id,
        clinicId: match.clinicId,
        prevUserText: encryptAiTranscriptInput(text),
      },
    });

    return res.json({
      ok: true,
      data: {
        reply: result.reply,
        toolsUsed: result.toolsUsed,
        data: result.data,
        remaining,
      },
    });
  } catch (e: any) {
    return res.status(500).json({ ok: false, error: e.message });
  }
});
