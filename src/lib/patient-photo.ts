import { archTeeth } from '@/lib/odontogram'

const VALID_FDI_TEETH = new Set<number>([
  ...archTeeth('permanent', true),
  ...archTeeth('permanent', false),
  ...archTeeth('primary', true),
  ...archTeeth('primary', false),
])

/** Accept only an actual FDI permanent or primary tooth number. */
export function parsePatientPhotoToothNumber(value: unknown): number | null {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== '' && String(Number(value.trim())) === value.trim()
      ? Number(value.trim())
      : Number.NaN
  return Number.isInteger(parsed) && VALID_FDI_TEETH.has(parsed) ? parsed : null
}

/** Read a tooth association from a patient-image metadata object. */
export function getPatientPhotoToothNumber(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  return parsePatientPhotoToothNumber((metadata as Record<string, unknown>).toothNumber)
}
