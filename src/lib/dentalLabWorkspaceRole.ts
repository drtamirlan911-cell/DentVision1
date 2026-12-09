export interface DentalLabRoleCapabilities {
  canManageQc: boolean
  canPerformQc: boolean
  canManageShipping: boolean
  canManageFinance: boolean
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

/**
 * Keep sidebar visibility and the dental-lab workspace tabs on the same
 * role contract. The backend remains authoritative for every action.
 */
export function resolveDentalLabRoleCapabilities(role: unknown): DentalLabRoleCapabilities {
  const canManageQc = hasDentalLabRole(role, 'owner', 'admin', 'manager', 'director', 'lab_manager')
  const canPerformQc = canManageQc || hasDentalLabRole(role, 'qc_specialist')
  const canManageShipping = canManageQc || hasDentalLabRole(role, 'courier', 'logistics', 'delivery_operator', 'dispatcher')
  const canManageFinance = canManageQc || hasDentalLabRole(role, 'lab_finance', 'finance', 'accountant')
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
  const canConsumeMaterials = canManageQc || hasDentalLabRole(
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
    canManageFinance,
    canReadProduction,
    canConsumeMaterials,
    canReadOrders: canReadProduction || canManageShipping,
  }
}


/** Use the active dental-lab membership to name the person behind the current workflow. */
export function resolveDentalLabRoleLabel(role: unknown): string {
  if (hasDentalLabRole(role, 'owner')) return 'Владелец зуботехнической лаборатории';
  if (hasDentalLabRole(role, 'director')) return 'Директор зуботехнической лаборатории';
  if (hasDentalLabRole(role, 'admin')) return 'Администратор зуботехнической лаборатории';
  if (hasDentalLabRole(role, 'manager', 'lab_manager')) return 'Управляющий зуботехнической лабораторией';
  if (hasDentalLabRole(role, 'qc_specialist')) return 'Специалист контроля качества';
  if (hasDentalLabRole(role, 'lab_finance', 'finance', 'accountant')) return 'Финансовый специалист лаборатории';
  if (hasDentalLabRole(role, 'courier', 'logistics', 'delivery_operator', 'dispatcher')) return 'Сотрудник доставки';
  if (hasDentalLabRole(role, 'cad_designer')) return 'CAD-дизайнер';
  if (hasDentalLabRole(role, 'ceramist')) return 'Керамист';
  if (hasDentalLabRole(role, 'orthodontic_technician')) return 'Ортодонтический техник';
  if (hasDentalLabRole(role, 'dental_technician', 'technician', 'lab_technician')) return 'Зубной техник';
  if (hasDentalLabRole(role, 'lab_coordinator', 'coordinator')) return 'Координатор зуботехнической лаборатории';
  return 'Сотрудник зуботехнической лаборатории';
}


/** Production dashboard data is not a prerequisite for a billing-only workspace. */
export function shouldLoadDentalLabProductionDashboard(role: unknown): boolean {
  const access = resolveDentalLabRoleCapabilities(role);
  return access.canReadProduction || access.canPerformQc || access.canManageShipping;
}
