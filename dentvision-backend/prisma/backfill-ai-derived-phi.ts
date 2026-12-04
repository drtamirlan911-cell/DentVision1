import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import prisma from '../src/lib/prisma.js';
import { decryptField, encryptField, isFieldEncryptedWithActiveKey } from '../src/lib/phi.js';
import { decodeDurableEventError, decodeDurableEventPayload, encodeDurableEventError, encodeDurableEventPayload } from '../src/modules/events/eventPayloadEncryption.js';
import { decryptAiTranscriptText, encryptAiTranscriptInput } from '../src/modules/ai/lib/transcriptEncryption.js';
import {
  decryptPatientConversationText,
  encryptPatientConversationText,
} from '../src/modules/patient-conversation/patientConversation.service.js';

type Target = 'staging' | 'production';
type Options = {
  apply: boolean;
  target: Target;
  batchSize: number;
  rotateKeys: boolean;
  includeAiTranscripts: boolean;
  includePatientConversations: boolean;
  includeAiEvents: boolean;
};

type TextPlan = {
  original: string | null;
  next: string | null;
  encrypted: boolean;
  currentKey: boolean;
  rewrite: boolean;
};

type Counts = {
  records: number;
  plaintextFields: number;
  encryptedFields: number;
  currentKeyFields: number;
  rotationRequired: number;
};

type AiMessageRow = {
  id: string;
  content: string;
  prevUserText: string | null;
  userId: string | null;
  clinicId: string | null;
  session: { userId: string; clinicId: string } | null;
};

type AiSessionRow = {
  id: string;
  userId: string;
  clinicId: string;
  messages: unknown;
  context: unknown;
};

type PatientConversationRow = {
  id: string;
  clinicId: string;
  patientUserId: string;
  escalationReason: string | null;
};

type PatientConversationMessageRow = {
  id: string;
  conversationId: string;
  body: string;
  conversation: { clinicId: string; patientUserId: string } | null;
};

const DEFAULT_BATCH_SIZE = 250;
const MAX_BATCH_SIZE = 1000;
const V2_READERS_ACK = 'I_HAVE_DEPLOYED_ALL_V2_READERS';

export function parseAiDerivedBackfillOptions(args: string[], env: NodeJS.ProcessEnv): Options {
  const read = (key: string) => args.find((value) => value.startsWith(key + '='))?.slice(key.length + 1);
  const includeAiTranscripts = args.includes('--include-ai-transcripts');
  const includePatientConversations = args.includes('--include-patient-conversations');
  const includeAiEvents = args.includes('--include-ai-events');
  if (!includeAiTranscripts && !includePatientConversations && !includeAiEvents) {
    throw new Error('Select at least one explicit data scope: --include-ai-transcripts, --include-patient-conversations or --include-ai-events');
  }

  const rawBatchSize = read('--batch-size');
  const batchSize = rawBatchSize === undefined ? DEFAULT_BATCH_SIZE : Number(rawBatchSize);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
    throw new Error('Invalid --batch-size (expected 1..1000)');
  }

  const rotateKeys = args.includes('--rotate-keys');
  if (includeAiEvents && env.AI_EVENT_WORKERS_DRAINED !== 'I_HAVE_DRAINED_AI_EVENT_WORKERS') {
    throw new Error('AI-event backfill requires AI_EVENT_WORKERS_DRAINED=I_HAVE_DRAINED_AI_EVENT_WORKERS after all event workers are stopped');
  }
  if (rotateKeys && (
    env.ENCRYPTION_V2_WRITE_ENABLED !== 'true'
    || env.ENCRYPTION_V2_READERS_DEPLOYED !== V2_READERS_ACK
    || !env.ENCRYPTION_KEYRING_JSON
    || !env.ENCRYPTION_ACTIVE_KEY_ID
  )) {
    throw new Error('--rotate-keys requires the versioned encryption keyring, active key ID, enabled V2 writes and explicit all-reader acknowledgement');
  }

  const apply = args.includes('--apply');
  const target = read('--target');
  if (!apply) {
    const stagingUrl = env.MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL?.trim();
    if (
      target !== 'staging'
      || read('--confirm-target') !== 'staging'
      || env.MEDICAL_HISTORY_BACKFILL_TARGET !== 'staging'
      || !env.DATABASE_URL?.trim()
      || !stagingUrl
      || env.DATABASE_URL.trim() !== stagingUrl
    ) {
      throw new Error('AI transcript/patient-conversation preflight requires an explicit staging target and matching DATABASE_URL');
    }
    return {
      apply: false,
      target: 'staging',
      batchSize,
      rotateKeys,
      includeAiTranscripts,
      includePatientConversations,
      includeAiEvents,
    };
  }

  if (target !== 'staging' && target !== 'production') {
    throw new Error('Write mode requires --target=staging or --target=production');
  }
  if (read('--confirm-target') !== target || env.MEDICAL_HISTORY_BACKFILL_TARGET !== target) {
    throw new Error('The command and MEDICAL_HISTORY_BACKFILL_TARGET must confirm the same target');
  }
  if (target === 'production'
    && (!args.includes('--allow-production')
      || read('--confirm-production-write') !== 'I_HAVE_BACKUP_AND_APPROVAL')) {
    throw new Error('Production write requires --allow-production and --confirm-production-write=I_HAVE_BACKUP_AND_APPROVAL');
  }

  const expectedUrlEnv = target === 'staging'
    ? 'MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL'
    : 'MEDICAL_HISTORY_BACKFILL_PRODUCTION_DATABASE_URL';
  const actualUrl = env.DATABASE_URL?.trim();
  const expectedUrl = env[expectedUrlEnv]?.trim();
  if (!actualUrl || !expectedUrl || actualUrl !== expectedUrl) {
    throw new Error('DATABASE_URL does not match the configured ' + target + ' AI-derived-PHI backfill database');
  }

  return {
    apply: true,
    target,
    batchSize,
    rotateKeys,
    includeAiTranscripts,
    includePatientConversations,
    includeAiEvents,
  };
}

