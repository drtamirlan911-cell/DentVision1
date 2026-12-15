import { resolveLaboratoryWorkspaceKind } from './laboratoryWorkspace'
import { resolveDentalLabRoleCapabilities } from './dentalLabWorkspaceRole'

export interface WorkspaceHomeSource {
  scopeType?: string | null
  organizationType?: string | null
  roleKey?: string | null
  role?: string | null
  hasClinic?: boolean
}

export interface WorkspaceHomeTarget {
  scopeType: string
  path: string
  label: string
}

export interface WorkspaceNavigationItem {
  id: string
  label: string
  path: string
  page: string
}

export interface WorkspaceNavigationGroup {
  id: string
  label: string
  items: WorkspaceNavigationItem[]
}

const group = (id: string, label: string, items: WorkspaceNavigationItem[]): WorkspaceNavigationGroup => ({
  id,
  label,
  items,
})

const item = (id: string, label: string, path: string, page: string): WorkspaceNavigationItem => ({
  id,
  label,
  path,
  page,
})

const roleTokens = (role: string) => role
  .split(/[\s,]+/)
  .map((token) => token.trim().toLowerCase())
  // Diagnostic-center memberships use both diagnostic_owner and diagnostic.owner.
  // Normalize only this scoped namespace; clinic/employer role keys keep their own conventions.
  .map((token) => token.replace(/^diagnostic\./, 'diagnostic_'))
  .filter(Boolean)

export function isCandidatePersonalRole(roleKey: string | null | undefined): boolean {
  return roleTokens(String(roleKey || '')).some((token) =>
    ['student', 'job_seeker', 'job-seeker', 'jobseeker'].includes(token),
  )
}

/** The Academy owner workspace is backed by ownerId checks on every managed route. */
export function isAcademyOwnerRole(roleKey?: string | null): boolean {
  return roleTokens(String(roleKey || '')).some((token) =>
    token === 'owner'
    || token === 'org_owner'
    || token === 'academy_owner'
    || token.endsWith('.owner'),
  )
}

/** Human-readable organization type for the selected workspace, including the two laboratory verticals. */
export function getWorkspaceTypeLabel(scopeType?: string | null, roleKey?: string | null): string {
  const scope = String(scopeType || '').trim().toUpperCase();
  switch (scope) {
    case 'CLINIC': return 'Стоматологическая клиника';
    case 'DIAGNOSTIC_CENTER': return 'Диагностический центр';
    case 'LABORATORY': {
      const roles = roleTokens(String(roleKey || ''));
      const medical = roles.some((token) => token.startsWith('medical_lab_'));
      const dental = roles.some((token) =>
        token.startsWith('dental_lab_')
        || [
          'dental_technician', 'cad_designer', 'ceramist',
          'orthodontic_technician', 'qc_specialist', 'lab_coordinator', 'lab_finance',
        ].includes(token),
      );
      // A generic owner/manager membership does not identify which laboratory
      // vertical is active. Never guess a dental lab from the legacy LAB scope.
      if (medical && !dental) return 'Медицинская лаборатория';
      if (dental && !medical) return 'Зуботехническая лаборатория';
      return 'Лаборатория';
    }
    case 'MEDICAL_LAB':
    case 'MEDICAL_LABORATORY': return 'Медицинская лаборатория';
    case 'DENTAL_LAB':
    case 'DENTAL_LABORATORY': return 'Зуботехническая лаборатория';
    case 'SUPPLIER':
    case 'SUPPLIER_COMPANY': return 'Поставщик';
    case 'LECTURER': return 'Преподаватель';
    case 'ACADEMY': return 'Академия';
    case 'EMPLOYER': return 'Работодатель';
    case 'PARTNER': return 'Партнёрская организация';
    default: return 'Рабочее пространство';
  }
}

/**
 * Stable return route for the currently authenticated workspace.
 * The source is the selected IAM context; this helper never selects a
 * membership or organization on behalf of the user.
 */
/**
 * The legacy diagnostics settings page edits clinic-owned defaults only.
 * Partner workspaces must return to their own canonical workspace instead of
 * rendering a clinic-context dead end on a direct/deep link.
 */
export function getDiagnosticsSettingsRedirect(source: WorkspaceHomeSource): string | null {
  const scopeType = String(source.scopeType || source.organizationType || '').trim().toUpperCase()
  const partnerScopes = new Set([
    'DIAGNOSTIC_CENTER',
    'LABORATORY',
    'MEDICAL_LAB',
    'MEDICAL_LABORATORY',
    'DENTAL_LAB',
    'DENTAL_LABORATORY',
  ])
  if (!partnerScopes.has(scopeType)) return null
  return getWorkspaceHomeTarget(source)?.path || '/diagnostics/workspace'
}

