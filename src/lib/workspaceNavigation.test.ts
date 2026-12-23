import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  getPersonalWorkspaceHomeTarget,
  getWorkspaceHomeTarget,
  getWorkspaceNavigationGroups,
  getWorkspaceTypeLabel,
  isAcademyOwnerRole,
  isPartnerWorkspaceType,
  isCandidatePersonalRole,
  isWorkspaceNavigationActive,
  isClinicFinanceOnlyRole,
  isClinicAccountantOnlyRole,
  isClinicCashierOnlyRole,
  matchesWorkspaceSearch,
  resolveWorkspaceTab,
  resolveWorkspaceRoleLabel,
} from './workspaceNavigation'

describe('personal buyer navigation', () => {
  it.each(['user', 'verified', 'buyer', 'customer'])('opens the marketplace for a personal %s account without an organization', (role) => {
    expect(getPersonalWorkspaceHomeTarget({ role })?.path).toBe('/shop');
    expect(getPersonalWorkspaceHomeTarget({ role })?.title).toBe('Кабинет покупателя');
  });

  it('keeps patient and student destinations ahead of the buyer marketplace fallback', () => {
    expect(getPersonalWorkspaceHomeTarget({ role: 'patient' })?.path).toBe('/patient-portal');
    expect(getPersonalWorkspaceHomeTarget({ role: 'student' })?.path).toBe('/school');
  });
});

describe('personal candidate navigation role', () => {
  it('recognizes student and job-seeker platform identities only', () => {
    expect(isCandidatePersonalRole('STUDENT')).toBe(true)
    expect(isCandidatePersonalRole('job_seeker')).toBe(true)
    expect(isCandidatePersonalRole('job-seeker')).toBe(true)
    expect(isCandidatePersonalRole('clinic.doctor')).toBe(false)
    expect(isCandidatePersonalRole('employer_owner')).toBe(false)
    expect(isCandidatePersonalRole('supplier.manager')).toBe(false)
  })
})

describe('selected workspace role labels', () => {
  const labels: Record<string, string> = {
    qc_specialist: 'Контроль качества лаборатории',
    dental_lab_owner: 'Владелец зуботехнической лаборатории',
    doctor: 'Врач',
    owner: 'Владелец',
  }

  it('prefers the active membership role over a stale saved label', () => {
    expect(resolveWorkspaceRoleLabel(
      'qc_specialist',
      'owner',
      'Владелец',
      (role) => labels[role] || role,
    )).toBe('Контроль качества лаборатории')
  })

  it('uses the legacy scoped membership role when roleKey is absent', () => {
    expect(resolveWorkspaceRoleLabel(
      null,
      'qc_specialist',
      'Сотрудник',
      (role) => labels[role] || role,
    )).toBe('Контроль качества лаборатории')
  })

  it('falls back to the saved scoped role label when the role key is not mapped', () => {
    expect(resolveWorkspaceRoleLabel(
      'supplier_stock_controller',
      null,
      'Контролёр остатков',
      (role) => labels[role] || role,
    )).toBe('Контролёр остатков')
  })
})

describe('workspace switcher search', () => {
  it('finds a workspace by organization name, workspace type, or scoped role', () => {
    expect(matchesWorkspaceSearch(['Dental Supply', 'Поставщик', 'Менеджер поставщика'], 'dental')).toBe(true)
    expect(matchesWorkspaceSearch(['Dental Supply', 'Поставщик', 'Менеджер поставщика'], 'поставщик')).toBe(true)
    expect(matchesWorkspaceSearch(['Dental Supply', 'Поставщик', 'Менеджер поставщика'], 'менеджер')).toBe(true)
  })

  it('ignores surrounding whitespace and matches case-insensitively', () => {
    expect(matchesWorkspaceSearch(['Dental Clinic'], '  DENTAL  ')).toBe(true)
  })

  it('shows every organization when the search is empty and none when there is no match', () => {
    expect(matchesWorkspaceSearch(['Dental Clinic'], '')).toBe(true)
    expect(matchesWorkspaceSearch(['Dental Clinic'], 'employer')).toBe(false)
  })

  it('keeps the active organization visible when another organization is searched', () => {
    expect(matchesWorkspaceSearch(['Current Dental Clinic', 'Клиника'], 'supplier', true)).toBe(true)
    expect(matchesWorkspaceSearch(['Another Supplier', 'Поставщик'], 'supplier', false)).toBe(true)
    expect(matchesWorkspaceSearch(['Unrelated Academy', 'Академия'], 'supplier', false)).toBe(false)
  })
})

describe('workspace tab resolution', () => {
  it('opens the requested tab when that tab is available to the active role', () => {
    expect(resolveWorkspaceTab('finance', ['worklist', 'finance'], 'worklist')).toBe('finance')
  })

  it('falls back when the requested tab is not permitted for the active role', () => {
    expect(resolveWorkspaceTab('finance', ['worklist', 'referrals'], 'worklist')).toBe('worklist')
  })

  it('uses a safe role-specific fallback when there is no requested tab', () => {
    expect(resolveWorkspaceTab(null, ['worklist', 'referrals'], 'worklist')).toBe('worklist')
  })
})