function assertEncryptionConfiguration(): void {
  const legacyReady = Boolean(process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.length >= 32);
  const v2Ready = process.env.ENCRYPTION_V2_WRITE_ENABLED === 'true'
    && process.env.ENCRYPTION_V2_READERS_DEPLOYED === V2_READERS_ACK
    && Boolean(process.env.ENCRYPTION_KEYRING_JSON)
    && Boolean(process.env.ENCRYPTION_ACTIVE_KEY_ID);
  if (!legacyReady && !v2Ready) {
    throw new Error('A configured legacy field key or an acknowledged V2 keyring is required for AI-derived-PHI backfill');
  }
}

function emptyCounts(): Counts {
  return { records: 0, plaintextFields: 0, encryptedFields: 0, currentKeyFields: 0, rotationRequired: 0 };
}

function planText(
  value: string | null,
  rotateKeys: boolean,
  decrypt: (value: string) => string,
  encrypt: (value: string) => string,
  label: string,
): TextPlan {
  if (value === null) {
    return { original: null, next: null, encrypted: false, currentKey: false, rewrite: false };
  }

  const encrypted = value.startsWith('ENC:');
  const plaintext = decrypt(value);
  const currentKey = encrypted && rotateKeys && isFieldEncryptedWithActiveKey(value);
  const rewrite = !encrypted || (rotateKeys && !currentKey);
  const next = rewrite ? encrypt(plaintext) : value;

  if (rewrite && (!next || !next.startsWith('ENC:') || decrypt(next) !== plaintext)) {
    throw new Error('A ' + label + ' value failed encryption round-trip validation');
  }
  if (rewrite && rotateKeys && !isFieldEncryptedWithActiveKey(next)) {
    throw new Error('A ' + label + ' value was not encrypted with the active V2 key');
  }

  return { original: value, next, encrypted, currentKey, rewrite };
}

function addPlans(counts: Counts, plans: TextPlan[], rotateKeys: boolean): void {
  counts.records += 1;
  for (const plan of plans) {
    if (plan.original === null) continue;
    if (plan.encrypted) counts.encryptedFields += 1;
    else counts.plaintextFields += 1;
    if (plan.currentKey) counts.currentKeyFields += 1;
    if (rotateKeys && plan.rewrite) counts.rotationRequired += 1;
  }
}

function assertAiMessageScope(row: AiMessageRow): void {
  if (
    !row.session?.userId
    || !row.session.clinicId
    || (row.userId !== null && row.userId !== row.session.userId)
    || (row.clinicId !== null && row.clinicId !== row.session.clinicId)
  ) {
    throw new Error('Preflight found an AI transcript with missing or inconsistent session ownership; no rows were written.');
  }
}