export function getWorkspaceHomeTarget(source: WorkspaceHomeSource): WorkspaceHomeTarget | null {
  const roleKey = String(source.roleKey || source.role || '').trim().toLowerCase()
  const tokens = roleTokens(roleKey)
  const rawScope = String(source.scopeType || source.organizationType || '').trim().toUpperCase()

  const isDentalLabRole = tokens.some((token) =>
    token.startsWith('dental_lab_') || token.startsWith('dental_lab.')
    || ['dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician', 'qc_specialist', 'lab_coordinator'].includes(token),
  )
  const isMedicalLabRole = tokens.some((token) => token.startsWith('medical_lab_') || token.startsWith('medical_lab.'))
  const resolvedLabKind = rawScope === 'LABORATORY'
    ? resolveLaboratoryWorkspaceKind({ roleKey, organizationType: 'LABORATORY' })
    : null

  if (
    rawScope === 'MEDICAL_LAB'
    || rawScope === 'MEDICAL_LABORATORY'
    || resolvedLabKind === 'medical'
    || (rawScope !== 'LABORATORY' && isMedicalLabRole)
  ) {
    const financeOnlyRole = tokens.some((token) => token.includes('finance') || token === 'accountant' || token.endsWith('.accountant'))
      && !tokens.some((token) => /(?:^|[_.])(owner|admin|manager|director|reception|technician|validator|doctor|quality)$/.test(token))
    return {
      scopeType: 'LABORATORY',
      path: financeOnlyRole ? '/diagnostics/lab?workspace=medical-lab&tab=finance' : '/diagnostics/lab?workspace=medical-lab',
      label: 'Кабинет медицинской лаборатории',
    }
  }
  if (
    rawScope === 'DENTAL_LAB'
    || rawScope === 'DENTAL_LABORATORY'
    || resolvedLabKind === 'dental'
    || (rawScope !== 'LABORATORY' && isDentalLabRole)
  ) {
    const workPath = tokens.some((token) => token.includes('finance') || token === 'accountant')
      ? '/diagnostics/lab?workspace=dental-lab&tab=finance'
      : tokens.some((token) => token === 'qc_specialist' || token.endsWith('_quality') || token.endsWith('.quality') || token.endsWith('.qc_specialist'))
        ? '/diagnostics/lab?workspace=dental-lab&tab=quality'
        : tokens.some((token) => ['courier', 'logistics', 'delivery_operator', 'dispatcher'].some((role) => token === role || token.endsWith(`.${role}`)))
          ? '/diagnostics/lab?workspace=dental-lab&tab=shipping'
          : tokens.some((token) => ['technician', 'dental_technician', 'lab_technician', 'cad_designer', 'ceramist', 'orthodontic_technician', 'lab_coordinator'].some((role) => token === role || token.endsWith(`.${role}`)))
            ? '/diagnostics/lab?workspace=dental-lab&tab=priority'
            : '/diagnostics/lab?workspace=dental-lab'
    return { scopeType: 'DENTAL_LAB', path: workPath, label: 'Кабинет зуботехнической лаборатории' }
  }

  const scopeType = rawScope || (
    tokens.some((token) => token.startsWith('employer_') || token === 'employer') ? 'EMPLOYER'
      : tokens.some((token) => token.startsWith('diagnostic_') || ['radiologist', 'radiology_technician'].includes(token)) ? 'DIAGNOSTIC_CENTER'
        : tokens.some((token) => token === 'supplier' || token.startsWith('supplier_')) ? 'SUPPLIER'
          : tokens.some((token) => token.startsWith('lecturer')) ? 'LECTURER'
            : tokens.some((token) => token.startsWith('academy_')) ? 'ACADEMY'
              : tokens.some((token) => ['owner', 'org_owner', 'director', 'doctor', 'admin', 'org_admin', 'assistant', 'nurse', 'reception', 'receptionist', 'cashier', 'accountant'].includes(token)) ? (source.hasClinic ? 'CLINIC' : '')
                : ''
  )

  switch (scopeType) {
    case 'CLINIC': {
      const clinicRoles = new Set(tokens.map((token) => token.split('.').pop() || token))
      const financeOnly = isClinicFinanceOnlyRole(roleKey)
      const homePath = financeOnly && clinicRoles.has('accountant')
        ? '/crm/finance'
        : financeOnly
          ? '/crm/cashier'
          : '/crm/schedule'
      return { scopeType, path: homePath, label: 'Рабочее место клиники' }
    }
    case 'DIAGNOSTIC_CENTER': {
      const cashierRole = tokens.some((token) =>
        token === 'cashier' || token.endsWith('_cashier'),
      )
      const managementRole = tokens.some((token) =>
        ['owner', 'org_owner', 'admin', 'org_admin', 'manager', 'director', 'diagnostic_owner', 'diagnostic_admin', 'diagnostic_manager'].includes(token),
      )
      const nonFinancialWorkRole = tokens.some((token) =>
        token.includes('radiologist') || token.includes('radiology_technician')
        || token.includes('operator') || token.includes('reception') || token.includes('quality'),
      )
      const genericCashDeskRole = tokens.length > 0 && tokens.every((token) => token === 'cashier')
      const financeOnlyRole = !genericCashDeskRole && (
        cashierRole || tokens.some((token) => token.includes('finance') || token === 'accountant')
      ) && !managementRole && !nonFinancialWorkRole
      const qualityRole = tokens.some((token) => token.includes('quality'))
      const radiologyRole = tokens.some((token) => token.includes('radiologist') || token.includes('radiology_technician'))
      return {
        scopeType,
        path: financeOnlyRole
          ? '/diagnostics/center?tab=finance'
          : cashierRole
            ? '/diagnostics/center?tab=cashier'
          : qualityRole
            ? '/diagnostics/results'
            : radiologyRole
              ? '/diagnostics/center?tab=worklist'
              : '/diagnostics/center?tab=worklist',
        label: 'Кабинет диагностического центра',
      }
    }
    case 'LABORATORY': {
      const kind = resolveLaboratoryWorkspaceKind({ roleKey, organizationType: 'LABORATORY' })
      if (kind === 'medical') {
        return { scopeType, path: '/diagnostics/lab?workspace=medical-lab', label: 'Кабинет медицинской лаборатории' }
      }
      if (kind === 'dental') {
        return { scopeType, path: '/diagnostics/lab?workspace=dental-lab', label: 'Кабинет зуботехнической лаборатории' }
      }
      // Keep ambiguous legacy memberships reachable, but route them only to
      // the explicit profile-resolution screen. Never choose medical or dental.
      return { scopeType, path: '/diagnostics/lab', label: 'Уточнить профиль лаборатории' }
    }
    case 'SUPPLIER':
    case 'SUPPLIER_COMPANY':
      return { scopeType: 'SUPPLIER', path: '/supplier', label: 'Кабинет поставщика' }
    case 'LECTURER':
      return { scopeType, path: '/school/workspace?tab=courses', label: 'Кабинет преподавателя' }
    case 'ACADEMY':
      return isAcademyOwnerRole(roleKey)
        ? { scopeType, path: '/academy/workspace?tab=courses', label: 'Кабинет академии' }
        : null
    case 'EMPLOYER':
      return { scopeType, path: '/employer', label: 'Кабинет работодателя' }
    case 'PARTNER':
      return { scopeType, path: '/shop', label: 'Кабинет партнёра' }
    default:
      return null
  }
}

