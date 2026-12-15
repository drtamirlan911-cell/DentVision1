import { safeErrorKind } from '../../lib/safeError.js';
import { env } from '../../config.js';
import { Router } from 'express';
import { authenticate, optionalAuth } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import type { AuthRequest } from '../../types/index.js';
import { validate } from '../../middleware/validate.js';
import { z } from 'zod';
import { aiService } from './core/ai.service.js';
import { improveResponseWithLLM } from './core/llm.service.js';
import { orchestrate, orchestratorEnabled, isProviderUnavailableError, canUseClinicWideAiShortcuts } from './os/orchestrator.js';
import { resolveAiToolBranchScope, patientBranchWhere } from './os/aiToolBranchScope.js';
import type { AIResponse } from './types/ai.types.js';
import { prisma } from '../../lib/prisma.js';
import type { Prisma } from '@prisma/client';
import { deleteAiThreadAndCreateNext, lockExistingAiSessionForSync, resolveScopedAiSessionId, updateExistingAiSessionSnapshot } from './lib/threadLifecycle.js';
import { decryptAiTranscriptText, encryptAiTranscriptText } from './lib/transcriptEncryption.js';
import { decryptStoredThreadMessages, parseAiHistoryPagination } from './lib/threadHistory.js';
import { logAIInteraction } from './lib/auditLogger.js';
import { guardAiAccess } from '../../middleware/planGate.js';
import { consumeGuestAi, guestAiRemaining } from '../../lib/guestAiQuota.js';
import { activeAiClinicId, buildAiContext } from './os/context.js';
import { canUseLegacyAiFallback } from './legacyAiFallbackPolicy.js';
import multer from 'multer';
import { transcribeAudio, isTranscriptionFailed, MAX_AUDIO_BYTES } from './lib/transcription.js';

/** Audio is held in memory and forwarded; nothing is written to disk. */
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_AUDIO_BYTES } });

const DEMO_CLINIC_ID = process.env.DEMO_CLINIC_ID || '';

export const aiRouter = Router();

aiRouter.use(optionalAuth);
aiRouter.use(guardAiAccess);

/** Enforce guest daily AI quota before burning OpenAI credits. */
async function enforceGuestAiQuota(req: AuthRequest, res: import('express').Response): Promise<boolean> {
  const isGuest = !req.user || req.user.isGuest === true;
  if (!isGuest) return true;
  const userId = req.user?.id;
  if (!userId) {
    // Anonymous without guest JWT — treat as guest bucket by IP-ish fallback id
    res.status(401).json({
      ok: false,
      error: 'Создайте гостевую сессию',
      code: 'GUEST_SESSION_REQUIRED',
    });
    return false;
  }
  const remaining = await consumeGuestAi(userId);
  if (remaining < 0) {
    res.status(429).json({
      ok: false,
      error: 'Лимит бесплатных AI-запросов исчерпан. Зарегистрируйтесь для продолжения.',
      code: 'GUEST_AI_LIMIT',
      data: { aiRequestsLeft: 0 },
    });
    return false;
  }
  res.setHeader('X-Guest-AI-Remaining', String(remaining));
  return true;
}

/**
 * Direct Jarvis briefing/proactive routes must not bypass the branch-aware tool
 * kernel. Digital Twin alert queries are still clinic-wide; allow them only for
 * a DB-resolved OWNER/ADMIN with no active branch selection.
 */
async function canUseClinicWideAiData(req: AuthRequest): Promise<boolean> {
  try {
    if (!req.user || req.user.isGuest) return false;
    const clinicId = activeAiClinicId(req.user);
    if (!clinicId) return false;
    const access = await resolveAiToolAccess({
      userId: req.user.id,
      clinicId,
      organizationId: req.user.organizationId,
      organizationType: req.user.organizationType,
      supplierId: req.user.supplierId,
      lecturerId: req.user.lecturerId,
      isGuest: req.user.isGuest,
    });

    // Only organization-wide OWNER/ADMIN can use these clinic-wide shortcuts.
    // Do not hydrate the full AI workspace inventory for roles that are denied
    // regardless of branch state; doing so issued six extra membership queries
    // on every page load (including cashier, lab and other staff workspaces).
    const role = String(access.role || '').toUpperCase();
    if (!['OWNER', 'ADMIN'].includes(role)) return false;

    const requestedBranchId = req.user.branchId || req.user.assignedBranchId || null;
    if (requestedBranchId) return false;

    // An automatically resolved branch can exist even when the JWT has no
    // branch hint, so verify that final case with the same server-side context.
    const context = await buildAiContext(req, {}).catch(() => null);
    return canUseClinicWideAiShortcuts(
      access.role,
      requestedBranchId,
      context?.branch?.id || null,
    );
  } catch {
    return false;
  }
}
const querySchema = z.object({
  body: z.object({
    text: z.string().min(1),
    message: z.string().optional(),
    sessionId: z.string().min(8).optional(),
    timezone: z.string().min(1).optional(),
    timeZone: z.string().min(1).optional(),
    pathname: z.string().max(200).optional(),
    focusType: z.string().max(64).optional(),
    focusId: z.string().max(128).optional(),
    workflowKey: z.string().max(128).optional(),
    workflowStep: z.string().max(128).optional(),
    queueKey: z.string().max(128).optional(),
    history: z.array(z.object({
      role: z.string(),
      content: z.string(),
    })).optional(),
  }),
});

/**
 * Stable AI session per authenticated user and active workspace.
 *
 * AISession predates the unified workspace model and stores its scope in the
 * legacy clinicId string column. Non-clinic workspaces use explicit namespaced
 * keys so supplier, lecturer and organization conversations never share one
 * platform thread.
 */
function aiSessionScope(req: AuthRequest): string {
  // Scope follows the active workspace encoded by the context-switch token.
  // Never let a stale/legacy clinicId collapse supplier, lecturer or another
  // organization into the clinic thread.
  const user = req.user;
  if (user?.organizationId && user.organizationType && user.organizationType !== 'CLINIC') {
    return 'org:' + user.organizationId;
  }
  if (user?.supplierId) return 'supplier:' + user.supplierId;
  if (user?.lecturerId) return 'lecturer:' + user.lecturerId;
  const activeClinicId = activeAiClinicId(user);
  if (activeClinicId) return 'clinic:' + activeClinicId;
  if (user?.organizationId) return 'org:' + user.organizationId;
  return 'user:' + (user?.id || 'platform');
}

function aiAccessInput(req: AuthRequest) {
  return {
    userId: req.user!.id,
    clinicId: activeAiClinicId(req.user),
    organizationId: req.user?.organizationId ?? null,
    organizationType: req.user?.organizationType ?? null,
    supplierId: req.user?.supplierId ?? null,
    lecturerId: req.user?.lecturerId ?? null,
    isGuest: req.user?.isGuest,
  };
}

