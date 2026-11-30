import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAiDerivedBackfillOptions } from './backfill-ai-derived-phi.js';

const stagingUrl = 'postgresql://staging.example.test/dentvision';
const stagingEnv = {
  MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
  DATABASE_URL: stagingUrl,
  MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: stagingUrl,
} as NodeJS.ProcessEnv;

describe('AI-derived PHI backfill scope and target gates', () => {
  it('requires an explicit data domain before scanning anything', () => {
    expect(() => parseAiDerivedBackfillOptions([], {})).toThrow(/Select at least one explicit data scope/);
  });

  it('allows read-only preflight only against the explicitly confirmed staging database', () => {
    expect(() => parseAiDerivedBackfillOptions(['--include-ai-transcripts'], {}))
      .toThrow(/explicit staging target/);
    expect(() => parseAiDerivedBackfillOptions([
      '--include-patient-conversations', '--target=production', '--confirm-target=production',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'production',
      DATABASE_URL: 'postgresql://production.example.test/dentvision',
      MEDICAL_HISTORY_BACKFILL_PRODUCTION_DATABASE_URL: 'postgresql://production.example.test/dentvision',
    })).toThrow(/explicit staging target/);
    expect(parseAiDerivedBackfillOptions([
      '--include-ai-transcripts', '--include-patient-conversations',
      '--target=staging', '--confirm-target=staging',
    ], stagingEnv)).toEqual({
      apply: false,
      target: 'staging',
      batchSize: 250,
      rotateKeys: false,
      includeAiTranscripts: true,
      includePatientConversations: true,
      includeAiEvents: false,
    });
  });

  it('requires exact target URL and explicit approval for writes', () => {
    expect(() => parseAiDerivedBackfillOptions([
      '--apply', '--include-ai-transcripts', '--target=staging', '--confirm-target=staging',
    ], { ...stagingEnv, DATABASE_URL: 'postgresql://other.example.test/dentvision' }))
      .toThrow(/does not match/);
    expect(() => parseAiDerivedBackfillOptions([
      '--apply', '--include-patient-conversations', '--target=production', '--confirm-target=production',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'production',
      DATABASE_URL: 'postgresql://production.example.test/dentvision',
      MEDICAL_HISTORY_BACKFILL_PRODUCTION_DATABASE_URL: 'postgresql://production.example.test/dentvision',
    })).toThrow(/Production write requires/);
  });

  it('requires acknowledged V2 readers before key rotation is allowed', () => {
    expect(() => parseAiDerivedBackfillOptions([
      '--include-ai-transcripts', '--rotate-keys', '--target=staging', '--confirm-target=staging',
    ], stagingEnv)).toThrow(/versioned encryption keyring/);
    expect(parseAiDerivedBackfillOptions([
      '--include-ai-transcripts', '--rotate-keys', '--target=staging', '--confirm-target=staging',
    ], {
      ...stagingEnv,
      ENCRYPTION_V2_WRITE_ENABLED: 'true',
      ENCRYPTION_V2_READERS_DEPLOYED: 'I_HAVE_DEPLOYED_ALL_V2_READERS',
      ENCRYPTION_KEYRING_JSON: JSON.stringify({ current: 'current-key-with-at-least-32-characters' }),
      ENCRYPTION_ACTIVE_KEY_ID: 'current',
    })).toMatchObject({ rotateKeys: true, target: 'staging' });
  });

  it('uses ownership joins and compare-and-set writes for every selected downstream table', () => {
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/backfill-ai-derived-phi.ts'), 'utf8');
    expect(source).toContain('session: { select: { userId: true, clinicId: true } }');
    expect(source).toContain('row.userId !== row.session.userId');
    expect(source).toContain('row.clinicId !== row.session.clinicId');
    expect(source).toContain('where: { id: row.id, userId: row.userId, clinicId: row.clinicId, messages: originalMessages as never }');
    expect(source).toContain('conversation: { select: { clinicId: true, patientUserId: true } }');
    expect(source).toContain('async function* aiSessionBatches');
    expect(source).toContain('assertAiSessionScope(row)');
    expect(source).toContain("if (!contextIsEmpty)");
    expect(source).toContain('messages: originalMessages as never');
    expect(source).toContain('assertPatientConversationScope(row.clinicId, row.patientUserId)');
    expect(source).toContain('where: { id: row.id, content: row.content, prevUserText: row.prevUserText }');
    expect(source).toContain('where: { id: row.id, clinicId: row.clinicId, patientUserId: row.patientUserId, escalationReason: row.escalationReason }');
    expect(source).toContain('where: { id: row.id, conversationId: row.conversationId, body: row.body }');
  });

  it('never emits transcript contents, patient message bodies, or record identifiers in logs', () => {
    const source = readFileSync(resolve(process.cwd(), 'dentvision-backend/prisma/backfill-ai-derived-phi.ts'), 'utf8');
    expect(source).not.toContain('console.log(row.content');
    expect(source).not.toContain('console.log(row.body');
    expect(source).not.toContain('console.log(row.id');
    expect(source).not.toContain('console.log(row.userId');
    expect(source).toContain('plaintextFields');
    expect(source).toContain('encryptedFields');
  });
});