/**
 * Operational navigation for each first-class organization workspace.
 * Every destination is an existing route or an already-supported URL-backed
 * tab in the owning workspace. The sidebar still applies IAM page visibility.
 */
export function getWorkspaceNavigationGroups(scopeType?: string | null, roleKey?: string | null): WorkspaceNavigationGroup[] {
  const scope = String(scopeType || '').trim().toUpperCase()
  const role = String(roleKey || '').trim().toLowerCase()
  const tokens = roleTokens(role)

  if (scope === 'CLINIC') {
    // Role keys arrive in both canonical and legacy dotted forms
    // (for example, clinic.doctor and doctor). Normalize only for menu
    // grouping; IAM page checks below remain the authorization boundary.
    const roles = new Set(tokens.map((token) => token.split('.').pop() || token))
    const has = (...keys: string[]) => keys.some((key) => roles.has(key))
    const management = has('owner', 'org_owner', 'director', 'admin', 'org_admin', 'manager')
    const clinicAdministrators = has('owner', 'org_owner', 'director', 'admin', 'org_admin')
    const doctor = has('doctor')
    const assistant = has('assistant', 'nurse')
    const frontDesk = has('reception', 'receptionist')
    const laboratory = has('lab')
    const finance = has('cashier', 'accountant', 'finance')
    const financeOnly = finance && !management && !doctor && !assistant && !frontDesk && !laboratory
    const groups: WorkspaceNavigationGroup[] = []

    if (!financeOnly) {
      groups.push(group('clinic-day', 'Рабочий день', [
        item('schedule', 'Расписание приёма', '/crm/schedule', 'schedule'),
        item('patients', 'Пациенты', '/crm/patients', 'patients'),
        ...(has('owner', 'org_owner', 'director', 'admin', 'org_admin', 'doctor', 'assistant', 'nurse')
          ? [item('visits', 'Приёмы и посещения', '/crm/visits', 'visits')]
          : []),
        ...(has('owner', 'org_owner', 'director', 'admin', 'org_admin', 'doctor', 'assistant', 'nurse', 'reception', 'receptionist')
          ? [item('reminders', 'Напоминания пациентам', '/crm/reminders', 'reminders')]
          : []),
        ...(frontDesk && !management && !has('accountant')
          ? [item('pricelist', 'Прайс и услуги', '/crm/pricelist', 'pricelist')]
          : []),
      ]))
    }

    if (doctor || management) {
      groups.push(group('clinic-care', 'Клиническая работа', [
        item('medical-card', 'Медицинские карты', '/crm/medical-card', 'medical-card'),
        item('dental-chart', 'Зубная карта', '/crm/dental-chart', 'dental-chart'),
        item('treatment-plans', 'Планы лечения', '/crm/treatment-plans', 'treatment-plans'),
        item('documents', 'Медицинские документы', '/crm/documents', 'documents'),
        item('icd10', 'МКБ-10', '/crm/icd10', 'icd10'),
      ]))
    }

    // Doctors, assistants and clinic administrators can create or follow
    // laboratory orders in the clinic workflow; the page guard still filters
    // roles that do not hold the lab page permission.
    if (laboratory || doctor || assistant || clinicAdministrators) {
      groups.push(group('clinic-lab', 'Лабораторная работа', [
        item('lab', 'Заказы лаборатории', '/crm/lab', 'lab'),
      ]))
    }

    if (assistant || frontDesk) {
      const supportItems = [
        ...(assistant ? [item('documents', 'Документы пациента', '/crm/documents', 'documents')] : []),
        ...(assistant ? [
          item('diagnostics-results', 'Результаты диагностики', '/diagnostics/results', 'diagnostics-results'),
        ] : []),
        ...(has('receptionist') || assistant ? [
          item('diagnostics-referrals', 'Направления на диагностику', '/diagnostics/referrals', 'diagnostics-referrals'),
        ] : []),
      ]
      groups.push(group('clinic-support', 'Подготовка и сопровождение', supportItems))
    }

    const canReferDiagnostics = has(
      'owner', 'org_owner', 'director', 'admin', 'org_admin',
      'doctor', 'assistant', 'nurse', 'receptionist',
    )
    if (canReferDiagnostics && !assistant && !frontDesk) {
      groups.push(group('clinic-diagnostics', 'Диагностика', [
        item('diagnostics-referrals', 'Направления на диагностику', '/diagnostics/referrals', 'diagnostics-referrals'),
        item('diagnostics-results', 'Результаты диагностики', '/diagnostics/results', 'diagnostics-results'),
      ]))
    }

    if (clinicAdministrators) {
      groups.push(group('clinic-management', 'Управление клиникой', [
        item('staff', 'Сотрудники', '/crm/staff', 'staff'),
        item('inventory', 'Склад и материалы', '/crm/inventory', 'inventory'),
        ...(!has('accountant') ? [item('pricelist', 'Прайс и услуги', '/crm/pricelist', 'pricelist')] : []),
        item('clinic-settings', 'Настройки клиники', '/crm/clinic-settings', 'clinic-settings'),
        ...(!has('accountant') ? [item('analytics', 'Аналитика клиники', '/analytics', 'analytics')] : []),
        item('patient-inbox', 'Диалоги с пациентами', '/crm/patient-inbox', 'patient-inbox'),
        item('marketing', 'Акции и маркетинг', '/crm/marketing', 'promotions'),
        item('workflow', 'Рабочие процессы', '/crm/workflow', 'workflow'),
      ]))
    } else if (management) {
      groups.push(group('clinic-management', 'Управление клиникой', [
        item('staff', 'Сотрудники', '/crm/staff', 'staff'),
        item('inventory', 'Склад и материалы', '/crm/inventory', 'inventory'),
        ...(!has('accountant') ? [item('pricelist', 'Прайс и услуги', '/crm/pricelist', 'pricelist')] : []),
        ...(!has('accountant') ? [item('analytics', 'Аналитика клиники', '/analytics', 'analytics')] : []),
      ]))
    }

    if (has('accountant')) {
      groups.push(group('clinic-accounting', 'Учёт и отчёты', [
        item('finance', 'Финансы клиники', '/crm/finance', 'finance'),
        item('analytics', 'Финансовая аналитика', '/analytics', 'analytics'),
        item('bi', 'BI-показатели', '/bi', 'bi'),
        item('audit', 'Журнал действий', '/audit', 'audit'),
        item('pricelist', 'Прайс и услуги', '/crm/pricelist', 'pricelist'),
      ]))
    }

    if (has('owner', 'org_owner', 'director')) {
      groups.push(group('clinic-governance', 'Контроль и безопасность', [
        item('audit', 'Журнал действий', '/audit', 'audit'),
        item('bi', 'BI-показатели', '/bi', 'bi'),
        item('backup', 'Резервные копии', '/backup', 'backup'),
        item('agent-activity', 'Активность AI', '/agent-activity', 'agent-activity'),
        item('ai-approvals', 'Подтверждения AI', '/ai-approvals', 'ai-approvals'),
      ]))
    }

    // An accountant does not work at the cash desk. A user with an additional
    // cashier or management role keeps the corresponding operational entry.
    if ((finance && !has('accountant')) || management || has('cashier')) {
      groups.push(group('clinic-finance', 'Финансы', [
        item('cashier', 'Касса и оплаты', '/crm/cashier', 'cashier'),
        ...(management ? [item('billing', 'Тариф и оплата DentVision', '/crm/billing', 'billing')] : []),
      ]))
    }

    return groups
  }

  if (scope === 'DIAGNOSTIC_CENTER') {
    const managementRoles = tokens.some((token) =>
      ['owner', 'org_owner', 'admin', 'org_admin', 'manager', 'director', 'diagnostic_owner', 'diagnostic_admin', 'diagnostic_manager'].includes(token),
    )
    const ownerRoles = tokens.some((token) => ['owner', 'org_owner', 'diagnostic_owner'].includes(token))
    const teamRoles = ownerRoles || tokens.some((token) => ['admin', 'org_admin', 'diagnostic_admin', 'manager', 'org_manager', 'diagnostic_manager'].includes(token))
    const cashierRoles = tokens.some((token) =>
      token === 'cashier' || token.endsWith('_cashier'),
    )
    const financeRoles = tokens.some((token) =>
      token.includes('finance') || token === 'accountant' || token.endsWith('_reception') || token === 'reception',
    ) || cashierRoles
    const genericCashDeskRole = tokens.length > 0 && tokens.every((token) => token === 'cashier')
    const financeOnly = !genericCashDeskRole && financeRoles && !managementRoles && !tokens.some((token) =>
      token.includes('radiologist') || token.includes('radiology_technician')
        || token.includes('operator') || token.includes('reception') || token.includes('quality'),
    )
    const receptionRole = tokens.some((token) =>
      token.includes('reception') || token === 'operator' || token.endsWith('_operator'),
    )
    const radiologyRole = tokens.some((token) =>
      token.includes('radiologist') || token.includes('radiology_technician'),
    )
    const qualityRole = tokens.some((token) => token.includes('quality'))
    const analyticsRoles = managementRoles || financeRoles || qualityRole
    const groups: WorkspaceNavigationGroup[] = []

    if (genericCashDeskRole) {
      groups.push(group('diagnostic-cashier', 'Касса и расчёты', [
        item('cashier', 'Касса', '/diagnostics/center?tab=cashier', 'diagnostics'),
        item('finance', 'Расчёты и выплаты', '/diagnostics/center?tab=finance', 'diagnostics'),
        item('analytics', 'Финансовая аналитика', '/diagnostics/statistics', 'diagnostics-statistics'),
      ]))
      return groups
    }

    if (financeOnly) {
      groups.push(group('diagnostic-finance', 'Финансовая работа', [
        item('finance', 'Расчёты и выплаты', '/diagnostics/center?tab=finance', 'diagnostics'),
        item('analytics', 'Финансовая аналитика', '/diagnostics/statistics', 'diagnostics-statistics'),
      ]))
      return groups
    }

    if (qualityRole && !managementRoles) {
      groups.push(group('diagnostic-quality', 'Контроль качества', [
        item('results', 'Результаты на проверку', '/diagnostics/results', 'diagnostics-results'),
      ]))
    } else if (receptionRole) {
      groups.push(group('diagnostic-reception', 'Приём и регистрация', [
        item('queue', 'Входящая очередь', '/diagnostics/center?tab=worklist', 'diagnostics'),
        item('referrals', 'Направления пациентов', '/diagnostics/referrals', 'diagnostics-referrals'),
      ]))
    } else if (radiologyRole) {
      groups.push(group('diagnostic-radiology', 'Исследования', [
        item('queue', 'Назначенные исследования', '/diagnostics/center?tab=worklist', 'diagnostics'),
        item('referrals', 'Направления', '/diagnostics/referrals', 'diagnostics-referrals'),
        item('results', 'Результаты', '/diagnostics/results', 'diagnostics-results'),
      ]))
    } else {
      groups.push(group('diagnostic-work', 'Работа с исследованиями', [
        item('queue', 'Рабочая очередь', '/diagnostics/center?tab=worklist', 'diagnostics'),
        item('referrals', 'Направления', '/diagnostics/referrals', 'diagnostics-referrals'),
        item('results', 'Результаты', '/diagnostics/results', 'diagnostics-results'),
      ]))
    }

    if (managementRoles || qualityRole) {
      const managementItems = [
        ...(managementRoles ? [item('calendar', 'Расписание', '/diagnostics/calendar', 'diagnostics-calendar')] : []),
        ...(analyticsRoles ? [item('analytics', 'Аналитика центра', '/diagnostics/statistics', 'diagnostics-statistics')] : []),
        ...(teamRoles ? [item('team', 'Сотрудники', '/diagnostics/workspace?tab=team', 'diagnostics')] : []),
      ]
      if (managementItems.length) groups.push(group('diagnostic-management', 'Управление и качество', managementItems))
    }

    if (financeRoles || managementRoles) {
      groups.push(group('diagnostic-finance', 'Финансы и расчёты', [
        item('finance', 'Расчёты и выплаты', '/diagnostics/center?tab=finance', 'diagnostics'),
        ...(ownerRoles || cashierRoles ? [item('cashier', 'Касса', '/diagnostics/center?tab=cashier', 'diagnostics')] : []),
      ]))
    }
    return groups
  }

  if (scope === 'LABORATORY' || scope === 'MEDICAL_LAB' || scope === 'MEDICAL_LABORATORY' || scope === 'DENTAL_LAB' || scope === 'DENTAL_LABORATORY') {
    const kind = scope === 'DENTAL_LAB' || scope === 'DENTAL_LABORATORY'
      ? 'dental'
      : scope === 'MEDICAL_LAB' || scope === 'MEDICAL_LABORATORY'
        ? 'medical'
        : resolveLaboratoryWorkspaceKind({ roleKey: role, organizationType: 'LABORATORY' })

    if (kind === 'medical') {
      const canReadFinance = tokens.some((token) =>
        token.includes('finance')
        || token === 'accountant'
        || token === 'reception'
        || token.endsWith('_reception')
        || token.endsWith('.reception')
        || /(?:^|[_.])(owner|admin|manager|director)$/.test(token),
      )
      const financeOnly = tokens.some((token) => token.includes('finance') || token === 'accountant')
        && !tokens.some((token) => /(?:^|[_.])(owner|admin|manager|director|reception|technician|validator|doctor|quality)$/.test(token))
      const groups: WorkspaceNavigationGroup[] = []
      if (!financeOnly) {
        groups.push(group('medical-lab-work', 'Работа с анализами', [
          item('orders', 'Заказы и образцы', '/diagnostics/lab?workspace=medical-lab', 'diagnostics'),
        ]))
      }
      if (canReadFinance) {
        groups.push(group('medical-lab-finance', 'Финансы', [
          item('finance', 'Расчёты и выплаты', '/diagnostics/lab?workspace=medical-lab&tab=finance', 'diagnostics'),
        ]))
      }
      const canReadTeam = tokens.some((token) => {
        const normalized = token.replace(/^medical_lab\./, 'medical_lab_')
        return ['medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager'].includes(normalized)
          || (
            ['MEDICAL_LAB', 'MEDICAL_LABORATORY'].includes(scope)
            && ['owner', 'org_owner', 'admin', 'org_admin', 'manager', 'director'].includes(normalized)
          )
      })
      if (canReadTeam) {
        groups.push(group('medical-lab-management', 'Команда', [
          item('team', 'Сотрудники лаборатории', '/diagnostics/workspace?tab=team', 'diagnostics'),
        ]))
      }
      return groups
    }

    if (kind === 'dental') {
      const access = resolveDentalLabRoleCapabilities(role)
      const groups: WorkspaceNavigationGroup[] = []
      if (access.canReadProduction) {
        groups.push(group('dental-lab-work', 'Производство', [
          item('board', 'Производственная доска', '/diagnostics/lab?workspace=dental-lab', 'diagnostics'),
          item('priority', 'Мои приоритетные задачи', '/diagnostics/lab?workspace=dental-lab&tab=priority', 'diagnostics'),
          item('materials', 'Материалы', '/diagnostics/lab?workspace=dental-lab&tab=materials', 'diagnostics'),
        ]))
      }
      if (access.canPerformQc) {
        groups.push(group('dental-lab-quality', 'Контроль качества', [
          item('quality', 'Очередь QC', '/diagnostics/lab?workspace=dental-lab&tab=quality', 'diagnostics'),
        ]))
      }
      if (access.canReadOrders) {
        groups.push(group('dental-lab-direct-business', 'Внешние практики', [
          item('direct-orders', 'B2B-заказы', '/diagnostics/lab?workspace=dental-lab&tab=direct_orders', 'diagnostics'),
          ...(access.canManageQc
            ? [item('direct-inquiries', 'Прямые запросы', '/diagnostics/lab?workspace=dental-lab&tab=inquiries', 'diagnostics')]
            : []),
        ]))
      }
      if (access.canManageQc) {
        groups.push(group('dental-lab-management', 'Управление лабораторией', [
          item('team', 'Команда и назначения', '/diagnostics/lab?workspace=dental-lab&tab=team', 'diagnostics'),
          item('services', 'Услуги и цены', '/diagnostics/lab?workspace=dental-lab&tab=services', 'diagnostics'),
        ]))
      }
      if (access.canManageShipping) {
        groups.push(group('dental-lab-shipping', 'Выдача и доставка', [
          item('shipping', 'Отправка и выдача', '/diagnostics/lab?workspace=dental-lab&tab=shipping', 'diagnostics'),
        ]))
      }
      if (access.canManageFinance) {
        groups.push(group('dental-lab-finance', 'Финансы', [
          item('finance', 'Счета и выплаты', '/diagnostics/lab?workspace=dental-lab&tab=finance', 'diagnostics'),
        ]))
      }
      return groups
    }

    // A generic role in the shared LABORATORY scope cannot identify a safe
    // medical-vs-dental workflow. Keep navigation empty rather than guessing.
    return []
  }

  if (scope === 'SUPPLIER' || scope === 'SUPPLIER_COMPANY') {
    const supplierOwner = tokens.some((token) =>
      token === 'owner' || token.endsWith('.owner') || token.endsWith('_owner'),
    )
    const supplierManager = tokens.some((token) =>
      token === 'manager' || token.endsWith('.manager') || token.endsWith('_manager'),
    )
    const supplierFinance = supplierOwner || supplierManager
    return [
      group('supplier-operations', 'Заказы и товары', [
        item('sales', 'Заказы клиник', '/supplier?tab=sales', 'supplier'),
        item('catalog', 'Каталог товаров', '/supplier?tab=catalog', 'supplier'),
        item('stock', 'Остатки на складах', '/supplier?tab=stock', 'supplier'),
        item('returns', 'Возвраты и претензии', '/supplier?tab=returns', 'supplier'),
      ]),
      group('supplier-growth', 'Продвижение и аналитика', [
        item('ads', 'Продвижение товаров', '/supplier?tab=ads', 'supplier'),
        item('analytics', 'Спрос и продажи', '/supplier?tab=analytics', 'supplier'),
      ]),
      group('supplier-company', 'Профиль и условия продаж', [
        item('profile', 'Профиль компании', '/supplier?tab=profile', 'supplier'),
        ...(supplierFinance ? [item('delivery', 'Зоны доставки', '/supplier?tab=delivery', 'supplier')] : []),
      ]),
      ...(supplierFinance ? [
        group('supplier-finance', 'Финансы', [
          item('finance', 'Финансы и выплаты', '/supplier?tab=finance', 'supplier'),
        ]),
      ] : []),
      ...(supplierOwner ? [
        group('supplier-management', 'Управление компанией', [
          item('team', 'Команда сотрудников', '/supplier?tab=team', 'supplier'),
        ]),
      ] : []),
    ]
  }

  if (scope === 'LECTURER') {
    return [
      group('lecturer-work', 'Преподавание', [
        item('courses', 'Мои курсы и продукты', '/school/workspace?tab=courses', 'school'),
        item('analytics', 'Результаты и аналитика', '/school/workspace?tab=analytics', 'school'),
        item('finance', 'Финансы и выплаты', '/school/workspace?tab=finance', 'school'),
        item('profile', 'Профиль преподавателя', '/school/workspace?tab=profile', 'school'),
      ]),
    ]
  }

  if (scope === 'ACADEMY') {
    if (!isAcademyOwnerRole(role)) return []
    return [
      group('academy-learning', 'Обучение', [
        item('courses', 'Курсы', '/academy/workspace?tab=courses', 'school'),
        item('students', 'Учащиеся', '/academy/workspace?tab=students', 'school'),
      ]),
      group('academy-management', 'Команда', [
        item('team', 'Сотрудники академии', '/academy/workspace?tab=team', 'school'),
      ]),
    ]
  }

  if (scope === 'EMPLOYER') {
    const recruiter = tokens.some((token) => token.includes('recruiter'))
    const viewer = tokens.some((token) => token.includes('viewer'))
    const owner = tokens.some((token) => token === 'employer_owner' || token === 'employer.owner')
    if (viewer) {
      return [
        group('employer-monitoring', 'Контроль найма', [
          item('vacancies', 'Вакансии и этапы подбора', '/employer', 'employer'),
        ]),
      ]
    }
    if (recruiter) {
      return [
        group('employer-recruitment', 'Работа с кандидатами', [
          item('vacancies', 'Отклики и собеседования', '/employer', 'employer'),
          item('jobs-market', 'Рынок специалистов', '/employer?section=candidates', 'employer'),
        ]),
      ]
    }
    return [
      group('employer-management', 'Управление наймом', [
        item('vacancies', 'Вакансии и найм', '/employer', 'employer'),
        item('jobs-market', 'Рынок специалистов', '/employer?section=candidates', 'employer'),
        ...(owner ? [item('team', 'Команда', '/employer?section=team', 'employer')] : []),
      ]),
    ]
  }

  if (scope === 'PARTNER') {
    return [
      group('partner-work', 'Партнёрская деятельность', [
        item('shop', 'Маркетплейс', '/shop', 'shop'),
      ]),
    ]
  }

  return []
}