async function resolveUserSessionId(req: AuthRequest, requested?: string): Promise<string> {
  if (!req.user?.id || req.user.isGuest) return requested && requested.length >= 8 ? requested : crypto.randomUUID();

  return resolveScopedAiSessionId(prisma, {
    userId: req.user.id,
    clinicId: aiSessionScope(req),
    requested,
    createId: crypto.randomUUID(),
  });
}

async function syncSessionMessages(sessionId: string, userId: string | undefined, clinicId: string | undefined) {
  if (!userId) return;
  try {
    const scopeKey = clinicId || DEMO_CLINIC_ID || 'platform';
    await prisma.$transaction(async (tx) => {
      // Acquire the scoped parent-row lock before reading the mirror source.
      // Concurrent syncs therefore read the committed message set in turn,
      // and a concurrent delete either wins first or cascades after this commit.
      const sessionLocked = await lockExistingAiSessionForSync(tx, {
        sessionId,
        userId,
        clinicId: scopeKey,
      });
      if (!sessionLocked) return;

      const rows = await tx.aIMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'asc' },
        take: 80,
        select: { id: true, role: true, content: true, prevUserText: true, createdAt: true },
      });
      const normalized = rows.map((row) => ({
        row,
        content: encryptAiTranscriptText(row.content),
        prevUserText: row.prevUserText == null ? null : encryptAiTranscriptText(row.prevUserText),
      }));
      const messages = normalized.map(({ row, content }) => ({
        id: row.id,
        role: row.role,
        content,
        timestamp: row.createdAt.toISOString(),
      }));

      for (const item of normalized) {
        if (item.content !== item.row.content || item.prevUserText !== item.row.prevUserText) {
          await tx.aIMessage.updateMany({
            where: { id: item.row.id, content: item.row.content, prevUserText: item.row.prevUserText },
            data: { content: item.content, prevUserText: item.prevUserText },
          });
        }
      }

      await updateExistingAiSessionSnapshot(tx, {
        sessionId,
        userId,
        clinicId: scopeKey,
        messages: messages as Prisma.InputJsonValue,
      });
    });
  } catch (err) {
    console.error('[AI] syncSessionMessages failed; transcript payload omitted');
  }
}
interface ProcessedResponse extends AIResponse {
  toolsUsed?: string[];
  /** Model id that answered; absent when a deterministic path did. */
  model?: string;
  actions?: Array<{ type: string; label: string; params?: Record<string, unknown>; confidence?: number }>;
  messageId?: string;
  learnedHint?: string;
  learnedLabels?: string[];
  activePersona?: string;
  activePersonaLabel?: string;
  activeWorkspace?: {
    name: string;
    scopeType: string;
    scopeId: string;
    organizationId: string | null;
    roleLabel: string;
  } | null;
}

/**
 * Convert the orchestrator's pending confirmation into an action card the
 * existing AI workspace UI already knows how to render and execute: the
 * user confirms → UI POSTs /api/ai/action with {action, params} → the
 * RBAC-checked tool layer performs the mutation.
 */
/** Human labels for actions shown as chat chips — never expose raw SCREAMING_SNAKE types. */
const ACTION_LABELS: Record<string, string> = {
  OPEN_SCHEDULE: 'Открыть расписание',
  OpenSchedule: 'Открыть расписание',
  OPEN_CRM: 'Открыть CRM',
  OpenCRM: 'Открыть CRM',
  OPEN_PATIENTS: 'Открыть пациентов',
  OpenPatients: 'Открыть пациентов',
  OPEN_SCHOOL: 'Открыть Academy OS',
  OpenSchool: 'Открыть Academy OS',
  OPEN_SHOP: 'Открыть маркетплейс',
  OpenShop: 'Открыть маркетплейс',
  OPEN_FINANCE: 'Открыть финансы',
  OpenFinance: 'Открыть финансы',
  OPEN_LABORATORY: 'Открыть лабораторию',
  OpenLab: 'Открыть лабораторию',
  OPEN_ANALYTICS: 'Открыть аналитику',
  OpenAnalytics: 'Открыть аналитику',
  OPEN_INVENTORY: 'Открыть склад',
  OpenInventory: 'Открыть склад',
  OPEN_DOCUMENTS: 'Открыть документы',
  OpenDocuments: 'Открыть документы',
  OPEN_MEDICAL_CARD: 'Открыть карту',
  OpenMedicalCard: 'Открыть карту',
  OpenReminders: 'Открыть напоминания',
  OPEN_INVOICE: 'Открыть счёт',
  NAVIGATE: 'Открыть раздел',
  OpenDemo: 'Открыть демо-клинику',
};

const PATH_ACTION_LABELS: Record<string, string> = {
  '/crm/schedule': 'Открыть расписание',
  '/crm/patients': 'Открыть пациентов',
  '/crm/finance': 'Открыть финансы',
  '/crm/inventory': 'Открыть склад',
  '/crm/documents': 'Открыть документы',
  '/crm/lab': 'Открыть лабораторию',
  '/crm/reminders': 'Открыть напоминания',
  '/crm/dental-chart': 'Открыть зубную карту',
  '/crm/treatment-plans': 'Открыть планы лечения',
  '/crm/visits': 'Открыть визиты',
  '/crm/staff': 'Открыть сотрудников',
  '/shop': 'Открыть маркетплейс',
  '/school': 'Открыть Academy OS',
  '/analytics': 'Открыть аналитику',
  '/settings': 'Открыть настройки',
  '/profile': 'Открыть профиль',
  '/demo': 'Открыть демо-клинику',
  '/pricing': 'Открыть тарифы',
  '/jobs': 'Открыть вакансии',
  '/community': 'Открыть сообщество',
};

function navigateActionLabel(payload: unknown): string {
  const path =
    typeof payload === 'string'
      ? payload
      : payload && typeof payload === 'object' && 'path' in payload
        ? String((payload as { path?: string }).path || '')
        : '';
  return PATH_ACTION_LABELS[path] || 'Открыть раздел';
}

/** Display-only payloads (SHOW_*) are not clickable navigation — keep them out of chips. */
const DISPLAY_ONLY_ACTIONS = new Set([
  'SHOW_BRIEFING',
  'SHOW_REVENUE',
  'SHOW_DEBTORS',
  'SHOW_UTILIZATION',
]);

function responseActions(response: ProcessedResponse): Array<Record<string, unknown>> {
  const actions: Array<Record<string, unknown>> = [];
  if (response.action && !DISPLAY_ONLY_ACTIONS.has(response.action.type)) {
    const type = response.action.type;
    const label =
      type === 'NAVIGATE'
        ? navigateActionLabel(response.action.payload)
        : ACTION_LABELS[type] || response.action.type.replace(/^Open/, 'Открыть ');
    actions.push({
      type,
      label,
      params: response.action.payload,
      confidence: 1,
      requiresConfirmation: false,
    });
  }
  if (Array.isArray(response.actions)) {
    for (const extra of response.actions) {
      if (!extra?.type || DISPLAY_ONLY_ACTIONS.has(extra.type)) continue;
      actions.push({
        type: extra.type,
        label: extra.label || (extra.type === 'NAVIGATE' ? navigateActionLabel(extra.params) : extra.type),
        params: extra.params || {},
        confidence: extra.confidence ?? 1,
        requiresConfirmation: false,
      });
    }
  }
  const confirm = response.confirmData as { action?: string; params?: Record<string, unknown>; summary?: string } | undefined;
  if (confirm?.action) {
    actions.push({
      type: confirm.action,
      label: confirm.summary || ACTION_LABELS[confirm.action] || confirm.action,
      params: confirm.params || {},
      confidence: 1,
      requiresConfirmation: true,
    });
  }
  return actions;
}