describe('clinic role home resolution', () => {
  it('recognizes a finance-only cashier role even when expressed as an organization-scoped key', () => {
    expect(isClinicFinanceOnlyRole('clinic.cashier')).toBe(true)
    expect(isClinicFinanceOnlyRole('clinic.finance')).toBe(true)
  })

  it('does not classify a manager who also has finance access as finance-only', () => {
    expect(isClinicFinanceOnlyRole('clinic.owner,clinic.finance')).toBe(false)
    expect(isClinicFinanceOnlyRole('clinic.admin')).toBe(false)
  })
})

describe('receptionist workspace navigation', () => {
  it('shows only authorized front-desk tasks, documents and diagnostic referral handoff', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.receptionist')
      .flatMap((entry) => entry.items)
    const ids = items.map((entry) => entry.id)

    expect(ids).toEqual([
      'schedule', 'patients', 'reminders', 'pricelist', 'diagnostics-referrals',
    ])
    for (const id of [
      'visits', 'medical-card', 'dental-chart', 'treatment-plans', 'icd10',
      'lab', 'diagnostics-results', 'staff', 'inventory', 'clinic-settings',
      'finance', 'cashier', 'billing',
    ]) {
      expect(ids).not.toContain(id)
    }
  })
})

describe('partner diagnostics settings screen', () => {
  it('renders the active organization profile instead of redirecting to a work queue', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/pages/diagnostics/DiagnosticSettings.tsx'), 'utf8')
    expect(source).toContain('PARTNER_WORKSPACE_SCOPES')
    expect(source).toContain('api.getMyOrganization()')
    expect(source).toContain('api.updateMyOrganization(')
    expect(source).toContain('Профиль организации')
    expect(source).not.toContain('getDiagnosticsSettingsRedirect')
    expect(source).not.toContain('<Navigate')
  })
})

