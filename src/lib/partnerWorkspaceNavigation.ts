import { resolveLaboratoryWorkspaceKind } from './laboratoryWorkspace'
import { resolveDentalLabRoleCapabilities } from './dentalLabWorkspaceRole'
import type { WorkspaceNavigationGroup, WorkspaceNavigationItem } from './workspaceNavigation'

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
  .map((token) => token.replace(/^diagnostic\./, 'diagnostic_'))
  .filter(Boolean)

function isAcademyOwnerRole(roleKey?: string | null): boolean {
  return roleTokens(String(roleKey || '')).some((token) =>
    token === 'owner'
    || token === 'org_owner'
    || token === 'academy_owner'
    || token.endsWith('.owner'),
  )
}

/**
 * Operational navigation for partner organizations.
 * Every destination is an existing route or an already-supported URL-backed
 * tab in the owning workspace. Page-level IAM checks remain authoritative.
 */
export function getPartnerWorkspaceNavigationGroups(
  scopeType?: string | null,
  roleKey?: string | null,
): WorkspaceNavigationGroup[] {
  const scope = String(scopeType || '').trim().toUpperCase()
  const role = String(roleKey || '').trim().toLowerCase()
  const tokens = roleTokens(role)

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
    // Only the canonical founding-owner role may edit the organization's
    // public identity and legal contact details.
    if (tokens.some((token) => ['diagnostic_owner', 'diagnostic_admin'].includes(token))) {
      groups.push(group('diagnostic-governance', 'Организация', [
        item('diagnostics-settings', 'Настройки организации', '/diagnostics/settings', 'diagnostics-settings'),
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
      if (tokens.some((token) => ['medical_lab_owner', 'medical_lab_admin'].includes(token))) {
        groups.push(group('medical-lab-governance', 'Организация', [
          item('diagnostics-settings', 'Настройки организации', '/diagnostics/settings', 'diagnostics-settings'),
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
          ...(access.canReadMaterials ? [item('materials', 'Материалы', '/diagnostics/lab?workspace=dental-lab&tab=materials', 'diagnostics')] : []),
          ...(access.canManageServices ? [item('services', 'Услуги и цены', '/diagnostics/lab?workspace=dental-lab&tab=services', 'diagnostics')] : []),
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
        ]))
      }
      if (access.canManageShipping) {
        groups.push(group('dental-lab-shipping', 'Выдача и доставка', [
          item('shipping', 'Отправка и выдача', '/diagnostics/lab?workspace=dental-lab&tab=shipping', 'diagnostics'),
        ]))
      }
      if (access.canReadFinance) {
        groups.push(group('dental-lab-finance', 'Финансы', [
          item('finance', 'Счета и выплаты', '/diagnostics/lab?workspace=dental-lab&tab=finance', 'diagnostics'),
        ]))
      }
      if (tokens.some((token) => ['dental_lab_owner', 'dental_lab_admin'].includes(token))) {
        groups.push(group('dental-lab-governance', 'Организация', [
          item('diagnostics-settings', 'Настройки организации', '/diagnostics/settings', 'diagnostics-settings'),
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
      group('supplier-operations', 'Рабочий кабинет', [
        item('overview', 'Обзор компании', '/supplier', 'supplier'),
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