function assertPatientConversationScope(clinicId: string, patientUserId: string): void {
  if (!clinicId || !patientUserId) {
    throw new Error('Preflight found a patient conversation without a clinic/patient owner; no rows were written.');
  }
}

async function* aiMessageBatches(batchSize: number): AsyncGenerator<AiMessageRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const rows: AiMessageRow[] = await prisma.aIMessage.findMany({
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: {
        id: true,
        content: true,
        prevUserText: true,
        userId: true,
        clinicId: true,
        session: { select: { userId: true, clinicId: true } },
      },
    });
    if (!rows.length) return;
    yield rows;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batchSize) return;
  }
}

async function* aiSessionBatches(batchSize: number): AsyncGenerator<AiSessionRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const rows: AiSessionRow[] = await prisma.aISession.findMany({
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: { id: true, userId: true, clinicId: true, messages: true, context: true },
    });
    if (!rows.length) return;
    yield rows;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batchSize) return;
  }
}

function assertAiSessionScope(row: AiSessionRow): void {
  if (!row.userId || !row.clinicId) {
    throw new Error('Preflight found an AI session without a user/clinic owner; no rows were written.');
  }
  const contextIsEmpty = row.context == null
    || (typeof row.context === 'object' && !Array.isArray(row.context)
      && Object.keys(row.context as Record<string, unknown>).length === 0);
  if (!contextIsEmpty) {
    throw new Error('Preflight found a non-empty legacy AI-session context JSON object; it requires a separately reviewed schema-aware disposition before transcript backfill.');
  }
  if (!Array.isArray(row.messages)) {
    throw new Error('Preflight found a malformed AI-session messages snapshot; no rows were written.');
  }
}

async function* patientConversationBatches(batchSize: number): AsyncGenerator<PatientConversationRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const rows: PatientConversationRow[] = await prisma.patientConversation.findMany({
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: { id: true, clinicId: true, patientUserId: true, escalationReason: true },
    });
    if (!rows.length) return;
    yield rows;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batchSize) return;
  }
}

async function* patientConversationMessageBatches(batchSize: number): AsyncGenerator<PatientConversationMessageRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const rows: PatientConversationMessageRow[] = await prisma.patientConversationMessage.findMany({
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: {
        id: true,
        conversationId: true,
        body: true,
        conversation: { select: { clinicId: true, patientUserId: true } },
      },
    });
    if (!rows.length) return;
    yield rows;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batchSize) return;
  }
}

async function preflightAiTranscripts(batchSize: number, rotateKeys: boolean): Promise<Counts> {
  const counts = emptyCounts();
  for await (const rows of aiMessageBatches(batchSize)) {
    for (const row of rows) {
      assertAiMessageScope(row);
      const content = planText(row.content, rotateKeys, decryptAiTranscriptText, encryptAiTranscriptInput, 'AI transcript');
      const previous = planText(row.prevUserText, rotateKeys, decryptAiTranscriptText, encryptAiTranscriptInput, 'AI transcript mirror');
      addPlans(counts, [content, previous], rotateKeys);
    }
  }
  // AISession.messages is a legacy JSON mirror of AIMessage.content. It is a
  // separate PHI copy and must be scanned/backfilled under the same owner scope.
  for await (const rows of aiSessionBatches(batchSize)) {
    for (const row of rows) {
      assertAiSessionScope(row);
      for (const entry of row.messages as unknown[]) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const content = (entry as Record<string, unknown>).content;
        if (typeof content !== 'string') continue;
        const plan = planText(content, rotateKeys, decryptAiTranscriptText, encryptAiTranscriptInput, 'AI session transcript mirror');
        addPlans(counts, [plan], rotateKeys);
      }
    }
  }
  return counts;
}

async function preflightPatientConversations(
  batchSize: number,
  rotateKeys: boolean,
): Promise<{ reasons: Counts; messages: Counts }> {
  const reasons = emptyCounts();
  const messages = emptyCounts();
  for await (const rows of patientConversationBatches(batchSize)) {
    for (const row of rows) {
      assertPatientConversationScope(row.clinicId, row.patientUserId);
      const plan = planText(row.escalationReason, rotateKeys, decryptPatientConversationText, encryptPatientConversationText, 'patient-conversation escalation reason');
      addPlans(reasons, [plan], rotateKeys);
    }
  }
  for await (const rows of patientConversationMessageBatches(batchSize)) {
    for (const row of rows) {
      if (!row.conversation) {
        throw new Error('Preflight found a patient-conversation message without its owning conversation; no rows were written.');
      }
      assertPatientConversationScope(row.conversation.clinicId, row.conversation.patientUserId);
      const plan = planText(row.body, rotateKeys, decryptPatientConversationText, encryptPatientConversationText, 'patient-conversation message');
      addPlans(messages, [plan], rotateKeys);
    }
  }
  return { reasons, messages };
}

