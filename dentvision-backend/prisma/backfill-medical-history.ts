import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Prisma } from '@prisma/client';
import prisma from '../src/lib/prisma.js';
import { decryptField, decryptMedicalHistory, encryptMedicalHistory, isFieldEncryptedWithActiveKey, isMedicalHistoryEncryptedWithActiveKey, reencryptField, reencryptMedicalHistory } from '../src/lib/phi.js';

const ENVELOPE_KEY = '__dentvisionEncryptedV1';
type Target = 'staging' | 'production';
type Options = { apply: boolean; target: Target | null; batchSize: number; rotateKeys: boolean };
type Row = { id: string; medicalHistory: Prisma.JsonValue | null; iin: string | null };
type Counts = { scanned: number; plaintext: number; envelope: number; legacyCiphertext: number; nullValues: number; unsupportedRoots: number; rotationRequired: number; iinScanned: number; iinPlaintext: number; iinCiphertext: number; iinRotationRequired: number };
const DEFAULT_BATCH_SIZE = 250;
const MAX_BATCH_SIZE = 1000;

export function parseBackfillOptions(args: string[], env: NodeJS.ProcessEnv): Options {
  const read = (key: string) => args.find((value) => value.startsWith(key + '='))?.slice(key.length + 1);
  const rawBatchSize = read('--batch-size');
  const batchSize = rawBatchSize === undefined ? DEFAULT_BATCH_SIZE : Number(rawBatchSize);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
    throw new Error('Invalid --batch-size (expected 1..1000)');
  }
  const rotateKeys = args.includes('--rotate-keys');
  if (rotateKeys && (
    env.ENCRYPTION_V2_WRITE_ENABLED !== 'true'
    || env.ENCRYPTION_V2_READERS_DEPLOYED !== 'I_HAVE_DEPLOYED_ALL_V2_READERS'
    || !env.ENCRYPTION_KEYRING_JSON
    || !env.ENCRYPTION_ACTIVE_KEY_ID
  )) {
    throw new Error('--rotate-keys requires the versioned encryption keyring, active key ID, enabled v2 writes and explicit all-readers acknowledgement');
  }
  if (!args.includes('--apply')) return { apply: false, target: null, batchSize, rotateKeys };

  const target = read('--target');
  if (target !== 'staging' && target !== 'production') {
    throw new Error('Write mode requires --target=staging or --target=production');
  }
  if (read('--confirm-target') !== target) throw new Error('--confirm-target must match --target');
  if (env.MEDICAL_HISTORY_BACKFILL_TARGET !== target) {
    throw new Error('MEDICAL_HISTORY_BACKFILL_TARGET must match the confirmed target');
  }
  if (target === 'production' &&
      (!args.includes('--allow-production') ||
       read('--confirm-production-write') !== 'I_HAVE_BACKUP_AND_APPROVAL')) {
    throw new Error('Production write also requires --allow-production and --confirm-production-write=I_HAVE_BACKUP_AND_APPROVAL');
  }

  // Bind the named target to Prisma's actual datasource. Never log either URL.
  const expectedDatabaseUrlEnv = target === 'staging'
    ? 'MEDICAL_HISTORY_BACKFILL_STAGING_DATABASE_URL'
    : 'MEDICAL_HISTORY_BACKFILL_PRODUCTION_DATABASE_URL';
  const actualDatabaseUrl = env.DATABASE_URL?.trim();
  const expectedDatabaseUrl = env[expectedDatabaseUrlEnv]?.trim();
  if (!actualDatabaseUrl || !expectedDatabaseUrl) {
    throw new Error('Write mode requires DATABASE_URL and ' + expectedDatabaseUrlEnv);
  }
  if (actualDatabaseUrl !== expectedDatabaseUrl) {
    throw new Error('DATABASE_URL does not match the configured ' + target + ' medical-history backfill database');
  }

  return { apply: true, target, batchSize, rotateKeys };
}

/**
 * Structured Patient.medicalHistory is stored as a JSON object. Legacy scalar
 * ENC: values are handled separately for patient-portal compatibility; other
 * scalar/array roots must be accounted for, not silently normalized/encrypted.
 */