/** True when the role menu already contains the exact destination used by its workspace shortcut. */
export function hasExactWorkspaceNavigationTarget(
  groups: readonly WorkspaceNavigationGroup[],
  target: string,
): boolean {
  return groups.some((entry) => entry.items.some((navigationItem) => navigationItem.path === target))
}

/** Match route and query-backed tabs without treating every query value as a different route. */
export function isWorkspaceNavigationActive(
  pathname: string,
  search: string,
  target: string,
  options: { matchAllTabs?: boolean } = {},
): boolean {
  const [targetPath, targetQuery = ''] = target.split('?')
  const pathMatches = targetPath === '/'
    ? pathname === '/'
    : pathname === targetPath || pathname.startsWith(`${targetPath}/`)
  if (!pathMatches) return false

  const actualParams = new URLSearchParams(search)
  const expectedParams = new URLSearchParams(targetQuery)
  const targetSelectsTab = expectedParams.has('tab') || expectedParams.has('section')
  const actualSelectsTab = actualParams.has('tab') || actualParams.has('section')
  // A base menu item (e.g. "Today") must not remain highlighted when another
  // query-backed tab is open on the same route. The pinned cabinet shortcut
  // opts into matchAllTabs because it represents the whole workspace.
  if (!options.matchAllTabs && actualSelectsTab && !targetSelectsTab) return false

  for (const [key, value] of expectedParams.entries()) {
    if (actualParams.get(key) !== value) return false
  }
  return true
}