/**
 * Single entry point for both /query and /query/stream.
 * Authenticated users with a working OPENAI_API_KEY get the branch-aware AI OS
 * tool kernel. Guests retain the product-concierge fallback; the legacy
 * deterministic clinic router is restricted to verified clinic-wide owners/admins.
 */
async function processQuery(
  req: AuthRequest,
  text: string,
  sessionId: string,
  history: Array<{ role: string; content: string }>,
  onToken?: (text: string) => void,
): Promise<ProcessedResponse> {
  const isGuest = !req.user || req.user.isGuest === true;
  const { clientTimeZoneFromRequest } = await import('./lib/timezone.js');
  const timeZone = clientTimeZoneFromRequest({
    headers: req.headers as Record<string, string | string[] | undefined>,
    body: (req.body || {}) as Record<string, unknown>,
    query: (req.query || {}) as Record<string, unknown>,
  });
  const body = (req.body || {}) as Record<string, unknown>;
  const pathname = typeof body.pathname === 'string' ? body.pathname : undefined;
  const focusType = typeof body.focusType === 'string' ? body.focusType : undefined;
  const focusId = typeof body.focusId === 'string' ? body.focusId : undefined;
  const workflowKey = typeof body.workflowKey === 'string' ? body.workflowKey : undefined;
  const workflowStep = typeof body.workflowStep === 'string' ? body.workflowStep : undefined;
  const queueKey = typeof body.queueKey === 'string' ? body.queueKey : undefined;

  const userId = req.user?.id || 'guest';
  const clinicId = activeAiClinicId(req.user);

  // The verified entity focus (Stage 10 context engine) — kernel.ts substitutes
  // a missing patientId argument from this. Guests have no clinic-scoped entity.
  const aiContext = !isGuest && req.user ? await buildAiContext(req, { pathname, focusType, focusId, workflowKey, workflowStep, queueKey }) : null;
  const activeWorkspace = aiContext?.workspace ?? null;

  // Learn preferences from this utterance BEFORE the model runs (so «запомни» applies now).
  let learnedLabels: string[] = [];
  let learnedHint: string | undefined;
  let learningInstructions = '';
  let fewShots: Array<{ user: string; assistant: string }> = [];

  if (!isGuest && userId !== 'guest') {
    try {
      const learning = await import('./learning/learning.service.js');
      const justLearned = await learning.learnFromUserUtterance(text, userId, clinicId);
      const ctx = await learning.buildLearningContext({
        userId,
        clinicId,
        role: req.user!.role,
        isGuest: false,
        query: text,
      });
      learningInstructions = [ctx.twinBlock, ctx.prefsBlock].filter(Boolean).join('\n\n');
      fewShots = ctx.fewShots;
      learnedLabels = [
        ...justLearned.map((p) => p.label),
        ...ctx.rememberedLabels,
      ].filter((v, i, a) => a.indexOf(v) === i).slice(0, 6);
      learnedHint = justLearned.length
        ? `Запомнил: ${justLearned.map((p) => p.value).slice(0, 2).join('; ')}`
        : ctx.learnedHint;
    } catch (e) {
      console.warn('[AI] learning context failed', safeErrorKind(e));
    }
  }

  // Guests get a product concierge (LLM) — not the clinic CRM intent router.
  if (orchestratorEnabled()) {
    try {
      const result = await orchestrate({
        onToken,
        text,
        userId,
        clinicId,
        organizationId: isGuest ? null : (req.user?.organizationId || null),
        organizationType: isGuest ? null : (req.user?.organizationType || null),
        supplierId: isGuest ? null : (req.user?.supplierId || null),
        lecturerId: isGuest ? null : (req.user?.lecturerId || null),
        role: isGuest ? 'GUEST' : req.user!.role,
        workspace: activeWorkspace,
        availableWorkspaces: aiContext?.availableWorkspaces.map(({ name, scopeType, roleLabel }) => ({
          name,
          scopeType,
          roleLabel,
        })) || [],
        branch: aiContext?.branch || null,
        requestedBranchId: req.user?.branchId || req.user?.assignedBranchId || aiContext?.branch?.id || null,
        userName: isGuest
          ? 'Гость'
          : [req.user!.firstName, req.user!.lastName].filter(Boolean).join(' '),
        sessionId,
        history,
        isGuest,
        timeZone,
        learningInstructions: learningInstructions || undefined,
        fewShots,
        pathname,
        focusType,
        focusId,
        queue: aiContext?.queue ?? null,
        entity: aiContext?.entity ?? null,
      });

      if (!isGuest && result.toolsUsed?.length) {
        void import('./learning/learning.service.js')
          .then((learning) => learning.learnFromToolsUsed(userId, clinicId, result.toolsUsed))
          .catch(() => undefined);
      }

      return {
        message: result.message,
        intent: result.intent,
        action: result.action,
        actions: result.actions,
        suggestions: result.suggestions,
        needsConfirmation: result.needsConfirmation,
        confirmData: result.confirmData,
        toolsUsed: result.toolsUsed,
        model: result.model,
        messageId: result.messageId,
        learnedHint,
        learnedLabels,
        activePersona: result.activePersona,
        activePersonaLabel: result.activePersonaLabel,
        activeWorkspace,
      };
    } catch (error) {
      // A dead provider (no credits, revoked key) cannot be fixed by falling
      // back — the intent router's improveResponseWithLLM calls the same API
      // again, so the user waits through a second round-trip for nothing.
      if (isProviderUnavailableError(error)) {
        console.error('[AI OS] provider unavailable — answering without the LLM:', safeErrorKind(error));
        return {
          message:
            'ИИ-ассистент временно недоступен: закончились кредиты у провайдера модели. '
            + 'Разделы платформы работают как обычно — расписание, пациенты, финансы и склад открываются напрямую.',
          intent: 'AI_UNAVAILABLE',
          suggestions: ['Открыть расписание', 'Открыть пациентов', 'Открыть финансы'],
          toolsUsed: [],
          learnedHint,
          learnedLabels,
          activeWorkspace,
        };
      }
      console.error('[AI OS] orchestrator failed, falling back to intent router:', safeErrorKind(error));
    }
  }

  // The deterministic legacy DoctorAgent only knows clinicId; it does not
  // enforce the active branch. Never fall back to it for a clinic/partner
  // identity unless DB-resolved IAM proves this caller is an OWNER/ADMIN with
  // no selected branch. Guests retain their separate concierge fallback.
  const legacyFallbackAllowed = canUseLegacyAiFallback({
    isGuest,
    verifiedClinicWideAccess: !isGuest && await canUseClinicWideAiData(req),
  });
  if (!legacyFallbackAllowed) {
    return {
      message: 'Безопасный режим: старый AI-маршрут без проверки активного филиала отключён. Используйте инструменты текущего рабочего пространства или повторите запрос после восстановления AI OS.',
      intent: 'AI_SCOPED_FALLBACK_BLOCKED',
      suggestions: ['Открыть расписание', 'Открыть пациентов'],
      toolsUsed: [],
      learnedHint,
      learnedLabels,
      activeWorkspace,
    };
  }

  const context = {
    userId,
    clinicId: clinicId || '',
    role: isGuest ? 'guest' : (req.user?.role || 'guest'),
    isGuest,
    sessionId,
    metadata: { timeZone },
  };
  const response = await aiService.processMessage(text, context, sessionId);
  response.message = (await improveResponseWithLLM(text, response, context)) || response.message;
  return { ...response, learnedHint, learnedLabels, activeWorkspace };
}