export function isStructuredMedicalHistoryRoot(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function classifyMedicalHistory(value: unknown): 'null' | 'plaintext' | 'envelope' | 'legacy-ciphertext' {
  if (value == null) return 'null';
  if (typeof value === 'object' && !Array.isArray(value)) {
    const payload = (value as Record<string, unknown>)[ENVELOPE_KEY];
    if (typeof payload === 'string' && payload.startsWith('ENC:')) return 'envelope';
  }
  if (typeof value === 'string' && value.startsWith('ENC:')) return 'legacy-ciphertext';
  return 'plaintext';
}

function json(value: unknown): string {
  const result = JSON.stringify(value);
  if (result === undefined) throw new Error('A medical-history value is not JSON serializable');
  return result;
}

function assertKeyAndRoundTrip(): void {
  if (!process.env.ENCRYPTION_KEY || process.env.ENCRYPTION_KEY.length < 32) {
    throw new Error('ENCRYPTION_KEY must be configured (minimum 32 characters)');
  }
  const sentinel = { _backfillCheck: true, nested: ['medical-history-key-check'] };
  const encrypted = encryptMedicalHistory(sentinel);
  if (classifyMedicalHistory(encrypted) !== 'envelope' ||
      !isDeepStrictEqual(decryptMedicalHistory(encrypted), sentinel)) {
    throw new Error('Medical-history encryption round-trip check failed');
  }
}

async function* batches(batchSize: number): AsyncGenerator<Row[]> {
  let cursor: string | undefined;
  for (;;) {
    const rows: Row[] = await prisma.patient.findMany({
      ...(cursor ? { where: { id: { gt: cursor } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: { id: true, medicalHistory: true, iin: true },
    });
    if (!rows.length) return;
    yield rows;
    cursor = rows[rows.length - 1].id;
    if (rows.length < batchSize) return;
  }
}

function newCounts(): Counts {
  return { scanned: 0, plaintext: 0, envelope: 0, legacyCiphertext: 0, nullValues: 0, unsupportedRoots: 0, rotationRequired: 0, iinScanned: 0, iinPlaintext: 0, iinCiphertext: 0, iinRotationRequired: 0 };
}

async function preflight(batchSize: number, rotateKeys: boolean): Promise<Counts> {
  const counts = newCounts();
  for await (const rows of batches(batchSize)) {
    for (const row of rows) {
      counts.scanned += 1;
      if (row.iin !== null) {
        counts.iinScanned += 1;
        if (row.iin.startsWith('ENC:')) counts.iinCiphertext += 1;
        else counts.iinPlaintext += 1;
        const originalIin = decryptField(row.iin);
        if (rotateKeys && !isFieldEncryptedWithActiveKey(row.iin)) {
          const rotatedIin = reencryptField(row.iin);
          if (rotatedIin === null || decryptField(rotatedIin) !== originalIin
            || !isFieldEncryptedWithActiveKey(rotatedIin)) {
            throw new Error('An encrypted IIN value failed versioned-key rotation validation');
          }
          counts.iinRotationRequired += 1;
        }
      }
      const kind = classifyMedicalHistory(row.medicalHistory);
      if (kind === 'null') { counts.nullValues += 1; continue; }
      if (kind === 'envelope') {
        const decoded = decryptMedicalHistory(row.medicalHistory);
        if (!isStructuredMedicalHistoryRoot(decoded)) {
          counts.unsupportedRoots += 1;
        } else {
          counts.envelope += 1;
          if (rotateKeys && !isMedicalHistoryEncryptedWithActiveKey(row.medicalHistory)) {
            const rotated = reencryptMedicalHistory(row.medicalHistory);
            if (!isDeepStrictEqual(decryptMedicalHistory(rotated), decoded)
              || !isMedicalHistoryEncryptedWithActiveKey(rotated)) {
              throw new Error('An encrypted history value failed versioned-key rotation validation');
            }
            counts.rotationRequired += 1;
          }
        }
        continue;
      }
      if (kind === 'legacy-ciphertext') {
        // Earlier Patient Portal clients encrypted a scalar string. Preserve it
        // unchanged; the compatibility reader remains responsible for decoding it.
        const decoded = decryptMedicalHistory(row.medicalHistory);
        counts.legacyCiphertext += 1;
        if (rotateKeys && !isMedicalHistoryEncryptedWithActiveKey(row.medicalHistory)) {
          const rotated = reencryptMedicalHistory(row.medicalHistory);
          if (!isDeepStrictEqual(decryptMedicalHistory(rotated), decoded)
            || !isMedicalHistoryEncryptedWithActiveKey(rotated)) {
            throw new Error('A legacy history value failed versioned-key rotation validation');
          }
          counts.rotationRequired += 1;
        }
        continue;
      }
      if (!isStructuredMedicalHistoryRoot(row.medicalHistory)) {
        counts.unsupportedRoots += 1;
        continue;
      }
      const encrypted = encryptMedicalHistory(row.medicalHistory);
      if (classifyMedicalHistory(encrypted) !== 'envelope' ||
          !isDeepStrictEqual(decryptMedicalHistory(encrypted), row.medicalHistory)) {
        throw new Error('A history value failed encryption round-trip validation');
      }
      counts.plaintext += 1;
    }
  }
  return counts;
}

async function applyBackfill(batchSize: number, rotateKeys: boolean): Promise<{ updatedHistory: number; updatedIin: number }> {
  let updatedHistory = 0;
  let updatedIin = 0;
  let scanned = 0;
  for await (const rows of batches(batchSize)) {
    for (const row of rows) {
      scanned += 1;
      if (
        rotateKeys
        && row.iin !== null
        && !isFieldEncryptedWithActiveKey(row.iin)
      ) {
        const originalIin = row.iin;
        const originalPlainIin = decryptField(originalIin);
        const encryptedIin = reencryptField(originalIin);
        if (
          encryptedIin === null
          || !isFieldEncryptedWithActiveKey(encryptedIin)
          || decryptField(encryptedIin) !== originalPlainIin
        ) {
          throw new Error('An IIN value failed validation during key rotation');
        }
        const changedIin = await prisma.$executeRaw`
          UPDATE "patients"
          SET "iin" = ${encryptedIin}
          WHERE "id" = ${row.id}
            AND "iin" = ${originalIin}
        `;
        if (changedIin !== 1) {
          throw new Error('Concurrent IIN change detected; no further rows were written. Review and rerun from the start.');
        }
        updatedIin += 1;
      }

      const kind = classifyMedicalHistory(row.medicalHistory);
      if (kind === 'null') continue;

      let encrypted: unknown;
      if (kind === 'plaintext') {
        if (!isStructuredMedicalHistoryRoot(row.medicalHistory)) {
          throw new Error('Unsupported medical-history root detected during write pass; stop and rerun preflight. No patient content or identifiers were logged.');
        }
        encrypted = encryptMedicalHistory(row.medicalHistory);
      } else if (
        rotateKeys
        && (kind === 'envelope' || kind === 'legacy-ciphertext')
        && !isMedicalHistoryEncryptedWithActiveKey(row.medicalHistory)
      ) {
        encrypted = reencryptMedicalHistory(row.medicalHistory);
      } else {
        continue;
      }

      const originalDecoded = decryptMedicalHistory(row.medicalHistory);
      const encryptedDecoded = decryptMedicalHistory(encrypted);
      if (!isDeepStrictEqual(encryptedDecoded, originalDecoded)) {
        throw new Error('A history value failed validation during write pass');
      }
      if (kind === 'plaintext' && classifyMedicalHistory(encrypted) !== 'envelope') {
        throw new Error('A plaintext history value did not produce an encrypted envelope');
      }
      if (rotateKeys && !isMedicalHistoryEncryptedWithActiveKey(encrypted)) {
        throw new Error('A history value was not encrypted with the active versioned key');
      }
      const originalJson = json(row.medicalHistory);
      const encryptedJson = json(encrypted);
      const changed = await prisma.$executeRaw`
        UPDATE "patients"
        SET "medicalHistory" = ${encryptedJson}::jsonb
        WHERE "id" = ${row.id}
          AND "medicalHistory" = ${originalJson}::jsonb
      `;
      if (changed !== 1) {
        throw new Error('Concurrent history change detected; no further rows were written. Review and rerun from the start.');
      }
      updatedHistory += 1;
    }
    console.log('[medical-history-backfill] progress scanned=' + scanned + ' historyEncrypted=' + updatedHistory + ' iinRotated=' + updatedIin);
  }
  return { updatedHistory, updatedIin };
}

async function main(): Promise<void> {
  const options = parseBackfillOptions(process.argv.slice(2), process.env);
  assertKeyAndRoundTrip();
  console.log('[medical-history-backfill] mode=' + (options.apply ? 'APPLY' : 'DRY-RUN') +
    ' batchSize=' + options.batchSize + (options.target ? ' target=' + options.target : '') + (options.rotateKeys ? ' rotateKeys=true' : ''));
  console.log('[medical-history-backfill] full preflight started; no patient content or identifiers are logged');
  const counts = await preflight(options.batchSize, options.rotateKeys);
  console.log('[medical-history-backfill] preflight scanned=' + counts.scanned +
    ' plaintext=' + counts.plaintext + ' envelope=' + counts.envelope +
    ' legacyCiphertext=' + counts.legacyCiphertext + ' null=' + counts.nullValues +
    ' unsupportedRoots=' + counts.unsupportedRoots + ' rotationRequired=' + counts.rotationRequired);
  if (counts.unsupportedRoots > 0) {
    throw new Error('Preflight found unsupported non-object medical-history roots; no rows were written. Review and disposition these values before rerunning.');
  }
  if (!options.apply) {
    console.log('[medical-history-backfill] dry run complete; no rows changed');
    return;
  }
  console.log('[medical-history-backfill] starting write pass after successful preflight');
  const updated = await applyBackfill(options.batchSize, options.rotateKeys);
  console.log('[medical-history-backfill] complete historyUpdated=' + updated.updatedHistory +
    ' iinRotated=' + updated.updatedIin +
    '; rerunning is safe because current-key encrypted values are skipped');
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
  main()
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'unknown error';
      console.error('[medical-history-backfill] ABORTED: ' + message.slice(0, 400));
      process.exitCode = 1;
    })
    .finally(async () => { await prisma.$disconnect().catch(() => {}); });
}