describe('workspace home navigation', () => {
  it.each([
    ['CLINIC', 'doctor', '/crm/schedule'],
    ['CLINIC', 'clinic.accountant', '/crm/finance'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_operator', '/diagnostics/center?tab=worklist'],
    ['SUPPLIER', 'manager', '/supplier'],
    ['LECTURER', 'lecturer', '/school/workspace?tab=courses'],
    ['ACADEMY', 'academy_owner', '/academy/workspace?tab=courses'],
    ['EMPLOYER', 'employer_recruiter', '/employer'],
    ['PARTNER', 'partner', '/shop'],
  ])('returns the home route for %s / %s', (scopeType, roleKey, path) => {
    expect(getWorkspaceHomeTarget({ scopeType, roleKey })?.path).toBe(path)
  })

  it('lands suppliers on Overview and dental-lab administrators on the Production Board', () => {
    for (const roleKey of ['supplier.owner', 'supplier.manager', 'supplier.seller']) {
      const home = getWorkspaceHomeTarget({ scopeType: 'SUPPLIER', roleKey })
      expect(home?.path, roleKey + ': supplier home must open Overview').toBe('/supplier')
      const overview = getWorkspaceNavigationGroups('SUPPLIER', roleKey).flatMap((group) => group.items)
        .find((item) => item.id === 'overview')
      expect(overview?.label).toBe('Обзор компании')
      expect(overview?.path).toBe('/supplier')
      expect(isWorkspaceNavigationActive('/supplier', '', '/supplier')).toBe(true)
    }

    for (const roleKey of ['dental_lab_admin', 'dental_lab_manager']) {
      const home = getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey })
      expect(home?.path, roleKey + ': dental-lab home must open the Production Board')
        .toBe('/diagnostics/lab?workspace=dental-lab')
      const board = getWorkspaceNavigationGroups('LABORATORY', roleKey).flatMap((group) => group.items)
        .find((item) => item.id === 'board')
      expect(board?.label).toBe('Производственная доска')
      expect(board?.path).toBe('/diagnostics/lab?workspace=dental-lab')
      expect(isWorkspaceNavigationActive(
        '/diagnostics/lab',
        '?workspace=dental-lab',
        '/diagnostics/lab?workspace=dental-lab',
      )).toBe(true)
    }
  })

  it('shows delivery-zone management to supplier owners and managers only', () => {
    for (const role of ['owner', 'manager']) {
      const items = getWorkspaceNavigationGroups('SUPPLIER', role).flatMap((entry) => entry.items);
      expect(items.find((entry) => entry.id === 'delivery')?.path).toBe('/supplier?tab=delivery');
    }

    const sellerItems = getWorkspaceNavigationGroups('SUPPLIER', 'seller').flatMap((entry) => entry.items);
    expect(sellerItems.map((entry) => entry.id)).not.toContain('delivery');
  });

  it('shows lecturer finance as a separate workspace route from analytics', () => {
    const items = getWorkspaceNavigationGroups('LECTURER', 'lecturer').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.path)).toContain('/school/workspace?tab=analytics')
    expect(items.map((entry) => entry.path)).toContain('/school/workspace?tab=finance')
    expect(items.map((entry) => entry.id)).toContain('profile')
  })

  it('resolves medical and dental laboratory homes from the scoped role, not the legacy OWNER role', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'medical_lab_technician', role: 'owner' })?.path)
      .toBe('/diagnostics/lab?workspace=medical-lab')
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'dental_lab_owner', role: 'owner' })?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab')
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'laboratory_manager,medical_lab_validator' })?.path)
      .toBe('/diagnostics/lab?workspace=medical-lab')
  })

  it('routes generic legacy laboratory roles only to the profile-resolution screen', () => {
    const ambiguousRoles = ['owner', 'manager', 'laboratory_owner', 'laboratory_admin', 'laboratory_manager']
    for (const roleKey of ambiguousRoles) {
      expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey })).toMatchObject({
        path: '/diagnostics/lab',
        label: 'Уточнить профиль лаборатории',
      })
      expect(getWorkspaceNavigationGroups('LABORATORY', roleKey)).toEqual([])
      expect(getWorkspaceTypeLabel('LABORATORY', roleKey)).toBe('Лаборатория')
    }
  })

  it('makes direct B2B orders reachable to operational staff and direct inquiries to managers', () => {
    const ownerItems = getWorkspaceNavigationGroups('DENTAL_LAB', 'dental_lab_owner').flatMap((entry) => entry.items)
    expect(ownerItems.find((entry) => entry.id === 'direct-orders')?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=direct_orders')
    expect(ownerItems.find((entry) => entry.id === 'direct-inquiries')?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=inquiries')

    const technicianItems = getWorkspaceNavigationGroups('DENTAL_LAB', 'dental_lab_technician').flatMap((entry) => entry.items)
    expect(technicianItems.map((entry) => entry.id)).toContain('direct-orders')
    expect(technicianItems.map((entry) => entry.id)).not.toContain('direct-inquiries')

    const financeItems = getWorkspaceNavigationGroups('DENTAL_LAB', 'lab_finance').flatMap((entry) => entry.items)
    expect(financeItems.map((entry) => entry.id)).not.toContain('direct-orders')
    expect(financeItems.map((entry) => entry.id)).not.toContain('direct-inquiries')
  })

  it('returns a dental-lab home for the legacy mixed technician membership payload', () => {
    expect(getWorkspaceHomeTarget({
      scopeType: 'LABORATORY',
      roleKey: 'laboratory_technician,medical_lab_technician,dental_technician',
    })?.path).toBe('/diagnostics/lab?workspace=dental-lab&tab=priority')
  })

  it('returns medical-lab finance staff directly to finances', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'medical_lab_finance' })?.path)
      .toBe('/diagnostics/lab?workspace=medical-lab&tab=finance')
  })

  it('returns dental-lab QC staff directly to the quality queue', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'qc_specialist' })?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=quality')
  })

  it('returns dental technicians to assigned priority work', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'dental_technician' })?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=priority')
  })

  it('returns dental-lab finance staff to the finance workspace', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'lab_finance' })?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=finance')
  })

  it('returns diagnostic finance staff to settlements, not the clinical cashier queue', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic_finance' })?.path)
      .toBe('/diagnostics/center?tab=finance')
    expect(getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'cashier' })?.path)
      .toBe('/diagnostics/center?tab=cashier')
  })

  it('returns diagnostic quality staff to results, not a generic dashboard', () => {
    expect(getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic_quality' })?.path)
      .toBe('/diagnostics/results')
  })

  it('gives employer recruiters a candidate-focused menu with a direct route to the resume database', () => {
    const items = getWorkspaceNavigationGroups('EMPLOYER', 'employer_recruiter').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.label)).toEqual(['Отклики и собеседования', 'Рынок специалистов'])
    expect(items.find((entry) => entry.id === 'jobs-market')?.path).toBe('/employer?section=candidates')
  })

  it('gives employer owners a direct candidate database route', () => {
    const items = getWorkspaceNavigationGroups('EMPLOYER', 'employer_owner').flatMap((entry) => entry.items)
    expect(items.find((entry) => entry.id === 'jobs-market')?.path).toBe('/employer?section=candidates')
  })

  it('keeps employer viewers on vacancy and hiring status monitoring', () => {
    const items = getWorkspaceNavigationGroups('EMPLOYER', 'employer_viewer').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['vacancies'])
    expect(items[0].label).toBe('Вакансии и этапы подбора')
  })

  it('routes only academy owners into the owner-only workspace', () => {
    expect(isAcademyOwnerRole('academy_owner')).toBe(true);
    expect(isAcademyOwnerRole('academy.owner')).toBe(true);
    expect(getWorkspaceHomeTarget({ scopeType: 'ACADEMY', roleKey: 'academy_manager' })).toBeNull();
    expect(getWorkspaceHomeTarget({ scopeType: 'ACADEMY', roleKey: 'academy_staff' })).toBeNull();
  });

  it('does not guess a workspace when the active identity is ambiguous', () => {
    expect(getWorkspaceHomeTarget({})).toBeNull()
  })

  it('recognises every non-clinic organization workspace as a partner workspace', () => {
    expect(isPartnerWorkspaceType('SUPPLIER')).toBe(true)
    expect(isPartnerWorkspaceType('LABORATORY')).toBe(true)
    expect(isPartnerWorkspaceType('CLINIC')).toBe(false)
    expect(isPartnerWorkspaceType(null)).toBe(false)
  })
})