/** Use the role attached to the selected membership before a saved label. Never accept a global account role here. */
export function resolveWorkspaceRoleLabel(
  roleKey: string | null | undefined,
  role: string | null | undefined,
  savedLabel: string | null | undefined,
  getRoleLabel: (role: string) => string,
): string {
  const genericLabel = (value?: string | null) =>
    !value?.trim() || /^(?:участник(?: экосистемы)?|member|participant|user|пользователь)$/i.test(value.trim())
  const candidates = [roleKey, role].filter((value): value is string => Boolean(value?.trim()))
  for (const candidate of candidates) {
    const label = getRoleLabel(candidate)
    if (!genericLabel(label) && label.toLowerCase() !== candidate.toLowerCase()) return label
  }
  if (!genericLabel(savedLabel)) return savedLabel!.trim()
  const fallbackRole = candidates[0]
  return fallbackRole ? getRoleLabel(fallbackRole) : 'Участник экосистемы'
}

/** Case-insensitive search across organization name, type, role and other visible context labels. */
export function matchesWorkspaceSearch(
  values: readonly (string | null | undefined)[],
  query: string,
  keepVisible = false,
): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery || keepVisible) return true
  return values.filter(Boolean).join(' ').toLocaleLowerCase().includes(normalizedQuery)
}

