import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { classifyMedicalHistory, isStructuredMedicalHistoryRoot, parseBackfillOptions } from './backfill-medical-history.js';

describe('medical-history backfill safeguards', () => {
  it('defaults to a read-only dry run', () => {
    expect(parseBackfillOptions([], { MEDICAL_HISTORY_BACKFILL_TARGET: 'production' }))
      .toEqual({ apply: false, target: null, batchSize: 250, rotateKeys: false, includeAiMemory: false });
  });

  it('requires explicit matching target confirmations for writes', () => {
    expect(() => parseBackfillOptions(['--apply', '--target=staging'], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
    })).toThrow(/--confirm-target/);
    expect(() => parseBackfillOptions([
      '--apply', '--target=staging', '--confirm-target=staging',
    ], { MEDICAL_HISTORY_BACKFILL_TARGET: 'production' }))
      .toThrow(/must match the confirmed target/);
  });

  it('allows staging writes only when command, environment and datasource agree', () => {
    const stagingUrl = 'postgresql://staging.example.test/dentvision';
    expect(parseBackfillOptions([
      '--apply', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: stagingUrl,
      MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: stagingUrl,
    })).toMatchObject({ apply: true, target: 'staging' });
  });

  it('rejects a staging label when DATABASE_URL points to a different database', () => {
    expect(() => parseBackfillOptions([
      '--apply', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: 'postgresql://production.example.test/dentvision',
      MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: 'postgresql://staging.example.test/dentvision',
    })).toThrow(/does not match the configured staging medical-history backfill database/);
  });

  it('requires a target-specific expected datasource before any write', () => {
    expect(() => parseBackfillOptions([
      '--apply', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: 'postgresql://staging.example.test/dentvision',
    })).toThrow(/MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL/);
  });

  it('requires additional explicit confirmation for production writes', () => {
    expect(() => parseBackfillOptions([
      '--apply', '--target=production', '--confirm-target=production',
    ], { MEDICAL_HISTORY_BACKFILL_TARGET: 'production' })).toThrow(/--allow-production/);
    expect(parseBackfillOptions([
      '--apply', '--target=production', '--confirm-target=production',
      '--allow-production', '--confirm-production-write=I_HAVE_BACKUP_AND_APPROVAL',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'production',
      DATABASE_URL: 'postgresql://production.example.test/dentvision',
      MEDICAL_HISTORY_BACKFILL_PRODUCTION_DATABASE_URL: 'postgresql://production.example.test/dentvision',
    })).toMatchObject({ apply: true, target: 'production' });
  });

  it('requires an enabled acknowledged keyring for read-only key-rotation preflight', () => {
    expect(() => parseBackfillOptions(['--rotate-keys'], {})).toThrow(/versioned encryption keyring/);
    expect(parseBackfillOptions(['--rotate-keys'], {
      ENCRYPTION_V2_WRITE_ENABLED: 'true',
      ENCRYPTION_V2_READERS_DEPLOYED: 'I_HAVE_DEPLOYED_ALL_V2_READERS',
      ENCRYPTION_KEYRING_JSON: JSON.stringify({ current: 'current-key-with-minimum-32-characters' }),
      ENCRYPTION_ACTIVE_KEY_ID: 'current',
    })).toEqual({ apply: false, target: null, batchSize: 250, rotateKeys: true, includeAiMemory: false });
  });

  it('requires the same keyring gate before a target-bound rotation write', () => {
    const url = 'postgresql://staging.example.test/dentvision';
    expect(() => parseBackfillOptions([
      '--apply', '--rotate-keys', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: url,
      MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: url,
    })).toThrow(/versioned encryption keyring/);

    expect(parseBackfillOptions([
      '--apply', '--rotate-keys', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: url,
      MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: url,
      ENCRYPTION_V2_WRITE_ENABLED: 'true',
      ENCRYPTION_V2_READERS_DEPLOYED: 'I_HAVE_DEPLOYED_ALL_V2_READERS',
      ENCRYPTION_KEYRING_JSON: JSON.stringify({ current: 'current-key-with-minimum-32-characters' }),
      ENCRYPTION_ACTIVE_KEY_ID: 'current',
    })).toEqual({ apply: true, target: 'staging', batchSize: 250, rotateKeys: true, includeAiMemory: false });
  });

  it('rejects invalid batch sizes', () => {
    expect(() => parseBackfillOptions(['--batch-size=0'], {})).toThrow(/--batch-size/);
    expect(() => parseBackfillOptions(['--batch-size=1001'], {})).toThrow(/--batch-size/);
  });

  it('only accepts structured object roots for plaintext/envelope history backfill', () => {
    expect(isStructuredMedicalHistoryRoot({ allergies: 'penicillin' })).toBe(true);
    expect(isStructuredMedicalHistoryRoot({})).toBe(true);
    expect(isStructuredMedicalHistoryRoot([])).toBe(false);
    expect(isStructuredMedicalHistoryRoot('legacy plaintext')).toBe(false);
    expect(isStructuredMedicalHistoryRoot(42)).toBe(false);
    expect(isStructuredMedicalHistoryRoot(false)).toBe(false);
    expect(isStructuredMedicalHistoryRoot(null)).toBe(false);
  });

  it('distinguishes plaintext JSON, new envelopes, legacy ciphertext, and null', () => {
    expect(classifyMedicalHistory({ allergies: 'penicillin' })).toBe('plaintext');
    expect(classifyMedicalHistory({ __dentvisionEncryptedV1: 'ENC:payload' })).toBe('envelope');
    expect(classifyMedicalHistory('ENC:legacy')).toBe('legacy-ciphertext');
    expect(classifyMedicalHistory(null)).toBe('null');
  });
});

