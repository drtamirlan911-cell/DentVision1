export type SelfServiceOrganizationType = 'clinic' | 'dental_lab' | 'medical_lab' | 'diagnostic_center' | 'supplier' | 'academy' | 'employer'

const ORGANIZATION_TYPE_BY_ROLE: Readonly<Record<string, SelfServiceOrganizationType>> = {
  owner: 'clinic',
  lab: 'dental_lab',
  dental_lab: 'dental_lab',
  medical_lab: 'medical_lab',
  diagnostic_center: 'diagnostic_center',
  supplier: 'supplier',
  academy: 'academy',
  employer: 'employer',
}

const ORGANIZATION_HOME_BY_TYPE: Readonly<Record<SelfServiceOrganizationType, string>> = {
  clinic: '/crm/schedule',
  dental_lab: '/diagnostics/lab?workspace=dental-lab',
  medical_lab: '/diagnostics/lab?workspace=medical-lab',
  diagnostic_center: '/diagnostics/center',
  supplier: '/supplier',
  academy: '/academy/workspace',
  employer: '/employer',
}

export function resolveRegistrationOrganizationType(role: string | null | undefined): SelfServiceOrganizationType | null {
  const key = String(role || '').trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(ORGANIZATION_TYPE_BY_ROLE, key)
    ? ORGANIZATION_TYPE_BY_ROLE[key]
    : null
}

export function getRegistrationOrganizationHome(type: SelfServiceOrganizationType): string {
  return ORGANIZATION_HOME_BY_TYPE[type]
}