describe('role-aware workspace navigation', () => {
  it('never duplicates item ids, route destinations or labels across the role matrix', () => {
    const roleCases: Array<[string, string]> = [
      ['CLINIC', 'clinic.owner'], ['CLINIC', 'clinic.admin'], ['CLINIC', 'clinic.cashier'],
      ['CLINIC', 'clinic.accountant'], ['CLINIC', 'clinic.receptionist'], ['CLINIC', 'clinic.doctor'],
      ['CLINIC', 'clinic.assistant'], ['CLINIC', 'clinic.manager'], ['CLINIC', 'clinic.lab_tech'],
      ['SUPPLIER', 'supplier.owner'], ['SUPPLIER', 'supplier.manager'], ['SUPPLIER', 'supplier.seller'],
      ['LECTURER', 'lecturer'], ['ACADEMY', 'academy.owner'],
      ['EMPLOYER', 'employer.owner'], ['EMPLOYER', 'employer.recruiter'], ['EMPLOYER', 'employer.viewer'],
      ['DIAGNOSTIC_CENTER', 'diagnostic.owner'], ['DIAGNOSTIC_CENTER', 'diagnostic.admin'],
      ['DIAGNOSTIC_CENTER', 'diagnostic.manager'], ['DIAGNOSTIC_CENTER', 'diagnostic.operator'],
      ['DIAGNOSTIC_CENTER', 'diagnostic.radiologist'], ['DIAGNOSTIC_CENTER', 'diagnostic.radiology_technician'],
      ['DIAGNOSTIC_CENTER', 'diagnostic.reception'], ['DIAGNOSTIC_CENTER', 'diagnostic.finance'],
      ['DIAGNOSTIC_CENTER', 'diagnostic.quality'],
      ['LABORATORY', 'medical_lab.owner'], ['LABORATORY', 'medical_lab.admin'],
      ['LABORATORY', 'medical_lab.manager'], ['LABORATORY', 'medical_lab.reception'],
      ['LABORATORY', 'medical_lab.technician'], ['LABORATORY', 'medical_lab.validator'],
      ['LABORATORY', 'medical_lab.doctor'], ['LABORATORY', 'medical_lab.finance'],
      ['LABORATORY', 'medical_lab.quality'],
      ['LABORATORY', 'dental_lab.owner'], ['LABORATORY', 'dental_lab_admin'],
      ['LABORATORY', 'dental_lab_manager'], ['LABORATORY', 'dental_lab.technician'],
      ['LABORATORY', 'lab.coordinator'], ['LABORATORY', 'cad_designer'],
      ['LABORATORY', 'ceramist'], ['LABORATORY', 'orthodontic_technician'],
      ['LABORATORY', 'qc_specialist'], ['LABORATORY', 'lab.finance'],
    ]
    for (const [scope, roleKey] of roleCases) {
      const items = getWorkspaceNavigationGroups(scope, roleKey).flatMap((entry) => entry.items)
      const duplicates = (values: string[]) => values.filter((value, index) => values.indexOf(value) !== index)
      expect(duplicates(items.map((entry) => entry.id)), scope + '/' + roleKey + ': duplicate navigation ids').toEqual([])
      expect(duplicates(items.map((entry) => entry.path)), scope + '/' + roleKey + ': duplicate route destinations').toEqual([])
      expect(duplicates(items.map((entry) => entry.label)), scope + '/' + roleKey + ': duplicate navigation labels').toEqual([])
    }
  })

  it('exposes operational supplier tabs as direct sidebar destinations', () => {
    const items = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.seller').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.path)).toContain('/supplier?tab=sales')
    expect(items.map((entry) => entry.path)).toContain('/supplier?tab=stock')
    expect(items.map((entry) => entry.path)).toContain('/supplier?tab=returns')
  })

  it('shows supplier finance to owners and managers but team management only to owners', () => {
    const owner = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.owner').flatMap((entry) => entry.items)
    const canonicalOwner = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.owner,seller').flatMap((entry) => entry.items)
    const seller = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.seller').flatMap((entry) => entry.items)
    const manager = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.manager').flatMap((entry) => entry.items)
    expect(owner.map((entry) => entry.id)).toContain('team')
    expect(owner.map((entry) => entry.path)).toContain('/supplier?tab=finance')
    expect(canonicalOwner.map((entry) => entry.id)).toContain('team')
    expect(canonicalOwner.map((entry) => entry.path)).toContain('/supplier?tab=finance')
    expect(seller.map((entry) => entry.id)).not.toContain('team')
    expect(seller.map((entry) => entry.id)).not.toContain('finance')
    expect(manager.map((entry) => entry.id)).not.toContain('team')
    expect(manager.map((entry) => entry.path)).toContain('/supplier?tab=finance')
  })

  it('hides owner-only academy management links from non-owner roles', () => {
    const owner = getWorkspaceNavigationGroups('ACADEMY', 'academy_owner').flatMap((entry) => entry.items);
    const manager = getWorkspaceNavigationGroups('ACADEMY', 'academy_manager').flatMap((entry) => entry.items);
    const lecturer = getWorkspaceNavigationGroups('ACADEMY', 'lecturer').flatMap((entry) => entry.items);

    expect(owner.map((entry) => entry.id)).toEqual(['courses', 'students', 'team']);
    expect(manager).toEqual([]);
    expect(lecturer).toEqual([]);
  });

  it('separates medical-lab finance from the technician workflow', () => {
    const technician = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab_technician').flatMap((entry) => entry.items)
    const owner = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab_owner').flatMap((entry) => entry.items)
    expect(technician.some((entry) => entry.id === 'finance')).toBe(false)
    expect(owner.some((entry) => entry.id === 'finance')).toBe(true)
  })

  it('gives a clinic doctor a focused appointment, clinical, laboratory and diagnostic menu', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.doctor').flatMap((entry) => entry.items)
    const ids = items.map((entry) => entry.id)
    expect(ids).toEqual(expect.arrayContaining([
      'schedule', 'patients', 'visits', 'reminders', 'medical-card', 'dental-chart',
      'treatment-plans', 'documents', 'lab', 'diagnostics-referrals', 'diagnostics-results',
    ]))
    expect(ids.some((id) => ['staff', 'inventory', 'clinic-settings', 'cashier', 'billing', 'workflow'].includes(id))).toBe(false)
  })

  it('shows an assistant the documents, reminders, lab orders and diagnostic handoffs they can access', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.assistant').flatMap((entry) => entry.items)
    const ids = items.map((entry) => entry.id)
    expect(ids).toEqual(expect.arrayContaining([
      'schedule', 'patients', 'visits', 'reminders', 'documents', 'lab',
      'diagnostics-referrals', 'diagnostics-results',
    ]))
    for (const id of ['medical-card', 'dental-chart', 'treatment-plans', 'staff', 'inventory', 'clinic-settings', 'cashier', 'billing']) {
      expect(ids).not.toContain(id)
    }
  })

  it('keeps the legacy nurse role on the same patient-support routes as an assistant', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'nurse').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(expect.arrayContaining([
      'schedule', 'patients', 'visits', 'reminders', 'documents', 'lab',
      'diagnostics-referrals', 'diagnostics-results',
    ]))
  })

  it.each(['org_owner', 'org_admin'])('provides a management menu for legacy clinic role %s', (role) => {
    const items = getWorkspaceNavigationGroups('CLINIC', role).flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toContain('staff')
    expect(items.map((entry) => entry.id)).toContain('clinic-settings')
  })

  it.each(['org_owner', 'org_admin'])('provides a management worklist for legacy diagnostic role %s', (role) => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', role).flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toContain('queue')
    expect(items.map((entry) => entry.id)).not.toContain('settings')
    expect(items.map((entry) => entry.id)).toContain('team')
  })

  it('keeps reception on scheduling, patient intake and referral handoff without clinical documents or visit records', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.receptionist').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual([
      'schedule', 'patients', 'reminders', 'pricelist', 'diagnostics-referrals',
    ])
    expect(items.map((entry) => entry.id)).not.toContain('documents')
    expect(items.some((entry) => [
      'visits', 'medical-card', 'dental-chart', 'treatment-plans', 'icd10',
      'lab', 'diagnostics-results', 'staff', 'inventory', 'clinic-settings',
      'analytics', 'finance', 'cashier', 'billing',
    ].includes(entry.id))).toBe(false)
  })

  it('exposes clinic administration and finance sections to an owner', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.owner').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(expect.arrayContaining([
      'schedule', 'patients', 'visits', 'reminders', 'lab', 'diagnostics-referrals',
      'diagnostics-results', 'staff', 'inventory', 'pricelist', 'clinic-settings',
      'analytics', 'patient-inbox', 'marketing', 'workflow', 'audit', 'bi',
      'backup', 'agent-activity', 'ai-approvals', 'cashier', 'billing',
    ]))
  })

  it('keeps a clinic cashier in the cashier workflow', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.cashier').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['cashier'])
  })

  it('gives a clinic accountant finance, reporting and price-list access without clinic administration or cashier controls', () => {
    const items = getWorkspaceNavigationGroups('CLINIC', 'clinic.accountant').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['finance', 'analytics', 'bi', 'audit', 'pricelist'])
    expect(items.some((entry) => ['staff', 'inventory', 'clinic-settings', 'medical-card', 'cashier', 'billing'].includes(entry.id))).toBe(false)
    expect(items.find((entry) => entry.id === 'finance')?.path).toBe('/crm/finance')
    expect(items.find((entry) => entry.id === 'analytics')?.path).toBe('/analytics')
  })

  it('recognizes accountant-only clinic contexts without stripping an additional cashier role', () => {
    expect(isClinicAccountantOnlyRole('clinic.accountant')).toBe(true)
    expect(isClinicAccountantOnlyRole('accountant,cashier')).toBe(false)
    expect(isClinicAccountantOnlyRole('clinic.cashier')).toBe(false)
    expect(isClinicAccountantOnlyRole('clinic.owner,accountant')).toBe(false)
  })

  it('recognizes a cashier-only clinic workspace without subscription administration', () => {
    expect(isClinicCashierOnlyRole('clinic.cashier')).toBe(true)
    expect(isClinicCashierOnlyRole('cashier,accountant')).toBe(false)
    expect(isClinicCashierOnlyRole('clinic.owner,cashier')).toBe(false)
    expect(isClinicCashierOnlyRole('clinic.accountant')).toBe(false)
  })

  it('gives diagnostic finance settlements and analytics without clinical cashier access', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_finance').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['finance', 'analytics'])
    expect(items[0].path).toBe('/diagnostics/center?tab=finance')
    expect(items.some((entry) => entry.id === 'cashier')).toBe(false)
  })

  it('keeps an explicitly assigned diagnostic cashier in the cash-desk workflow', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'cashier').flatMap((entry) => entry.items)
    const home = getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'cashier' })
    expect(items.map((entry) => entry.id)).toEqual(['cashier', 'finance', 'analytics'])
    expect(items[0].path).toBe('/diagnostics/center?tab=cashier')
    expect(home?.path).toBe('/diagnostics/center?tab=cashier')
  })

  it('shows operational work and finance to a diagnostic-centre owner', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_owner').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(expect.arrayContaining([
      'queue', 'referrals', 'results', 'calendar', 'analytics', 'team', 'finance', 'cashier',
    ]))
  })

  it('keeps a branch-scoped dental-lab manager on production, QC, team and shipping workflows', () => {
    const items = getWorkspaceNavigationGroups('LABORATORY', 'dental_lab_manager').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual([
      'board', 'priority', 'quality', 'direct-orders', 'direct-inquiries', 'team', 'shipping',
    ])
    expect(items.some((entry) => ['materials', 'services', 'finance'].includes(entry.id))).toBe(false)
    expect(items.find((entry) => entry.id === 'board')?.path).toBe('/diagnostics/lab?workspace=dental-lab')
    expect(items.find((entry) => entry.id === 'team')?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=team')
  })

  it('keeps dental technicians in assigned production work without exposing management or finance tabs', () => {
    const items = getWorkspaceNavigationGroups('LABORATORY', 'dental_technician').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['board', 'priority', 'materials', 'direct-orders'])
    expect(items.find((entry) => entry.id === 'board')?.path).toBe('/diagnostics/lab?workspace=dental-lab')
    expect(items.find((entry) => entry.id === 'direct-orders')?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=direct_orders')
    expect(items.some((entry) => ['team', 'services', 'direct-inquiries', 'finance', 'shipping'].includes(entry.id))).toBe(false)
  })

  it('gives a dental-lab QC specialist a dedicated QC queue without management tabs', () => {
    const items = getWorkspaceNavigationGroups('LABORATORY', 'qc_specialist').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['board', 'priority', 'materials', 'quality', 'direct-orders'])
    expect(items.find((entry) => entry.id === 'direct-orders')?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=direct_orders')
    expect(items.find((entry) => entry.id === 'board')?.path).toBe('/diagnostics/lab?workspace=dental-lab')
    expect(items.find((entry) => entry.id === 'quality')?.path)
      .toBe('/diagnostics/lab?workspace=dental-lab&tab=quality')
    expect(items.some((entry) => ['team', 'services', 'finance', 'shipping'].includes(entry.id))).toBe(false)
  })

  it('gives a dental-lab finance specialist the finance tab without production controls', () => {
    const items = getWorkspaceNavigationGroups('LABORATORY', 'lab_finance').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['finance'])
  })

  it('shows read-only finance to medical-lab reception because the role grants finance.read', () => {
    const items = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab_reception').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['orders', 'finance'])
  })

  it('keeps a diagnostic finance employee in settlements and analytics without clinical work queues', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_finance').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['finance', 'analytics'])
    expect(items.some((entry) => ['cashier', 'queue', 'referrals', 'results', 'calendar', 'settings'].includes(entry.id))).toBe(false)
  })

  it('keeps diagnostic reception on incoming registrations and permitted read-only finance', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_reception').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['queue', 'referrals', 'finance'])
    expect(items.some((entry) => ['results', 'calendar', 'settings'].includes(entry.id))).toBe(false)
  })

  it('does not expose the diagnostic cashier to an admin with billing read but no billing manage', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_admin').flatMap((entry) => entry.items)
    expect(items.some((entry) => entry.id === 'cashier')).toBe(false)
    expect(items.some((entry) => entry.id === 'settings')).toBe(false)
    expect(items.some((entry) => entry.id === 'team')).toBe(true)
  })

  it('directs diagnostic quality staff to results and analytics, not reception tasks', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_quality').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['results', 'analytics'])
  })

  it('directs radiologists to assigned studies and their results', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'radiologist').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toEqual(['queue', 'referrals', 'results'])
  })

  it('shows read-only settlements to diagnostic-centre reception with finance.read', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_reception').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.id)).toContain('finance')
    expect(items.map((entry) => entry.id)).toContain('queue')
  })

  it('keeps medical-lab operations and finance separate by employee role', () => {
    const technician = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab_technician').flatMap((entry) => entry.items)
    const finance = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab_finance').flatMap((entry) => entry.items)
    const owner = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab_owner').flatMap((entry) => entry.items)
    expect(technician.map((entry) => entry.id)).toEqual(['orders'])
    expect(finance.map((entry) => entry.id)).toEqual(['finance'])
    expect(owner.map((entry) => entry.id)).toEqual(['orders', 'finance', 'team', 'diagnostics-settings'])
    expect(owner.find((entry) => entry.id === 'diagnostics-settings')?.path).toBe('/diagnostics/settings')
  })

  it('exposes the shared staff workspace only to medical-lab management roles with staff.read', () => {
    for (const role of ['medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager']) {
      const items = getWorkspaceNavigationGroups('LABORATORY', role).flatMap((entry) => entry.items)
      expect(items.map((entry) => entry.path)).toContain('/diagnostics/workspace?tab=team')
    }
    for (const role of [
      'medical_lab_reception', 'medical_lab_technician', 'medical_lab_validator',
      'medical_lab_doctor', 'medical_lab_finance', 'medical_lab_quality',
    ]) {
      const items = getWorkspaceNavigationGroups('LABORATORY', role).flatMap((entry) => entry.items)
      expect(items.some((entry) => entry.id === 'team'), role).toBe(false)
    }
  })

  it('keeps the academy team tab URL aligned between sidebar and in-page navigation', () => {
    expect(isWorkspaceNavigationActive(
      '/academy/workspace',
      '?tab=team',
      '/academy/workspace?tab=team',
    )).toBe(true);
    expect(isWorkspaceNavigationActive(
      '/academy/workspace',
      '?tab=team',
      '/academy/workspace?tab=courses',
    )).toBe(false);
  });

  it('shows only implemented Academy courses, learner and team sections', () => {
    const items = getWorkspaceNavigationGroups('ACADEMY', 'academy_owner').flatMap((entry) => entry.items)
    expect(items.map((entry) => entry.path)).toEqual([
      '/academy/workspace?tab=courses',
      '/academy/workspace?tab=students',
      '/academy/workspace?tab=team',
    ])
    expect(items.some((entry) => ['finance', 'content', 'assessments', 'certificates', 'schedule', 'analytics'].includes(entry.id))).toBe(false)
  })

  it('marks query-backed sections active only when their query value matches', () => {
    expect(isWorkspaceNavigationActive('/supplier', '?tab=sales', '/supplier?tab=sales')).toBe(true)
    expect(isWorkspaceNavigationActive('/supplier', '?tab=stock', '/supplier?tab=sales')).toBe(false)
    expect(isWorkspaceNavigationActive('/supplier', '?tab=stock', '/supplier')).toBe(false)
    expect(isWorkspaceNavigationActive('/supplier', '?tab=stock', '/supplier', { matchAllTabs: true })).toBe(true)
    expect(isWorkspaceNavigationActive('/supplier', '?organizationId=org-1', '/supplier')).toBe(true)
  })

  it('does not highlight a dashboard base link when another diagnostic tab is active', () => {
    expect(isWorkspaceNavigationActive('/diagnostics/center', '?tab=finance', '/diagnostics/center')).toBe(false)
    expect(isWorkspaceNavigationActive('/diagnostics/center', '?tab=finance', '/diagnostics/center?tab=finance')).toBe(true)
  })
})