/** Resolve a query-backed workspace tab without opening sections the active role cannot access. */
export function resolveWorkspaceTab(
  requestedTab: string | null | undefined,
  availableTabs: readonly string[],
  fallbackTab: string,
): string {
  return requestedTab && availableTabs.includes(requestedTab) ? requestedTab : fallbackTab
}

/** Finance-only clinic employees keep a role-specific, stable workspace home. */
export function isClinicFinanceOnlyRole(roleKey?: string | null): boolean {
  const roles = roleTokens(String(roleKey || '')).map((token) => token.split('.').pop() || token)
  const finance = roles.some((role) => ['cashier', 'finance', 'accountant'].includes(role))
  const hasOperationalOrManagementRole = roles.some((role) =>
    ['owner', 'director', 'admin', 'manager', 'doctor', 'assistant', 'reception'].includes(role),
  )
  return finance && !hasOperationalOrManagementRole
}

export function isClinicAccountantOnlyRole(roleKey?: string | null): boolean {
  const roles = roleTokens(String(roleKey || '')).map((token) => token.split('.').pop() || token)
  return isClinicFinanceOnlyRole(roleKey)
    && roles.includes('accountant')
    && !roles.includes('cashier')
    && !roles.includes('finance')
}

export function isClinicCashierOnlyRole(roleKey?: string | null): boolean {
  const roles = roleTokens(String(roleKey || '')).map((token) => token.split('.').pop() || token)
  return isClinicFinanceOnlyRole(roleKey)
    && roles.includes('cashier')
    && !roles.includes('accountant')
    && !roles.includes('finance')
}