async function applyAiTranscripts(batchSize: number, rotateKeys: boolean): Promise<number> {
  let updated = 0;
  for await (const rows of aiMessageBatches(batchSize)) {
    for (const row of rows) {
      assertAiMessageScope(row);
      const content = planText(row.content, rotateKeys, decryptAiTranscriptText, encryptAiTranscriptInput, 'AI transcript');
      const previous = planText(row.prevUserText, rotateKeys, decryptAiTranscriptText, encryptAiTranscriptInput, 'AI transcript mirror');
      if (!content.rewrite && !previous.rewrite) continue;

      const changed = await prisma.aIMessage.updateMany({
        where: { id: row.id, content: row.content, prevUserText: row.prevUserText },
        data: {
          ...(content.rewrite ? { content: content.next! } : {}),
          ...(previous.rewrite ? { prevUserText: previous.next } : {}),
        },
      });
      if (changed.count !== 1) {
        throw new Error('Concurrent AI transcript change detected; no further rows were written. Review and rerun from the start.');
      }
      updated += 1;
    }
  }
  for await (const rows of aiSessionBatches(batchSize)) {
    for (const row of rows) {
      assertAiSessionScope(row);
      const originalMessages = row.messages as unknown[];
      let changedContent = false;
      const nextMessages = originalMessages.map((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
        const record = entry as Record<string, unknown>;
        if (typeof record.content !== 'string') return entry;
        const plan = planText(record.content, rotateKeys, decryptAiTranscriptText, encryptAiTranscriptInput, 'AI session transcript mirror');
        if (!plan.rewrite) return entry;
        changedContent = true;
        return { ...record, content: plan.next };
      });
      if (!changedContent) continue;

      const changed = await prisma.aISession.updateMany({
        where: { id: row.id, userId: row.userId, clinicId: row.clinicId, messages: originalMessages as never },
        data: { messages: nextMessages as never },
      });
      if (changed.count !== 1) {
        throw new Error('Concurrent AI session snapshot change detected; no further rows were written. Review and rerun from the start.');
      }
      updated += 1;
    }
  }
  return updated;
}

async function applyPatientConversations(batchSize: number, rotateKeys: boolean): Promise<{ reasons: number; messages: number }> {
  let reasons = 0;
  let messages = 0;
  for await (const rows of patientConversationBatches(batchSize)) {
    for (const row of rows) {
      assertPatientConversationScope(row.clinicId, row.patientUserId);
      const plan = planText(row.escalationReason, rotateKeys, decryptPatientConversationText, encryptPatientConversationText, 'patient-conversation escalation reason');
      if (!plan.rewrite) continue;
      const changed = await prisma.patientConversation.updateMany({
        where: { id: row.id, clinicId: row.clinicId, patientUserId: row.patientUserId, escalationReason: row.escalationReason },
        data: { escalationReason: plan.next },
      });
      if (changed.count !== 1) {
        throw new Error('Concurrent patient-conversation change detected; no further rows were written. Review and rerun from the start.');
      }
      reasons += 1;
    }
  }
  for await (const rows of patientConversationMessageBatches(batchSize)) {
    for (const row of rows) {
      if (!row.conversation) {
        throw new Error('Write pass found a patient-conversation message without its owning conversation.');
      }
      assertPatientConversationScope(row.conversation.clinicId, row.conversation.patientUserId);
      const plan = planText(row.body, rotateKeys, decryptPatientConversationText, encryptPatientConversationText, 'patient-conversation message');
      if (!plan.rewrite) continue;
      const changed = await prisma.patientConversationMessage.updateMany({
        where: { id: row.id, conversationId: row.conversationId, body: row.body },
        data: { body: plan.next! },
      });
      if (changed.count !== 1) {
        throw new Error('Concurrent patient-conversation message change detected; no further rows were written. Review and rerun from the start.');
      }
      messages += 1;
    }
  }
  return { reasons, messages };
}