aiRouter.post('/query', validate(querySchema), async (req: AuthRequest, res) => {
  const startTime = Date.now();
  try {
    if (!(await enforceGuestAiQuota(req, res))) return;
    const { text, message, sessionId: rawSession, history = [] } = req.body;
    const prompt = String(text || message || '').trim();
    const sessionId = await resolveUserSessionId(req, rawSession);
    const response = await processQuery(req, prompt, sessionId, history);
    await syncSessionMessages(sessionId, req.user?.id, req.user ? aiSessionScope(req) : undefined);

    const toolsUsed = response.toolsUsed || [];
    logAIInteraction({
      userId: req.user?.id || 'guest',
      clinicId: activeAiClinicId(req.user) || undefined,
      sessionId,
      // Real id, so the audit can answer "what generated this?". A
      // deterministic shortcut answers without any model at all.
      model: response.model || 'deterministic',
      toolsCalled: toolsUsed,
      latencyMs: Date.now() - startTime,
      status: 'success',
    });

    return res.json({
      ok: true,
      data: {
        ...response,
        reply: response.message,
        sessionId,
        actions: responseActions(response),
        messageId: response.messageId,
        learnedHint: response.learnedHint,
        learnedLabels: response.learnedLabels,
        activePersona: response.activePersona,
        activePersonaLabel: response.activePersonaLabel,
        aiRequestsLeft: req.user?.isGuest ? await guestAiRemaining(req.user.id) : undefined,
      },
    });
  } catch (error) {
    console.error('[AI] query failed');
    logAIInteraction({
      userId: req.user?.id || 'guest',
      clinicId: activeAiClinicId(req.user) || undefined,
      sessionId: req.body?.sessionId || undefined,
      model: 'unknown',
      toolsCalled: [],
      latencyMs: Date.now() - startTime,
      status: 'error',
      errorMessage: error instanceof Error ? error.message : 'AI query failed',
    });
    return res.status(500).json({ ok: false, error: 'AI query failed' });
  }
});

/**
 * Chairside dictation for browsers the on-device recogniser does not reach.
 *
 * Web Speech is free and keeps audio on the device, so it stays the default;
 * this is what Firefox — where the microphone button simply does not appear —
 * and any browser with a bad recognition get instead. The transcript goes into
 * the same `parseDictation` the typed path uses.
 */
aiRouter.post(
  '/transcribe',
  authenticate,
  requirePermission('patient.write'),
  audioUpload.single('audio'),
  async (req: AuthRequest, res) => {
    try {
      const file = (req as unknown as { file?: Express.Multer.File }).file;
      if (!file) return res.status(400).json({ ok: false, error: 'Файл аудио не получен' });

      const language = typeof req.body?.language === 'string' ? req.body.language : 'ru';
      const result = await transcribeAudio({
        buffer: file.buffer,
        filename: file.originalname || 'dictation.webm',
        mimeType: file.mimetype,
        language,
      });

      if (isTranscriptionFailed(result)) {
        // A refusal the doctor can act on, not a 500: wrong format, too long,
        // or the feature is not configured at all.
        const status = result.reason === 'PROVIDER_ERROR' ? 502 : 400;
        return res.status(status).json({ ok: false, error: result.error, code: result.reason });
      }

      // The audio itself is never stored: it is a keystroke substitute, and
      // keeping a recording of a clinical conversation would be a different
      // product decision with its own consent.
      return res.json({ ok: true, data: { text: result.text, model: result.model } });
    } catch (error) {
      console.error('[AI] transcribe', safeErrorKind(error));
      return res.status(500).json({ ok: false, error: 'Не удалось распознать речь' });
    }
  },
);

