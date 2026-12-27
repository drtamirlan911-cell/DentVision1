/**
 * A patient must be a verified adult before their clinical data or images are
 * sent to an AI provider. Missing/invalid DOB is not interpreted as adulthood.
 */
export function isAdultPatient(birthDate: Date | string | null | undefined, asOf = new Date()): boolean {
  if (!birthDate) return false;
  const born = birthDate instanceof Date ? birthDate : new Date(birthDate);
  if (!Number.isFinite(born.getTime()) || !Number.isFinite(asOf.getTime())) return false;
  const bornDay = Date.UTC(born.getUTCFullYear(), born.getUTCMonth(), born.getUTCDate());
  const adultCutoff = Date.UTC(asOf.getUTCFullYear() - 18, asOf.getUTCMonth(), asOf.getUTCDate());
  return bornDay <= adultCutoff;
}