describe('personal workspace home navigation', () => {
  it.each([
    ['superadmin', 'Панель администратора', '/admin'],
    ['support', 'Очередь поддержки', '/help?view=queue'],
    ['patient', 'Кабинет пациента', '/patient-portal'],
    ['student', 'Кабинет студента', '/school'],
    ['job_seeker', 'Карьерный кабинет', '/career'],
    ['соискатель', 'Карьерный кабинет', '/career'],
  ])('resolves the personal destination for %s', (role, title, path) => {
    expect(getPersonalWorkspaceHomeTarget({ role })).toMatchObject({ title, path })
  })

  it('prioritizes the platform role while accepting the user role as a fallback', () => {
    expect(getPersonalWorkspaceHomeTarget({ platformRole: 'support', role: 'patient' })?.path)
      .toBe('/help?view=queue')
    expect(getPersonalWorkspaceHomeTarget({ role: 'patient' })?.path).toBe('/patient-portal')
  })

  it('does not invent a personal destination for ordinary organization users', () => {
    expect(getPersonalWorkspaceHomeTarget({ role: 'doctor' })).toBeNull()
  })
})


describe('canonical role cabinet navigation coverage', () => {
  const clinicRoles = [
    'owner', 'admin', 'manager', 'doctor', 'assistant',
    'receptionist', 'cashier', 'accountant',
  ]

  it.each(clinicRoles)('provides a non-empty clinic menu for %s', (role) => {
    const items = getWorkspaceNavigationGroups('CLINIC', `clinic.${role}`).flatMap((entry) => entry.items)
    expect(items.length, `clinic.${role} must have a role-specific workspace menu`).toBeGreaterThan(0)
  })

  const diagnosticRoles = [
    'diagnostic_owner', 'diagnostic_admin', 'diagnostic_manager', 'diagnostic_operator',
    'radiologist', 'radiology_technician', 'diagnostic_reception',
    'diagnostic_finance', 'diagnostic_quality',
  ]
  it.each(diagnosticRoles)('provides a non-empty diagnostic-center menu for %s', (role) => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', role).flatMap((entry) => entry.items)
    expect(items.length, `${role} must have a role-specific workspace menu`).toBeGreaterThan(0)
  })

  const medicalLabRoles = [
    'medical_lab_owner', 'medical_lab_admin', 'medical_lab_manager',
    'medical_lab_reception', 'medical_lab_technician', 'medical_lab_validator',
    'medical_lab_doctor', 'medical_lab_finance', 'medical_lab_quality',
  ]
  it.each(medicalLabRoles)('provides a non-empty medical-laboratory menu for %s', (role) => {
    const items = getWorkspaceNavigationGroups('LABORATORY', role).flatMap((entry) => entry.items)
    expect(items.length, `${role} must have a role-specific workspace menu`).toBeGreaterThan(0)
  })

  const dentalLabRoles = [
    'dental_lab_owner', 'dental_lab_admin', 'dental_lab_manager', 'lab_coordinator',
    'dental_technician', 'cad_designer', 'ceramist', 'orthodontic_technician',
    'qc_specialist', 'lab_finance',
  ]
  it.each(dentalLabRoles)('provides a non-empty dental-laboratory menu for %s', (role) => {
    const items = getWorkspaceNavigationGroups('LABORATORY', role).flatMap((entry) => entry.items)
    expect(items.length, `${role} must have a role-specific workspace menu`).toBeGreaterThan(0)
  })

  it.each([
    ['SUPPLIER', 'supplier.owner'],
    ['SUPPLIER', 'supplier.manager'],
    ['SUPPLIER', 'supplier.seller'],
    ['LECTURER', 'lecturer'],
    ['ACADEMY', 'academy_owner'],
    ['EMPLOYER', 'employer_owner'],
    ['EMPLOYER', 'employer_recruiter'],
    ['EMPLOYER', 'employer_viewer'],
  ])('provides a non-empty %s menu for %s', (scope, role) => {
    const items = getWorkspaceNavigationGroups(scope, role).flatMap((entry) => entry.items)
    expect(items.length, `${scope} / ${role} must have a role-specific workspace menu`).toBeGreaterThan(0)
  })
})