// Progressive rendering, now from the provider's own token events rather than
// from a finished string cut into pieces. The event contract is unchanged:
// `token` fragments accumulate on the client and `done` replaces them with the
// authoritative reply, so an intermediate tool round emitting text is safe.
aiRouter.post('/query/stream', async (req: AuthRequest, res) => {
  const startTime = Date.now();
  try {
    if (!(await enforceGuestAiQuota(req, res))) return;
    const text = req.body.text || req.body.message;
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ ok: false, error: 'Text is required' });
    }

    const sessionId = await resolveUserSessionId(req, req.body.sessionId);
    const history = Array.isArray(req.body.history) ? req.body.history : [];

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    // Keep the connection visibly alive while the orchestrator plans and
    // executes tools (can take several seconds with multi-step chains).
    res.write(`data: ${JSON.stringify({ type: 'status', status: 'thinking' })}\n\n`);
    const heartbeat = setInterval(() => {
      res.write(`data: ${JSON.stringify({ type: 'status', status: 'working' })}\n\n`);
    }, 8000);

    let streamedChars = 0;
    const onToken = (fragment: string) => {
      if (!fragment) return;
      streamedChars += fragment.length;
      res.write(`data: ${JSON.stringify({ type: 'token', text: fragment })}\n\n`);
    };

    let response: ProcessedResponse;
    try {
      response = await processQuery(req, text, sessionId, history, onToken);
      await syncSessionMessages(sessionId, req.user?.id, req.user ? aiSessionScope(req) : undefined);
    } finally {
      clearInterval(heartbeat);
    }

    const toolsUsed = response.toolsUsed || [];
    logAIInteraction({
      userId: req.user?.id || 'guest',
      clinicId: activeAiClinicId(req.user) || undefined,
      sessionId,
      // Real id, so the audit can answer "what generated this?". A
      // deterministic shortcut answers without any model at all.
      model: response.model || 'deterministic',
      toolsCalled: toolsUsed,
      latencyMs: Date.now() - startTime,
      status: 'success',
    });

    // The model's text has already gone out fragment by fragment. What is left
    // is the case where no model ran at all — a deterministic shortcut — which
    // answers instantly and has nothing to reveal progressively. Slicing such
    // an answer into forty pieces was the fake this route used to perform.
    const message = response.message || '';
    if (streamedChars === 0 && message) {
      res.write(`data: ${JSON.stringify({ type: 'token', text: message })}\n\n`);
    }

    res.write(`data: ${JSON.stringify({
      type: 'done',
      reply: message,
      skill: response.intent || 'general',
      actions: responseActions(response),
      suggestions: response.suggestions || [],
      toolsUsed: response.toolsUsed || [],
      sessionId,
      messageId: response.messageId,
      learnedHint: response.learnedHint,
      learnedLabels: response.learnedLabels,
      activePersona: response.activePersona,
      activePersonaLabel: response.activePersonaLabel,
      aiRequestsLeft: req.user?.isGuest ? await guestAiRemaining(req.user.id) : undefined,
    })}\n\n`);
    res.end();
  } catch (error) {
    console.error('[AI Stream] request failed');
    logAIInteraction({
      userId: req.user?.id || 'guest',
      clinicId: activeAiClinicId(req.user) || undefined,
      sessionId: req.body?.sessionId || undefined,
      model: 'unknown',
      toolsCalled: [],
      latencyMs: Date.now() - startTime,
      status: 'error',
      errorMessage: error instanceof Error ? error.message : 'AI stream failed',
    });
    try {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'AI stream failed' })}\n\n`);
      res.end();
    } catch { /* headers may not be sent */ }
  }
});

// Per-user durable threads backed by AISession + AIMessage.
aiRouter.get('/threads', authenticate, async (req: AuthRequest, res) => {
  try {
    const sessions = await prisma.aISession.findMany({
      where: { userId: req.user!.id, clinicId: aiSessionScope(req) },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      select: { id: true, clinicId: true, updatedAt: true, createdAt: true },
    });
    return res.json({
      ok: true,
      data: {
        threads: sessions.map((s) => ({
          threadId: s.id,
          clinicId: s.clinicId,
          updatedAt: s.updatedAt,
          createdAt: s.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error('[AI] threads list', safeErrorKind(error));
    return res.json({ ok: true, data: { threads: [] } });
  }
});

aiRouter.get('/threads/active', authenticate, async (req: AuthRequest, res) => {
  try {
    const sessionId = await resolveUserSessionId(req);
    const session = await prisma.aISession.findFirst({
      where: { id: sessionId, userId: req.user!.id, clinicId: aiSessionScope(req) },
    });
    let messages: Array<{ id: string; role: string; content: string; timestamp?: string }> = [];
    if (Array.isArray(session?.messages) && (session!.messages as any[]).length) {
      messages = (session!.messages as any[]).map((message) => ({
        ...message,
        content: decryptAiTranscriptText(String(message.content ?? '')),
      }));
    } else {
      const rows = await prisma.aIMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'asc' },
        take: 80,
      });
      messages = rows.map((r) => ({
        id: r.id,
        role: r.role,
        content: decryptAiTranscriptText(r.content),
        timestamp: r.createdAt.toISOString(),
      }));
    }
    return res.json({
      ok: true,
      data: {
        threadId: sessionId,
        sessionId,
        messages,
        turnCount: messages.length,
        entities: {},
      },
    });
  } catch (error) {
    console.error('[AI] threads active unavailable', safeErrorKind(error));
    return res.status(503).json({
      ok: false,
      error: 'История AI временно недоступна',
      code: 'AI_TRANSCRIPT_UNAVAILABLE',
    });
  }
});

aiRouter.delete('/threads/:threadId', authenticate, async (req: AuthRequest, res) => {
  const threadId = String(req.params.threadId || '');
  if (threadId.length < 8 || threadId.length > 128) {
    return res.status(400).json({ ok: false, error: 'Некорректный идентификатор диалога' });
  }

  try {
    const nextSessionId = await deleteAiThreadAndCreateNext(prisma, {
      threadId,
      userId: req.user!.id,
      clinicId: aiSessionScope(req),
      nextSessionId: crypto.randomUUID(),
    });
    if (!nextSessionId) {
      return res.status(404).json({ ok: false, error: 'Диалог не найден' });
    }
    return res.json({
      ok: true,
      data: { deleted: true, nextSessionId, sessionId: nextSessionId, threadId: nextSessionId },
    });
  } catch (error) {
    console.error('[AI] thread deletion failed');
    return res.status(500).json({ ok: false, error: 'Не удалось удалить диалог' });
  }
});

aiRouter.post('/threads/new', authenticate, async (req: AuthRequest, res) => {
  try {
    const clinicId = aiSessionScope(req);
    const id = crypto.randomUUID();
    await prisma.aISession.create({
      data: {
        id,
        userId: req.user!.id,
        clinicId,
        messages: [],
        context: {},
      },
    });
    return res.json({ ok: true, data: { threadId: id, sessionId: id } });
  } catch (error) {
    console.error('[AI] threads new', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось создать сессию' });
  }
});

// Mirrors the frontend NAVIGATION_ACTIONS maps in aiExecutor.ts /
// AIWorkspaceIndex.tsx. Quick-action buttons (proactive alerts, context
// panel) call POST /action directly with one of these names and expect
// `{ type: 'navigate', path }` back — anything else silently dumped the
// action's raw params into the chat instead of navigating.
const NAVIGATION_ACTION_PATHS: Record<string, string> = {
  OpenSchedule: '/crm/schedule',
  OpenPatients: '/crm/patients',
  OpenPatient: '/crm/patients',
  OpenMedicalCard: '/crm/medical-card',
  OpenCashier: '/crm/finance',
  OpenFinance: '/crm/finance',
  OpenLab: '/crm/lab',
  OpenInventory: '/crm/inventory',
  OpenStaff: '/crm/staff',
  OpenVisits: '/crm/visits',
  OpenDocuments: '/crm/documents',
  OpenReminders: '/crm/reminders',
  OpenDentalChart: '/crm/dental-chart',
  OpenTreatmentPlans: '/crm/treatment-plans',
  OpenShop: '/shop',
  OpenSchool: '/school',
  OpenAnalytics: '/analytics',
  OpenProfile: '/profile',
  OpenSettings: '/settings',
  OpenMyClinics: '/my-clinics',
  OpenCRM: '/crm/schedule',
  OpenDemo: '/crm/schedule?demo=1',
};

aiRouter.post('/action', authenticate, async (req: AuthRequest, res) => {
  const { action, params = {} } = req.body;
  if (!action) return res.status(400).json({ ok: false, error: 'Action is required' });

  const path = NAVIGATION_ACTION_PATHS[action];
  if (path) {
    return res.json({ ok: true, data: { type: 'navigate', path, query: params } });
  }

  if (action === 'NAVIGATE' && params?.path) {
    return res.json({ ok: true, data: { type: 'navigate', path: String(params.path), query: params } });
  }

  // Confirmed mutations coming back from an orchestrator confirm card
  // (createAppointment / createInvoice / createTreatmentPlan with
  // confirmed=true) execute through the same RBAC-checked tool layer.
  const { executeTool: runTool } = await import('./os/tools.js');
  const { resolveAiToolAccess } = await import('./os/access.js');
  const access = await resolveAiToolAccess(aiAccessInput(req));
  const allowed = access.allowed;
  if (allowed.has(action)) {
    const result = await runTool(action, params, {
      userId: req.user!.id,
      clinicId: access.clinicId,
      role: access.role,
      organizationId: access.organizationId,
      organizationType: access.organizationType,
      requestedBranchId: req.user?.branchId || req.user?.assignedBranchId || null,
      supplierId: access.supplierId,
      lecturerId: access.lecturerId,
    }, allowed);

    if (!result.ok) return res.json({ ok: true, data: { type: 'error', message: result.error } });
    if (result.needsConfirmation) {
      return res.json({ ok: true, data: { type: 'data', data: result.needsConfirmation, label: 'Требуется подтверждение' } });
    }
    return res.json({
      ok: true,
      data: {
        type: result.navigate ? 'created' : 'data',
        data: result.data,
        label: action,
        path: result.navigate,
      },
    });
  }

  // Unknown/unimplemented action — return the params back rather than 404
  // so the AI workspace can still show something instead of crashing.
  res.json({ ok: true, data: { type: 'data', data: params, label: action } });
});

aiRouter.get('/history', authenticate, async (req: AuthRequest, res) => {
  try {
    const { limit, offset } = parseAiHistoryPagination(req.query.limit, req.query.offset);

    const sessions = await prisma.aISession.findMany({
      where: { userId: req.user!.id, clinicId: aiSessionScope(req) },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      skip: offset,
      select: {
        id: true,
        messages: true,
        context: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({
      ok: true,
      data: sessions.map((session) => ({
        ...session,
        messages: decryptStoredThreadMessages(session.messages),
      })),
    });
  } catch (error) {
    console.error('[AI History Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'History fetch failed' });
  }
});

aiRouter.post('/session', async (req: AuthRequest, res) => {
  try {
    const context = {
      userId: req.user!.id,
      clinicId: aiSessionScope(req),
      role: req.user!.role,
      sessionId: crypto.randomUUID(),
      metadata: {},
    };

    // Just return a new session ID - actual session created on first query
    res.json({ ok: true, data: { sessionId: context.sessionId } });
  } catch (error) {
    console.error('[AI Session Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'Session creation failed' });
  }
});

aiRouter.post('/greeting', async (req: AuthRequest, res) => {
  try {
    const {
      timeGreetingInTz,
      resolveTimeZone,
      clientTimeZoneFromRequest,
      DEFAULT_CLINIC_TZ,
    } = await import('./lib/timezone.js');
    const clinicId = activeAiClinicId(req.user) || ((!req.user || req.user.isGuest) ? DEMO_CLINIC_ID : '');
    let clinicTz: string | null = null;
    if (clinicId) {
      const clinic = await prisma.clinic.findUnique({
        where: { id: clinicId },
        select: { settings: true },
      });
      const settings = (clinic?.settings || {}) as { timezone?: string };
      clinicTz = settings.timezone || null;
    }
    const clientTz = clientTimeZoneFromRequest({
      headers: req.headers as Record<string, string | string[] | undefined>,
      body: (req.body || {}) as Record<string, unknown>,
    });
    const timeZone = resolveTimeZone(clientTz, clinicTz, DEFAULT_CLINIC_TZ);
    const greeting = timeGreetingInTz(new Date(), timeZone);

    const allowAlerts = (!req.user || req.user.isGuest)
      ? Boolean(clinicId)
      : await canUseClinicWideAiData(req);
    const alerts = allowAlerts
      ? await aiService.getProactiveAlerts({
          userId: req.user?.id || 'guest',
          clinicId,
          role: req.user?.role || 'guest',
          sessionId: crypto.randomUUID(),
          metadata: { timeZone },
        })
      : [];

    res.json({
      ok: true,
      data: {
        greeting: `${greeting}, ${req.user?.firstName || 'Гость'}!`,
        alerts: alerts.slice(0, 3),
        timeZone,
      },
    });
  } catch (error) {
    console.error('[AI Greeting Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'Greeting failed' });
  }
});

aiRouter.get('/proactive', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const { buildProactiveAlerts } = await import('./core/digitalTwin.js');
    const allowAlerts = await canUseClinicWideAiData(req);
    const alerts = allowAlerts ? await buildProactiveAlerts({
      userId: req.user?.id || 'guest',
      clinicId: activeAiClinicId(req.user),
      role: req.user?.isGuest ? 'GUEST' : (req.user?.role || 'guest'),
      isGuest: req.user?.isGuest === true,
      organizationType: req.user?.organizationType || null,
      workspaceName: req.user?.organizationType && req.user.organizationType !== 'CLINIC' ? 'активная организация' : null,
    }) : [];
    res.json({ ok: true, data: { alerts } });
  } catch (error) {
    console.error('[AI Proactive Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'Proactive failed' });
  }
});

/** Jarvis role briefing — used on login / «Что важно сегодня?» */
aiRouter.get('/briefing', authenticate, async (req: AuthRequest, res) => {
  try {
    if (req.user?.isGuest || !req.user) {
      return res.status(403).json({ ok: false, error: 'Briefing requires clinic user' });
    }
    const { buildJarvisBriefing } = await import('./core/jarvisBriefing.js');
    const access = await resolveAiToolAccess({
      userId: req.user.id,
      clinicId: activeAiClinicId(req.user),
      organizationId: req.user.organizationId,
      organizationType: req.user.organizationType,
      supplierId: req.user.supplierId,
      lecturerId: req.user.lecturerId,
      isGuest: req.user.isGuest,
    });
    const clinicId = access.clinicId;
    const aiContext = await buildAiContext(req, {}).catch(() => null);
    const activeWorkspace = aiContext?.workspace ?? null;
    const requestedBranchId = req.user.branchId || req.user.assignedBranchId || null;
    const clinic = clinicId
      ? await prisma.clinic.findUnique({
          where: { id: clinicId },
          select: { name: true },
        }).catch(() => null)
      : null;
    const { clientTimeZoneFromRequest } = await import('./lib/timezone.js');
    const timeZone = clientTimeZoneFromRequest({
      headers: req.headers as Record<string, string | string[] | undefined>,
      query: (req.query || {}) as Record<string, unknown>,
    });
    if (!clinicId) {
      const workspaceName = activeWorkspace?.name || 'DentVision';
      const reply = 'Рабочий контекст «' + workspaceName + '» готов. Я могу помочь с задачами, очередями, аналитикой и действиями, доступными вашей роли.';
      return res.json({
        ok: true,
        data: {
          reply,
          message: reply,
          suggestions: ['Что требует внимания сегодня?', 'Покажи мои задачи на сегодня', 'Какие действия доступны в этом workspace?'],
          skill: 'workspace',
          intent: 'WORKSPACE_BRIEFING',
          action: { type: 'SHOW_BRIEFING', payload: { workspace: activeWorkspace } },
          role: req.user.role || 'STAFF',
          timeZone: timeZone,
        },
      });
    }
    if (!canUseClinicWideAiShortcuts(access.role, requestedBranchId, aiContext?.branch?.id || null)) {
      const workspaceName = activeWorkspace?.name || clinic?.name || 'DentVision';
      const reply = `Рабочий контекст «${workspaceName}» готов. Я подготовлю сведения и действия в пределах доступного вам филиала и роли.`;
      return res.json({
        ok: true,
        data: {
          reply,
          message: reply,
          suggestions: ['Покажи моё расписание', 'Какие задачи доступны?', 'Открой нужный раздел'],
          skill: 'workspace',
          intent: 'WORKSPACE_BRIEFING',
          action: { type: 'SHOW_BRIEFING', payload: { workspace: activeWorkspace, branch: aiContext?.branch || null } },
          role: access.role,
          timeZone,
        },
      });
    }
    const briefing = await buildJarvisBriefing({
      userId: req.user.id,
      clinicId,
      role: req.user.role || 'DOCTOR',
      firstName: req.user.firstName || '',
      clinicName: clinic?.name,
      isGuest: false,
      timeZone,
    });
    res.json({
      ok: true,
      data: {
        reply: briefing.message,
        message: briefing.message,
        suggestions: briefing.suggestions,
        skill: 'practice',
        intent: 'MORNING_BRIEFING',
        action: { type: 'SHOW_BRIEFING', payload: briefing.payload },
        role: briefing.role,
        timeZone: briefing.payload?.timeZone || timeZone,
      },
    });
  } catch (error) {
    console.error('[AI Briefing Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'Briefing failed' });
  }
});

aiRouter.post('/confirm', authenticate, async (req: AuthRequest, res) => {
  try {
    const { actionId, action, confirmed, data, params } = req.body || {};
    const toolName = String(action || actionId || '');
    if (!toolName || confirmed === undefined) {
      return res.status(400).json({ ok: false, error: 'action (или actionId) и confirmed обязательны' });
    }
    if (!confirmed) {
      return res.json({ ok: true, data: { confirmed: false, action: toolName } });
    }

    const { executeTool: runTool } = await import('./os/tools.js');
    const { resolveAiToolAccess } = await import('./os/access.js');
    const access = await resolveAiToolAccess(aiAccessInput(req));
    if (!access.allowed.has(toolName)) {
      return res.status(403).json({ ok: false, error: 'Действие недоступно для роли' });
    }

    const result = await runTool(
      toolName,
      { ...(params || data || {}), confirmed: true },
      {
        userId: req.user!.id,
        clinicId: access.clinicId,
        role: access.role,
        organizationId: access.organizationId,
        organizationType: access.organizationType,
        requestedBranchId: req.user?.branchId || req.user?.assignedBranchId || null,
        supplierId: access.supplierId,
        lecturerId: access.lecturerId,
      },
      access.allowed,
    );

    if (!result.ok) return res.json({ ok: false, error: result.error });
    return res.json({
      ok: true,
      data: {
        confirmed: true,
        action: toolName,
        result: result.data,
        path: result.navigate,
      },
    });
  } catch (error) {
    console.error('[AI Confirm Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'Confirm failed' });
  }
});

aiRouter.get('/digital-twin', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const { buildDigitalTwin, buildGuestPlatformTwin } = await import('./core/digitalTwin.js');
    if (!req.user?.id) {
      return res.json({ ok: true, data: { twin: buildGuestPlatformTwin(null), preferences: [] } });
    }
    const clinicWideAllowed = await canUseClinicWideAiData(req);
    const clinicId = clinicWideAllowed ? activeAiClinicId(req.user) : null;
    const twin = await buildDigitalTwin(req.user.id, clinicId, {
      isGuest: req.user?.isGuest === true,
    });
    if (!twin) {
      return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
    }

    let enrichedTwin = twin as Record<string, unknown>;
    try {
      const { getTwinEventOSData, enrichTwinWithEventOS } = await import('./core/digitalTwinEventOS.js');
      if (clinicId) {
        const eventOSData = await getTwinEventOSData(clinicId);
        enrichedTwin = enrichTwinWithEventOS(twin as Record<string, unknown>, eventOSData);
      }
    } catch { /* optional */ }

    let preferences: Array<{ key: string; label: string; value: string; source: string }> = [];
    try {
      if (clinicWideAllowed) {
        const learning = await import('./learning/learning.service.js');
        preferences = await learning.listPrefs(req.user.id, clinicId);
      }
    } catch { /* optional */ }
    res.json({ ok: true, data: { twin: enrichedTwin, preferences } });
  } catch (error) {
    console.error('[AI Digital Twin Error]', safeErrorKind(error));
    res.status(500).json({ ok: false, error: 'Digital twin failed' });
  }
});

/** Proactive feed: screen-contextual suggestions + ALL pending-actions across the clinic. */
aiRouter.get('/twin/proactive', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const screen = String(req.query.screen || '').trim();

    const userId = req.user?.id;
    const clinicId = activeAiClinicId(req.user);
    if (!userId || !(await canUseClinicWideAiData(req))) {
      return res.json({ ok: true, data: { suggestions: [], feed: [] } });
    }

    const { buildDigitalTwin, buildProactiveAlerts, buildContextualSuggestions } = await import('./core/digitalTwin.js');
    const twin = await buildDigitalTwin(userId, clinicId || null, {
      isGuest: false,
    });
    if (!twin) return res.json({ ok: true, data: { suggestions: [], feed: [] } });

    const workspaceName = req.user?.organizationId
      ? (await prisma.organization.findUnique({
          where: { id: req.user.organizationId },
          select: { name: true },
        }))?.name || null
      : null;
    const allAlerts = await buildProactiveAlerts({
      userId,
      clinicId: clinicId || null,
      role: (twin as any).role,
      isGuest: false,
      organizationType: req.user?.organizationType || null,
      workspaceName,
    });
    const suggestions = screen ? buildContextualSuggestions(twin as any, screen, allAlerts) : [];
    const feed = allAlerts.slice(0, 30);

    res.json({ ok: true, data: { suggestions, feed } });
  } catch (error) {
    console.error('[AI Proactive]', safeErrorKind(error));
    res.json({ ok: true, data: { suggestions: [], feed: [] } });
  }
});


aiRouter.post('/feedback', authenticate, async (req: AuthRequest, res) => {
  try {
    const rating = String(req.body?.rating || '').toLowerCase();
    if (rating !== 'up' && rating !== 'down') {
      return res.status(400).json({ ok: false, error: 'rating must be up|down' });
    }
    const learning = await import('./learning/learning.service.js');
    const result = await learning.recordMessageFeedback({
      userId: req.user!.id,
      clinicId: aiSessionScope(req),
      messageId: req.body?.messageId || null,
      sessionId: req.body?.sessionId || null,
      rating,
      assistantText: req.body?.assistantText || null,
      userText: req.body?.userText || null,
      intent: req.body?.intent || null,
    });
    return res.json({
      ok: result.ok,
      data: {
        messageId: result.messageId,
        rating,
        message: rating === 'up'
          ? 'Спасибо — буду опираться на такие ответы'
          : 'Принято — учту и отвечу иначе в похожих случаях',
      },
    });
  } catch (error) {
    console.error('[AI Feedback Error]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Feedback failed' });
  }
});

aiRouter.get('/memory', authenticate, async (req: AuthRequest, res) => {
  try {
    const learning = await import('./learning/learning.service.js');
    const items = await learning.listPrefs(req.user!.id, aiSessionScope(req));
    return res.json({ ok: true, data: { items } });
  } catch (error) {
    console.error('[AI Memory list]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Memory list failed' });
  }
});

aiRouter.delete('/memory/:key', authenticate, async (req: AuthRequest, res) => {
  try {
    const learning = await import('./learning/learning.service.js');
    const removed = await learning.deletePref(req.user!.id, aiSessionScope(req), String(req.params.key));
    return res.json({ ok: true, data: { removed } });
  } catch (error) {
    console.error('[AI Memory delete]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Memory delete failed' });
  }
});

aiRouter.delete('/memory', authenticate, async (req: AuthRequest, res) => {
  try {
    const learning = await import('./learning/learning.service.js');
    await learning.clearPrefs(req.user!.id, aiSessionScope(req));
    return res.json({ ok: true, data: { cleared: true } });
  } catch (error) {
    console.error('[AI Memory clear]', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Memory clear failed' });
  }
});

// ─── AI Insights (Stage 11) — deterministic, no-LLM contextual hints ───
import { computePatientInsights, listDismissedInsightIds, dismissInsight } from './os/insights.js';
import { skillCatalogueFor } from './os/skills.js';
import { resolveAiToolAccess } from './os/access.js';

/**
 * What the assistant can do *for this caller* — the per-role capability
 * catalogue.
 *
 * The `SKILLS` registry and `skillsFor()` have existed since the skills layer
 * landed, but nothing ever called them outside their own test, so no client
 * could show a user their own list and the assistant opened as a blank input
 * box. That is the whole reason it reads as mute: a cashier and a doctor saw
 * the same empty screen and had to guess what to ask.
 *
 * Double-filtered, and both filters already existed:
 *   - `agentsForRole` drops agents this clinic role may not invoke at all;
 *   - `skillsFor` drops any skill whose tools are not in the caller's
 *     `access.allowed`, which `resolveAiToolAccess` built from the database
 *     permission graph — not from the JWT's role claim.
 *
 * So this route grants nothing. A skill listed here is one the kernel would
 * have permitted anyway; a skill withheld is one it would have refused.
 */
aiRouter.get('/skills', authenticate, async (req: AuthRequest, res) => {
  try {
    const access = await resolveAiToolAccess(aiAccessInput(req));
    return res.json({ ok: true, data: skillCatalogueFor(access, 'staff') });
  } catch (error) {
    console.error('[AI Skills] list failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить список возможностей' });
  }
});

aiRouter.get('/insights', authenticate, requirePermission('medical.read'), async (req: AuthRequest, res) => {
  try {
    const entityType = String(req.query.entityType || '');
    const entityId = String(req.query.entityId || '');
    const access = await resolveAiToolAccess({
      userId: req.user!.id,
      clinicId: activeAiClinicId(req.user),
      organizationId: req.user!.organizationId,
      organizationType: req.user!.organizationType,
      supplierId: req.user!.supplierId,
      lecturerId: req.user!.lecturerId,
      isGuest: req.user!.isGuest,
    });
    const clinicId = access.clinicId;
    if (!clinicId) {
      return res.status(400).json({ ok: false, error: 'Клиника не указана' });
    }
    const branchScope = await resolveAiToolBranchScope({
      userId: req.user!.id,
      clinicId,
      organizationId: access.organizationId || req.user!.organizationId,
      role: access.role,
      requestedBranchId: req.user!.branchId || req.user!.assignedBranchId || null,
    });
    if (!branchScope) return res.status(403).json({ ok: false, error: 'Нет подтверждённого доступа к филиалу' });
    if (!entityId) {
      return res.status(400).json({ ok: false, error: 'entityId обязателен' });
    }
    // Only the patient workspace has insights so far — an honest gap, not a
    // silent 200 pretending other entity types are supported.
    if (entityType !== 'patient') {
      return res.json({ ok: true, data: [] });
    }
    const patient = await prisma.patient.findFirst({
      where: { id: entityId, clinicId, ...patientBranchWhere(branchScope) },
      select: { id: true },
    });
    if (!patient) {
      return res.status(404).json({ ok: false, error: 'Пациент не найден' });
    }
    if (env.AI_PATIENT_SCOPE === 'on' && ['DOCTOR', 'ASSISTANT'].includes(String(access.role).toUpperCase())) {
      const assignment = await prisma.patientAssignment.findFirst({
        where: { clinicId, patientId: entityId, userId: req.user!.id, active: true },
        select: { id: true },
      });
      if (!assignment) return res.status(404).json({ ok: false, error: 'Пациент не найден' });
    }
    const [insights, dismissed] = await Promise.all([
      computePatientInsights(entityId, clinicId),
      listDismissedInsightIds(req.user!.id, clinicId),
    ]);
    return res.json({ ok: true, data: insights.filter((i) => !dismissed.has(i.id)) });
  } catch (error) {
    console.error('[AI Insights] list failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось получить подсказки' });
  }
});

aiRouter.post('/insights/:id/dismiss', authenticate, async (req: AuthRequest, res) => {
  try {
    const clinicId = activeAiClinicId(req.user);
    if (!clinicId) {
      return res.status(400).json({ ok: false, error: 'Клиника не указана' });
    }
    await dismissInsight(String(req.params.id), req.user!.id, clinicId);
    return res.json({ ok: true, data: { dismissed: true } });
  } catch (error) {
    console.error('[AI Insights] dismiss failed:', safeErrorKind(error));
    return res.status(500).json({ ok: false, error: 'Не удалось скрыть подсказку' });
  }
});

// ─── AI Timeline ───
import timelineRouter from './ai.timeline.routes.js';
aiRouter.use('/timeline', authenticate, timelineRouter);

// ─── AI Approvals ───
import approvalsRouter from './os/approvals.routes.js';
aiRouter.use('/approvals', authenticate, approvalsRouter);

// ─── AI Notifications (SSE) ───
import notificationsRouter from './ai.notifications.routes.js';
aiRouter.use('/notifications', optionalAuth, notificationsRouter);