type AiEventRow = {
  id: string;
  userId: string;
  clinicId: string;
  status: string;
  processingAt: Date | null;
  payload: unknown;
  result: unknown;
  error: string | null;
};

async function* aiEventBatches(batchSize: number): AsyncGenerator<AiEventRow[]> {
  let cursor: string | undefined;
  for (;;) {
    const rows: AiEventRow[] = await prisma.aIEvent.findMany({
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: {
        id: true,
        userId: true,
        clinicId: true,
        status: true,
        processingAt: true,
        payload: true,
        result: true,
        error: true,
      },
    });
    if (!rows.length) return;
    yield rows;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batchSize) return;
  }
}

async function assertAiEventWorkersDrained(): Promise<void> {
  if (process.env.AI_EVENT_WORKERS_DRAINED !== 'I_HAVE_DRAINED_AI_EVENT_WORKERS') {
    throw new Error('AI event workers are not explicitly confirmed as drained; no event rows were scanned or written.');
  }
  const processing = await prisma.aIEvent.count({ where: { status: 'processing' } });
  if (processing > 0) {
    throw new Error('AI events remain in processing state; reconcile their leases before transcript/PHI backfill.');
  }
}

function planEventPayload(value: unknown, rotateKeys: boolean, label: string) {
  if (value == null) return { original: value, next: value, encrypted: false, currentKey: false, rewrite: false };
  const encrypted = typeof value === 'string' && value.startsWith('ENC:');
  const decoded = decodeDurableEventPayload(value);
  const currentKey = encrypted && rotateKeys && isFieldEncryptedWithActiveKey(value);
  const rewrite = !encrypted || (rotateKeys && !currentKey);
  const next = rewrite ? encodeDurableEventPayload(decoded) : value;
  if (rewrite && (typeof next !== 'string' || !next.startsWith('ENC:') || !isDeepStrictEqual(decodeDurableEventPayload(next), decoded))) {
    throw new Error('An ' + label + ' value failed encryption round-trip validation');
  }
  if (rewrite && rotateKeys && !isFieldEncryptedWithActiveKey(next as string)) {
    throw new Error('An ' + label + ' value was not encrypted with the active V2 key');
  }
  return { original: value, next, encrypted, currentKey, rewrite };
}

function planEventError(value: string | null, rotateKeys: boolean) {
  if (value == null) return { original: value, next: value, encrypted: false, currentKey: false, rewrite: false };
  const plan = planText(value, rotateKeys, (text) => decodeDurableEventError(text) || '', encodeDurableEventError, 'AI event error');
  return plan;
}

async function preflightAiEvents(batchSize: number, rotateKeys: boolean): Promise<Counts> {
  await assertAiEventWorkersDrained();
  const counts = emptyCounts();
  for await (const rows of aiEventBatches(batchSize)) {
    for (const row of rows) {
      if (!row.id || !row.userId || !row.clinicId) {
        throw new Error('Preflight found an AI event without an owner or clinic scope; no rows were written.');
      }
      if (row.status === 'processing') {
        throw new Error('Preflight found an AI event in processing state; no rows were written.');
      }
      const payload = planEventPayload(row.payload, rotateKeys, 'AI event payload');
      const result = planEventPayload(row.result, rotateKeys, 'AI event result');
      const error = planEventError(row.error, rotateKeys);
      counts.records += 1;
      for (const plan of [payload, result, error]) {
        if (plan.original == null) continue;
        if (plan.encrypted) counts.encryptedFields += 1;
        else counts.plaintextFields += 1;
        if (plan.currentKey) counts.currentKeyFields += 1;
        if (rotateKeys && plan.rewrite) counts.rotationRequired += 1;
      }
    }
  }
  return counts;
}

