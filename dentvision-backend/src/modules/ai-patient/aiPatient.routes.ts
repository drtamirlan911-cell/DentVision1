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
import { getConsentAuditEvidence, getConsentCatalogItem, getRequiredConsents, upsertConsent } from '../compliance/compliance.service.js';
import { audienceForRole, consentAuditDetails } from '../compliance/consent.catalog.js';
import { auditFromReq } from '../compliance/audit.service.js';
import type { AuthRequest } from '../../types/index.js';

export const aiPatientRouter = Router();
aiPatientRouter.use(authenticate);

const AI_CONSENT_TYPE = 'ai_assistant';
/** Turns replayed as context. Enough to follow a thread, short enough to stay cheap. */
const HISTORY_TURNS = 12;

async function hasCurrentConsent(userId: string, type: string): Promise<boolean> {
  // Reuse the same version + hash + locale + purpose evidence check as the
  // workspace API gate. The mutable Consent row alone is never sufficient.
  const status = await getRequiredConsents(userId, 'patient');
  return status.items.some((item) => item.type === type && item.status === 'accepted');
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
    const ageEligible = Boolean(match && isAdultPatient(match.birthDate));
    // Use the effective catalogue backed by the latest published legal
    // template. REQUIRED_CONSENTS is static policy and intentionally remains
    // DRAFT until a reviewed DB edition is published.
    const [assistantConsentDocument, imageConsentDocument, storedConsents, remaining] = await Promise.all([
      getConsentCatalogItem(AI_CONSENT_TYPE),
      getConsentCatalogItem('ai_image_analysis'),
      prisma.consent.findMany({
        where: { userId: req.user.id, type: { in: [AI_CONSENT_TYPE, 'ai_image_analysis'] } },
        select: { type: true, accepted: true },
      }),
      patientAiRemaining(req.user.id),
    ]);
    const currentStatus = ageEligible
      ? await getRequiredConsents(req.user.id, 'patient')
      : null;
    const isCurrent = (type: string) => Boolean(
      currentStatus?.items.some((item) => item.type === type && item.status === 'accepted'),
    );
    const hasStoredAcceptance = (type: string) => storedConsents.some((item) => item.type === type && item.accepted);
    const consented = isCurrent(AI_CONSENT_TYPE);
    const imageAnalysisConsented = isCurrent('ai_image_analysis');

    return res.json({
      ok: true,
      data: {
        linked: Boolean(match),
        ageEligible,
        consented,
        aiConsentRevocationAvailable: hasStoredAcceptance(AI_CONSENT_TYPE),
        consentDocumentStatus: assistantConsentDocument?.documentStatus ?? 'DRAFT',
        consentDocumentVersion: assistantConsentDocument?.version ?? null,
        consentDocumentHash: assistantConsentDocument?.documentHash ?? null,
        consentDocumentLink: assistantConsentDocument?.link && assistantConsentDocument.version
          ? `${assistantConsentDocument.link}${assistantConsentDocument.link.includes('?') ? '&' : '?'}version=${encodeURIComponent(assistantConsentDocument.version)}`
          : assistantConsentDocument?.link ?? null,
        imageAnalysisConsented,
        imageConsentRevocationAvailable: hasStoredAcceptance('ai_image_analysis'),
        imageConsentDocumentStatus: imageConsentDocument?.documentStatus ?? 'DRAFT',
        imageConsentDocumentVersion: imageConsentDocument?.version ?? null,
        imageConsentDocumentHash: imageConsentDocument?.documentHash ?? null,
        imageConsentDocumentLink: imageConsentDocument?.link && imageConsentDocument.version
          ? `${imageConsentDocument.link}${imageConsentDocument.link.includes('?') ? '&' : '?'}version=${encodeURIComponent(imageConsentDocument.version)}`
          : imageConsentDocument?.link ?? null,
        remaining,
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
    const displayedVersion = typeof req.body.version === 'string' ? req.body.version : undefined;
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

    const consentDocument = await getConsentCatalogItem(AI_CONSENT_TYPE);
    if (!consentDocument) {
      return res.status(409).json({ ok: false, error: 'Документ согласия на ИИ-ассистента не найден.', code: 'CONSENT_DOCUMENT_NOT_FOUND' });
    }

    const record = await upsertConsent(
      req.user.id,
      AI_CONSENT_TYPE,
      accepted,
      req.ip || undefined,
      accepted ? displayedVersion : undefined,
      {
        audience: 'patient',
        role: String(req.user.role || 'PATIENT'),
        organizationId: req.user.organizationId,
        sessionId: req.user.sessionId,
      },
    );
    const auditEvidence = await getConsentAuditEvidence(req.user.id, AI_CONSENT_TYPE, record.version, accepted);
    await auditFromReq(req, {
      action: accepted ? 'PATIENT_AI_CONSENT_ACCEPTED' : 'PATIENT_AI_CONSENT_REVOKED',
      entity: 'consent',
      entityId: AI_CONSENT_TYPE + '@' + record.version,
      details: { ...auditEvidence, clinicId: patient?.clinicId ?? null },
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
    if (!(await hasCurrentConsent(req.user.id, AI_CONSENT_TYPE))) {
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
