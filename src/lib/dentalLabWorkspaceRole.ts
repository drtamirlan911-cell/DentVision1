export interface DentalLabRoleCapabilities {
  canManageQc: boolean
  canPerformQc: boolean
  canManageShipping: boolean
  canReadFinance: boolean
  canManageFinance: boolean
  canManageServices: boolean
  canReadMaterials: boolean
  canReadProduction: boolean
  canConsumeMaterials: boolean
  canReadOrders: boolean
}

function roleTokens(value: unknown): string[] {
  return String(value || '')
    .toLowerCase()
    .split(/[\s,]+/)
    .map((role) => role.trim())
    .filter(Boolean)
}

/** Matches a canonical partner role and its legacy short role equivalent. */
export function hasDentalLabRole(role: unknown, ...expectedRoles: string[]): boolean {
  const roles = roleTokens(role)
  return roles.some((value) => expectedRoles.some((expected) =>
    value === expected || value.endsWith(`_${expected}`) || value.endsWith(`.${expected}`),
  ))
}

/** Organization-wide resources are not implied by the branch-scoped dental_lab_manager role. */
function hasDentalLabOrganizationScope(role: unknown): boolean {
  return roleTokens(role).some((rawToken) => {
    // IAM has emitted both dotted and underscored vertical role keys.
    const token = rawToken.replace(/^dental_lab\./, 'dental_lab_')
    return [
      'owner', 'org_owner', 'admin', 'org_admin', 'director',
      'lab_manager', 'dental_lab_owner', 'dental_lab_admin',
    ].includes(token)
  })
}

/**
 * Keep sidebar visibility and the dental-lab workspace tabs on the same
 * role contract. The backend remains authoritative for every action.
 */
export function resolveDentalLabRoleCapabilities(role: unknown): DentalLabRoleCapabilities {
  const canManageQc = hasDentalLabRole(role, 'owner', 'admin', 'manager', 'director', 'lab_manager')
  const canPerformQc = canManageQc || hasDentalLabRole(role, 'qc_specialist')
  const canManageShipping = canManageQc || hasDentalLabRole(role, 'courier', 'logistics', 'delivery_operator', 'dispatcher')
  const organizationWide = hasDentalLabOrganizationScope(role)
  const canManageServices = organizationWide
  const canReadFinance = organizationWide || hasDentalLabRole(role, 'lab_finance', 'finance', 'accountant')
  const canManageFinance = hasDentalLabRole(role, 'owner', 'director')
    || roleTokens(role).includes('lab_manager')
    || hasDentalLabRole(role, 'lab_finance', 'finance', 'accountant')
  const canReadProduction = canManageQc || hasDentalLabRole(
    role,
    'lab_coordinator',
    'coordinator',
    'qc_specialist',
    'technician',
    'dental_technician',
    'lab_technician',
    'cad_designer',
    'ceramist',
    'orthodontic_technician',
  )
  const canReadMaterials = canManageServices || hasDentalLabRole(
    role, 'technician', 'dental_technician', 'lab_technician', 'cad_designer',
    'ceramist', 'orthodontic_technician', 'qc_specialist',
  )
  const canConsumeMaterials = canManageServices || hasDentalLabRole(
    role,
    'technician',
    'dental_technician',
    'lab_technician',
    'cad_designer',
    'ceramist',
    'orthodontic_technician',
  )

  return {
    canManageQc,
    canPerformQc,
    canManageShipping,
    canReadFinance,
    canManageFinance,
    canManageServices,
    canReadMaterials,
    canReadProduction,
    canConsumeMaterials,
    canReadOrders: canReadProduction || canManageShipping,
  }
}


/**
 * The active IAM workspace is authoritative. A legacy dashboard role is a
 * compatibility fallback only and must never widen the selected membership.
 */
export function resolveDentalLabWorkspaceRole(activeRole: unknown, compatibilityRole: unknown): string {
  const selected = String(activeRole ?? '').trim();
  const fallback = String(compatibilityRole ?? '').trim();
  return (selected || fallback).toLowerCase();
}

/** Keep direct URLs and workspace navigation under the same dental-lab role contract. */
export function getDentalLabAvailableTabs(role: unknown): string[] {
  const access = resolveDentalLabRoleCapabilities(role);
  return [
    ...(access.canReadProduction ? ['board', 'priority'] : []),
    ...(access.canManageServices ? ['services'] : []),
    ...(access.canReadMaterials ? ['materials'] : []),
    ...(access.canReadOrders ? ['direct_orders'] : []),
    ...(access.canPerformQc ? ['quality'] : []),
    ...(access.canManageQc ? ['team', 'inquiries'] : []),
    ...(access.canManageShipping ? ['shipping'] : []),
    ...(access.canReadFinance ? ['finance'] : []),
  ];
}

/** Use the active dental-lab membership to name the person behind the current workflow. */
export function resolveDentalLabRoleLabel(role: unknown): string {
  if (hasDentalLabRole(role, 'owner')) return 'Владелец зуботехнической лаборатории'
  if (hasDentalLabRole(role, 'director')) return 'Директор зуботехнической лаборатории'
  if (hasDentalLabRole(role, 'admin')) return 'Администратор зуботехнической лаборатории'
  if (hasDentalLabRole(role, 'manager', 'lab_manager')) return 'Управляющий зуботехнической лабораторией'
  if (hasDentalLabRole(role, 'qc_specialist')) return 'Специалист контроля качества'
  if (hasDentalLabRole(role, 'lab_finance', 'finance', 'accountant')) return 'Финансовый специалист лаборатории'
  if (hasDentalLabRole(role, 'courier', 'logistics', 'delivery_operator', 'dispatcher')) return 'Сотрудник доставки'
  if (hasDentalLabRole(role, 'cad_designer')) return 'CAD-дизайнер'
  if (hasDentalLabRole(role, 'ceramist')) return 'Керамист'
  if (hasDentalLabRole(role, 'orthodontic_technician')) return 'Ортодонтический техник'
  if (hasDentalLabRole(role, 'dental_technician', 'technician', 'lab_technician')) return 'Зубной техник'
  if (hasDentalLabRole(role, 'lab_coordinator', 'coordinator')) return 'Координатор зуботехнической лаборатории'
  return 'Сотрудник зуботехнической лаборатории'
}


/** Production dashboard data is not a prerequisite for a billing-only workspace. */
export function shouldLoadDentalLabProductionDashboard(role: unknown): boolean {
  const access = resolveDentalLabRoleCapabilities(role)
  return access.canReadProduction || access.canPerformQc || access.canManageShipping
}