async function applyAiEvents(batchSize: number, rotateKeys: boolean): Promise<number> {
  await assertAiEventWorkersDrained();
  let updated = 0;
  for await (const rows of aiEventBatches(batchSize)) {
    for (const row of rows) {
      if (!row.id || !row.userId || !row.clinicId || row.status === 'processing') {
        throw new Error('AI event ownership/state changed during backfill; stop and rerun preflight.');
      }
      const payload = planEventPayload(row.payload, rotateKeys, 'AI event payload');
      const result = planEventPayload(row.result, rotateKeys, 'AI event result');
      const error = planEventError(row.error, rotateKeys);
      if (!payload.rewrite && !result.rewrite && !error.rewrite) continue;

      const payloadJson = JSON.stringify(payload.next);
      const resultJson = result.next == null ? null : JSON.stringify(result.next);
      const originalPayloadJson = JSON.stringify(row.payload);
      const originalResultJson = row.result == null ? null : JSON.stringify(row.result);
      const changed = await prisma.$executeRaw`
        UPDATE "ai_events"
        SET "payload" = ${payloadJson}::jsonb,
            "result" = ${resultJson}::jsonb,
            "error" = ${error.next}
        WHERE "id" = ${row.id}
          AND "userId" = ${row.userId}
          AND "clinicId" = ${row.clinicId}
          AND "status" = ${row.status}::"AIEventStatus"
          AND "processingAt" IS NOT DISTINCT FROM ${row.processingAt}
          AND "payload" = ${originalPayloadJson}::jsonb
          AND "result" IS NOT DISTINCT FROM ${originalResultJson}::jsonb
          AND "error" IS NOT DISTINCT FROM ${row.error}
      `;
      if (changed !== 1) {
        throw new Error('Concurrent AI event change detected; no further rows were written. Drain workers, reconcile leases and rerun preflight.');
      }
      updated += 1;
    }
  }
  return updated;
}

async function main(): Promise<void> {
  const options = parseAiDerivedBackfillOptions(process.argv.slice(2), process.env);
  assertEncryptionConfiguration();
  console.log('[ai-derived-phi-backfill] mode=' + (options.apply ? 'APPLY' : 'DRY-RUN') +
    ' target=' + options.target + ' batchSize=' + options.batchSize +
    (options.rotateKeys ? ' rotateKeys=true' : '') +
    (options.includeAiTranscripts ? ' includeAiTranscripts=true' : '') +
    (options.includePatientConversations ? ' includePatientConversations=true' : '') +
    (options.includeAiEvents ? ' includeAiEvents=true' : ''));

  const aiTranscripts = options.includeAiTranscripts
    ? await preflightAiTranscripts(options.batchSize, options.rotateKeys)
    : emptyCounts();
  const conversations = options.includePatientConversations
    ? await preflightPatientConversations(options.batchSize, options.rotateKeys)
    : { reasons: emptyCounts(), messages: emptyCounts() };
  const aiEvents = options.includeAiEvents
    ? await preflightAiEvents(options.batchSize, options.rotateKeys)
    : emptyCounts();

  const logCounts = (label: string, counts: Counts) => {
    console.log('[ai-derived-phi-backfill] ' + label +
      ' records=' + counts.records +
      ' plaintextFields=' + counts.plaintextFields +
      ' encryptedFields=' + counts.encryptedFields +
      ' currentKeyFields=' + counts.currentKeyFields +
      ' rotationRequired=' + counts.rotationRequired);
  };
  if (options.includeAiTranscripts) logCounts('AI transcripts', aiTranscripts);
  if (options.includePatientConversations) {
    logCounts('Patient conversation escalation reasons', conversations.reasons);
    logCounts('Patient conversation messages', conversations.messages);
  }
  if (options.includeAiEvents) logCounts('AI events', aiEvents);

  if (!options.apply) {
    console.log('[ai-derived-phi-backfill] dry run complete; no rows changed');
    return;
  }

  let updatedAiTranscripts = 0;
  let updatedConversationReasons = 0;
  let updatedConversationMessages = 0;
  let updatedAiEvents = 0;
  if (options.includeAiTranscripts) {
    updatedAiTranscripts = await applyAiTranscripts(options.batchSize, options.rotateKeys);
  }
  if (options.includePatientConversations) {
    const updated = await applyPatientConversations(options.batchSize, options.rotateKeys);
    updatedConversationReasons = updated.reasons;
    updatedConversationMessages = updated.messages;
  }
  if (options.includeAiEvents) {
    updatedAiEvents = await applyAiEvents(options.batchSize, options.rotateKeys);
  }
  console.log('[ai-derived-phi-backfill] complete aiMessages=' + updatedAiTranscripts +
    ' conversationReasons=' + updatedConversationReasons +
    ' conversationMessages=' + updatedConversationMessages + ' aiEvents=' + updatedAiEvents);
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
  main()
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'unknown error';
      console.error('[ai-derived-phi-backfill] ABORTED: ' + message.slice(0, 400));
      process.exitCode = 1;
    })
    .finally(async () => { await prisma.$disconnect().catch(() => {}); });
}