export function isPartnerWorkspaceType(scopeType?: string | null): boolean {
  const value = String(scopeType || '').trim().toUpperCase()
  return Boolean(value && value !== 'CLINIC')
}


/** Personal workspace destinations for authenticated global roles without an active organization context. */
export interface PersonalWorkspaceHomeTarget {
  title: string
  subtitle: string
  path: string
}

export interface PersonalWorkspaceRoleSource {
  platformRole?: string | null
  role?: string | null
}

export function getPersonalWorkspaceHomeTarget(source: PersonalWorkspaceRoleSource): PersonalWorkspaceHomeTarget | null {
  const globalRole = [source.platformRole, source.role]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (/superadmin/.test(globalRole)) {
    return { title: 'Панель администратора', subtitle: 'Управление платформой и экосистемой', path: '/admin' }
  }
  if (/support/.test(globalRole)) {
    return { title: 'Очередь поддержки', subtitle: 'Обращения пользователей и помощь', path: '/help?view=queue' }
  }
  if (/patient|пациент/.test(globalRole)) {
    return { title: 'Кабинет пациента', subtitle: 'Запись, лечение и медицинские документы', path: '/patient-portal' }
  }
  if (/student|студент/.test(globalRole)) {
    return { title: 'Кабинет студента', subtitle: 'Курсы, обучение и сертификаты', path: '/school' }
  }
  if (/job_seeker|job-seeker|соискател/.test(globalRole)) {
    return { title: 'Карьерный кабинет', subtitle: 'Резюме, отклики и вакансии', path: '/career' }
  }
  const personalRoles = globalRole.split(/[,\s]+/).filter(Boolean);
  if (personalRoles.some((role) => ['user', 'verified', 'buyer', 'customer'].includes(role))) {
    return { title: 'Кабинет покупателя', subtitle: 'Каталог стоматологических товаров, покупки и заказы', path: '/shop' }
  }
  return null
}
