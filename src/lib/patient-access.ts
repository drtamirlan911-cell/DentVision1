const ROLES_WITHOUT_CLINICAL_CHART = new Set([
  'ASSISTANT', 'MANAGER', 'LAB', 'CASHIER', 'SUPPORT', 'STUDENT', 'PATIENT', 'RECEPTION', 'RECEPTIONIST',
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


const PATIENT_BILLING_READ_PERMISSIONS = ['billing.read', 'billing.write', 'billing.manage', 'billing.delete'] as const
const PATIENT_BILLING_FALLBACK_ROLES = new Set([
  'OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'SUPERADMIN', 'CASHIER',
])

/** Billing access is independent of clinical-chart access (cashiers need both patient and payment context). */
export function canReadPatientBilling(
  permissions: readonly string[],
  role: string | null | undefined,
  permissionsLoaded: boolean,
): boolean {
  if (permissions.includes('*') || permissions.some((permission) => PATIENT_BILLING_READ_PERMISSIONS.includes(permission as typeof PATIENT_BILLING_READ_PERMISSIONS[number]))) {
    return true
  }
  return !permissionsLoaded && PATIENT_BILLING_FALLBACK_ROLES.has(String(role || '').toUpperCase())
}