describe('Patient IIN encryption lifecycle in the medical-history backfill', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'dentvision-backend/prisma/backfill-medical-history.ts'),
    'utf8',
  );

  it('includes encrypted and legacy plaintext IIN values in the read-only preflight', () => {
    expect(source).toContain('iin: true');
    expect(source).toContain('decryptField(row.iin)');
    expect(source).toContain('iinPlaintext');
    expect(source).toContain('iinCiphertext');
  });

  it('rotates the IIN ciphertext before the null-history early return', () => {
    const rotateStart = source.indexOf('if (\n        rotateKeys\n        && row.iin !== null');
    const historyNullSkip = source.indexOf("if (kind === 'null') continue;", rotateStart);
    expect(rotateStart).toBeGreaterThanOrEqual(0);
    expect(historyNullSkip).toBeGreaterThan(rotateStart);
    expect(source).toContain('SET "iin" = ${encryptedIin}');
    expect(source).toContain('AND "iin" = ${originalIin}');
  });

  it('preserves the deterministic IIN blind index during field-ciphertext rotation', () => {
    expect(source).not.toContain('hmacIin(');
    expect(source).not.toContain('SET "iinHash"');
    expect(source).toContain('iinRotationRequired');
  });

  it('keeps an optimistic compare-and-set predicate on the structured medical history', () => {
    expect(source).toContain('AND "medicalHistory" = ${originalJson}::jsonb');
  });
});
describe('AI memory historical backfill opt-in', () => {
  it('does not include AI memory unless the explicit flag and staging target are supplied', () => {
    expect(parseBackfillOptions([], {})).toMatchObject({ includeAiMemory: false });
    expect(() => parseBackfillOptions(['--include-ai-memory'], {})).toThrow(/AI-memory preflight requires/);
    expect(() => parseBackfillOptions([
      '--include-ai-memory', '--target=production', '--confirm-target=production',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'production',
      DATABASE_URL: 'postgresql://production.example.test/dentvision',
      MEDICAL_HISTORY_BACKFILL_PRODUCTION_DATABASE_URL: 'postgresql://production.example.test/dentvision',
    })).toThrow(/AI-memory preflight requires/);
    const stagingUrl = 'postgresql://staging.example.test/dentvision';
    expect(parseBackfillOptions([
      '--include-ai-memory', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: stagingUrl,
      MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: stagingUrl,
    })).toMatchObject({ apply: false, target: 'staging', includeAiMemory: true });
  });

  it('requires the existing staging/database confirmations before AI memory can be written', () => {
    const url = 'postgresql://staging.example.test/dentvision';
    expect(() => parseBackfillOptions([
      '--apply', '--include-ai-memory', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
    })).toThrow(/DATABASE_URL/);

    expect(parseBackfillOptions([
      '--apply', '--include-ai-memory', '--target=staging', '--confirm-target=staging',
    ], {
      MEDICAL_HISTORY_BACKFILL_TARGET: 'staging',
      DATABASE_URL: url,
      MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL: url,
    })).toMatchObject({ apply: true, target: 'staging', includeAiMemory: true });
  });

  it('scans only keyset batches and applies AI memory with a JSONB compare-and-set', async () => {
    const source = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/prisma/backfill-medical-history.ts'),
      'utf8',
    );
    expect(source).toContain("prisma.aIMemory.findMany({");
    expect(source).toContain("orderBy: { id: 'asc' }");
    expect(source).toContain("select: { id: true, value: true }");
    expect(source).toContain('UPDATE "ai_memories"');
    expect(source).toContain('AND "value" = ${originalJson}::jsonb');
    expect(source).toContain('const memoryCounts = options.includeAiMemory');
    expect(source).toContain("const updatedAiMemory = includeAiMemory ? await applyAiMemoryBackfill");
  });

  it('uses the shared AI memory envelope codec and never logs values or row identifiers', async () => {
    const source = readFileSync(
      resolve(process.cwd(), 'dentvision-backend/prisma/backfill-medical-history.ts'),
      'utf8',
    );
    expect(source).toContain('decryptAiMemoryValue(row.value)');
    expect(source).toContain('encryptAiMemoryValue(decoded)');
    expect(source).toContain('reencryptAiMemoryValue(originalValue)');
    expect(source).toContain('aiMemoryScanned');
    expect(source).toContain('aiMemoryPlaintext');
    expect(source).not.toContain('console.log(row.value');
    expect(source).not.toContain('console.log(row.id');
  });
});