describe('workspace type labels', () => {
  it.each([
    ['CLINIC', 'clinic.doctor', 'Стоматологическая клиника'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner', 'Диагностический центр'],
    ['LABORATORY', 'medical_lab_owner', 'Медицинская лаборатория'],
    ['LABORATORY', 'medical_lab_technician', 'Медицинская лаборатория'],
    ['LABORATORY', 'dental_lab_owner', 'Зуботехническая лаборатория'],
    ['LABORATORY', 'dental_technician', 'Зуботехническая лаборатория'],
    ['MEDICAL_LABORATORY', 'owner', 'Медицинская лаборатория'],
    ['DENTAL_LABORATORY', 'owner', 'Зуботехническая лаборатория'],
    ['SUPPLIER', 'supplier.manager', 'Поставщик'],
    ['ACADEMY', 'academy.owner', 'Академия'],
    ['EMPLOYER', 'employer.recruiter', 'Работодатель'],
    ['LECTURER', 'lecturer', 'Преподаватель'],
  ])('describes %s / %s as %s', (scopeType, roleKey, expected) => {
    expect(getWorkspaceTypeLabel(scopeType, roleKey)).toBe(expected)
  })

  it.each(['owner', 'manager', 'accountant'])('does not guess the laboratory vertical for the generic %s role', (roleKey) => {
    expect(getWorkspaceTypeLabel('LABORATORY', roleKey)).toBe('Лаборатория')
  })

  it('keeps an ambiguous mixed medical and dental membership at the generic laboratory label', () => {
    expect(getWorkspaceTypeLabel('LABORATORY', 'medical_lab_technician,dental_technician')).toBe('Лаборатория')
  })
})


describe('partner organization settings navigation', () => {
  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_admin'],
    ['LABORATORY', 'medical_lab_owner'],
    ['LABORATORY', 'medical_lab_admin'],
    ['LABORATORY', 'dental_lab_owner'],
    ['LABORATORY', 'dental_lab_admin'],
  ])('shows organization settings to owners and admins of %s / %s', (scope, role) => {
    const items = getWorkspaceNavigationGroups(scope, role).flatMap((entry) => entry.items)
    expect(items.some((item) =>
      item.id === 'diagnostics-settings'
      && item.page === 'diagnostics-settings'
      && item.path === '/diagnostics/settings',
    )).toBe(true)
  })

  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_manager'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_operator'],
    ['LABORATORY', 'medical_lab_technician'],
    ['LABORATORY', 'medical_lab_reception'],
    ['LABORATORY', 'dental_lab_manager'],
    ['LABORATORY', 'dental_technician'],
  ])('does not show organization settings to operational staff %s / %s', (scope, role) => {
    const items = getWorkspaceNavigationGroups(scope, role).flatMap((entry) => entry.items)
    expect(items.some((item) => item.id === 'diagnostics-settings')).toBe(false)
  })
})

