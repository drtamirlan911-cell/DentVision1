const ROLES_WITHOUT_CLINICAL_CHART = new Set([
  'ASSISTANT', 'MANAGER', 'LAB', 'SUPPORT', 'STUDENT', 'PATIENT', 'RECEPTION', 'RECEPTIONIST',
])
const CLINICAL_CHART_FALLBACK_ROLES = new Set(['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'SUPERADMIN'])
function hasPatientRead(permissions: readonly string[]): boolean {
  return permissions.includes('*') || permissions.includes('patient.read') || permissions.includes('patients.read')
}
/** Mirrors backend requireClinicalChartRead: directory-read alone is not clinical-chart access. */
export function canReadClinicalPatientChart(
  permissions: readonly string[], role: string | null | undefined, permissionsLoaded: boolean,
): boolean {
  const normalizedRole = String(role || '').toUpperCase()
  if (ROLES_WITHOUT_CLINICAL_CHART.has(normalizedRole)) return false
  if (permissions.includes('*')) return true
  if (permissionsLoaded) return hasPatientRead(permissions) && permissions.includes('medical.read')
  return CLINICAL_CHART_FALLBACK_ROLES.has(normalizedRole)
}
