export type ToothAuditField = 'status' | 'surfaces' | 'diagnosis' | 'note'

export interface ToothAuditSnapshot {
  status: string | null
  surfaces: Record<string, string>
  hasDiagnosis: boolean
  hasNote: boolean
}

export interface ToothAuditChange {
  tooth: number
  changedFields: ToothAuditField[]
  before: ToothAuditSnapshot | null
  after: ToothAuditSnapshot | null
}

function isValidFdi(number: number): boolean {
  const quadrant = Math.floor(number / 10)
  const position = number % 10
  if (!Number.isInteger(number) || position < 1) return false
  if (quadrant >= 1 && quadrant <= 4) return position <= 8
  if (quadrant >= 5 && quadrant <= 8) return position <= 5
  return false
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function snapshot(value: unknown): { visible: ToothAuditSnapshot; diagnosis: string; note: string } | null {
  if (value === undefined || value === null) return null
  const entry = asRecord(value)
  const status = typeof value === 'string'
    ? value
    : typeof entry?.status === 'string'
      ? entry.status
      : typeof entry?.condition === 'string'
        ? entry.condition
        : null
  const rawSurfaces = asRecord(entry?.surfaces)
  const surfaces = Object.fromEntries(
    Object.entries(rawSurfaces || {})
      .filter(([, v]) => typeof v === 'string')
      .sort(([a], [b]) => a.localeCompare(b)) as Array<[string, string]>,
  )
  const diagnosis = typeof entry?.diagnosis === 'string' ? entry.diagnosis : ''
  const note = typeof entry?.notes === 'string' ? entry.notes : ''
  return {
    visible: { status, surfaces, hasDiagnosis: Boolean(diagnosis), hasNote: Boolean(note) },
    diagnosis,
    note,
  }
}

/**
 * Return true when this request explicitly replaces or clears the tooth map.
 * The API accepts both the canonical top-level "teeth" field and nested
 * medicalHistory.teeth payloads from older integrations.
 */
export function hasToothMapUpdate(body: Record<string, unknown>): boolean {
  if (body.teeth !== undefined) return true
  if (body.medicalHistory === null) return true
  const history = asRecord(body.medicalHistory)
  return Boolean(history && Object.prototype.hasOwnProperty.call(history, 'teeth'))
}

/**
 * Extract the merged canonical tooth map for relational-table synchronization.
 * An explicit clear becomes {}, an omitted update stays undefined, and malformed
 * scalar/array payloads are rejected by returning undefined rather than wiping rows.
 */
export function getToothMapForSync(
  body: Record<string, unknown>,
  mergedHistory: unknown,
): Record<string, unknown> | undefined {
  if (!hasToothMapUpdate(body)) return undefined
  const history = asRecord(mergedHistory)
  if (!history || history.teeth === undefined || history.teeth === null) return {}
  return asRecord(history.teeth) || undefined
}

/** Reject the entire map when any key is not a valid two-digit FDI tooth number. */
export function hasOnlyValidFdiToothKeys(teeth: Record<string, unknown>): boolean {
  return Object.keys(teeth).every((key) =>
    key.length === 2 && String(Number(key)) === key && isValidFdi(Number(key)),
  )
}

/** Build a privacy-conscious before/after diff for the immutable patient audit log. */
export function diffToothMaps(beforeMap: unknown, afterMap: unknown): ToothAuditChange[] {
  const before = asRecord(beforeMap) || {}
  const after = asRecord(afterMap) || {}
  const numbers = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => key.length === 2 && String(Number(key)) === key && isValidFdi(Number(key)))
    .sort((a, b) => Number(a) - Number(b))

  const changes: ToothAuditChange[] = []
  for (const key of numbers) {
    const prev = snapshot(before[key])
    const next = snapshot(after[key])
    const changedFields: ToothAuditField[] = []
    if (prev?.visible.status !== next?.visible.status) changedFields.push('status')
    if (JSON.stringify(prev?.visible.surfaces ?? null) !== JSON.stringify(next?.visible.surfaces ?? null)) changedFields.push('surfaces')
    if (prev?.diagnosis !== next?.diagnosis) changedFields.push('diagnosis')
    if (prev?.note !== next?.note) changedFields.push('note')
    if (changedFields.length) {
      changes.push({ tooth: Number(key), changedFields, before: prev?.visible ?? null, after: next?.visible ?? null })
    }
  }
  return changes
}