describe('diagnostic partner settings navigation', () => {
  it.each(['diagnostic_owner', 'diagnostic_admin'])('does not expose clinic-only settings to %s', (role) => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', role).flatMap((entry) => entry.items)
    expect(items.some((item) => item.id === 'settings')).toBe(false)
    expect(items.some((item) => item.id === 'calendar')).toBe(true)
    expect(items.some((item) => item.id === 'analytics')).toBe(true)
  })
})


describe('diagnostic manager team navigation', () => {
  it('shows the staff section to diagnostic managers who have staff.read', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_manager').flatMap((group) => group.items)
    expect(items.some((item) => item.id === 'team' && item.path === '/diagnostics/workspace?tab=team')).toBe(true)
  })
})


describe('canonical dental-lab route compatibility', () => {
  it('keeps the legacy root route as a single redirect to the scoped laboratory workspace', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/index.tsx'), 'utf8')
    const matches = [...source.matchAll(/<Route path="dental-lab"[^>]*>/g)]

    expect(matches).toHaveLength(1)
    expect(matches[0]?.[0]).toContain('Navigate to="/diagnostics/lab?workspace=dental-lab"')
    expect(source).toContain('<Route path="lab" element={<RequireWorkspaceScope scopeType="LABORATORY">')
  })
})
