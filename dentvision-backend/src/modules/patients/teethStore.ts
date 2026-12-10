/**
 * The one place the odontogram is written.
 *
 * A patient's chart lives in two shapes at once: the FDI map inside
 * `Patient.medicalHistory.teeth`, which the CRM reads and writes, and the
 * `Tooth` rows, which the rest of the backend joins against. Both have to move
 * together — a second implementation that updated only one of them would put
 * the same tooth in two states, which is precisely the class of bug this
 * module exists to prevent.
 */

import type { Prisma } from '@prisma/client';
import prisma from '../../lib/prisma.js';
import { decryptMedicalHistory, encryptMedicalHistory } from '../../lib/phi.js';
import { uid } from '../../lib/helpers.js';

export type ToothMap = Record<string, unknown>;

type ToothWriteClient = Pick<Prisma.TransactionClient, 'tooth'>;

async function syncTeethWith(client: ToothWriteClient, patientId: string, teeth: ToothMap): Promise<void> {
  const entries = Object.entries(teeth).filter(([num]) => num.length === 2 && String(Number(num)) === num && isValidFdi(Number(num)));
  // An explicitly empty map means "clear the odontogram". A non-empty map
  // containing only malformed keys is rejected rather than interpreted as a wipe.
  if (Object.keys(teeth).length > 0 && entries.length === 0) return;

  const validNumbers = entries.map(([num]) => Number(num));
  await client.tooth.deleteMany({
    where: {
      patientId,
      ...(validNumbers.length > 0 ? { number: { notIn: validNumbers } } : {}),
    },
  });

  for (const [num, val] of entries) {
    const number = Number(num);
    const entry = val as Record<string, any> | string | null;
    const condition = typeof entry === 'string' ? entry : entry?.status || entry?.condition || 'healthy';
    const diagnosis = typeof entry === 'object' && entry ? entry.diagnosis || null : null;
    let notes: string | null = typeof entry === 'object' && entry ? entry.notes || null : null;
    if (typeof entry === 'object' && entry?.surfaces && typeof entry.surfaces === 'object') {
      notes = JSON.stringify({ surfaces: entry.surfaces, note: typeof notes === 'string' ? notes : null });
    }
    await client.tooth.upsert({
      where: { patientId_number: { patientId, number } },
      create: { id: uid(), patientId, number, condition, diagnosis, notes },
      update: { condition, diagnosis, notes },
    });
  }
}

/** Mirror the FDI map into `Tooth` rows; callers may supply a transaction client. */
export async function syncTeeth(
  patientId: string,
  teeth: ToothMap | undefined,
  client: ToothWriteClient = prisma,
): Promise<void> {
  if (!teeth || typeof teeth !== 'object') return;
  await syncTeethWith(client, patientId, teeth);
}

export interface ToothFinding {
  /** FDI number. */
  tooth: number;
  /** A key from the chart's status vocabulary (caries, filled, crown, …). */
  status: string;
  /** Surfaces the status applies to; empty means the whole tooth. */
  surfaces?: string[];
  note?: string | null;
}

const SURFACE_KEYS = new Set(['M', 'O', 'D', 'B', 'L']);
/** A tooth that is gone cannot keep surface paint from when it was there. */
const WHOLE_TOOTH_ONLY = new Set(['missing', 'extracted', 'implant']);

/**
 * Statuses a surface-level edit may set. Deliberately a subset of the AI
 * tool's whole-chart vocabulary (`CHART_STATUSES` in `ai/os/tools.ts`):
 * a human editing one surface by hand should not be able to set a
 * whole-tooth-only status (`missing`, `crown`, …) through a per-surface
 * route — that would silently blank the other four surfaces via
 * `WHOLE_TOOTH_ONLY` without the caller ever choosing that.
 */
export const SURFACE_EDIT_STATUSES = new Set(['caries', 'filled', 'healthy']);

/**
 * Validates and normalizes findings from an untyped request body before they
 * reach [applyToothFindings]. Anything that does not survive — a bad FDI
 * number, an unknown status, an empty surface list — is dropped rather than
 * written, the same "skip, don't guess" rule `applyToothFindings` itself
 * applies to FDI numbers.
 */
export function normalizeSurfaceFindings(raw: unknown): ToothFinding[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((f) => {
      const entry = f as Record<string, unknown>;
      return {
        tooth: Number(entry?.tooth),
        status: String(entry?.status ?? ''),
        surfaces: Array.isArray(entry?.surfaces) ? entry.surfaces.map(String) : [],
      };
    })
    .filter((f) => isValidFdi(f.tooth) && SURFACE_EDIT_STATUSES.has(f.status) && f.surfaces.length > 0);
}

export function isValidFdi(n: number): boolean {
  const quadrant = Math.floor(n / 10);
  const position = n % 10;
  if (position < 1) return false;
  if (quadrant >= 1 && quadrant <= 4) return position <= 8;
  if (quadrant >= 5 && quadrant <= 8) return position <= 5;
  return false;
}

/**
 * Apply findings onto the patient's existing chart and persist both shapes.
 *
 * Additive: teeth not mentioned are left exactly as they were. Returns the
 * before/after of each tooth it touched, which is what the approval record and
 * the audit trail show — "16: здоров → кариес" is reviewable, a diff-less
 * "chart updated" is not.
 */
export async function applyToothFindings(
  patientId: string,
  clinicId: string,
  findings: ToothFinding[],
): Promise<Array<{ tooth: number; before: string; after: string }>> {
  const patient = await prisma.patient.findFirst({
    where: { id: patientId, clinicId },
    select: { id: true, medicalHistory: true, updatedAt: true },
  });
  if (!patient) throw new Error('PATIENT_NOT_FOUND');

  const decodedHistory = decryptMedicalHistory(patient.medicalHistory);
  const history = (decodedHistory && typeof decodedHistory === 'object' && !Array.isArray(decodedHistory)
    ? { ...(decodedHistory as Record<string, unknown>) }
    : {}) as Record<string, unknown>;
  const teeth: ToothMap =
    history.teeth && typeof history.teeth === 'object' ? { ...(history.teeth as ToothMap) } : {};

  const changes: Array<{ tooth: number; before: string; after: string }> = [];

  for (const finding of findings) {
    if (!isValidFdi(Number(finding.tooth))) continue;
    const key = String(finding.tooth);
    const current = teeth[key];
    const currentObj = (typeof current === 'object' && current ? current : {}) as Record<string, any>;
    const before = typeof current === 'string' ? current : currentObj.status || 'healthy';

    const surfaces = (finding.surfaces || []).filter((s) => SURFACE_KEYS.has(s));
    const keepSurfaces = WHOLE_TOOTH_ONLY.has(finding.status)
      ? {}
      : {
          ...(typeof currentObj.surfaces === 'object' ? currentObj.surfaces : {}),
          ...Object.fromEntries(surfaces.map((s) => [s, finding.status])),
        };

    teeth[key] = {
      ...currentObj,
      status: finding.status,
      surfaces: keepSurfaces,
      ...(finding.note ? { notes: finding.note } : {}),
    };
    changes.push({ tooth: Number(finding.tooth), before, after: finding.status });
  }

  if (changes.length === 0) return changes;

  history.teeth = teeth;
  await prisma.$transaction(async (tx) => {
    const updated = await tx.patient.updateMany({
      where: { id: patientId, clinicId, updatedAt: patient.updatedAt },
      data: { medicalHistory: encryptMedicalHistory(history) as any },
    });
    if (updated.count !== 1) throw new Error('PATIENT_HISTORY_CONFLICT');
    await syncTeeth(patientId, teeth, tx);
  });

  return changes;
}
