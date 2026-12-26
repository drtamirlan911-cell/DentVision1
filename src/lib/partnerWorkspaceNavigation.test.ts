import { describe, expect, it } from 'vitest'
import {
  getWorkspaceHomeTarget,
  getWorkspaceNavigationGroups,
  hasExactWorkspaceNavigationTarget,
  shouldShowPartnerWorkspaceHomeShortcut,
} from './workspaceNavigation'

describe('partner workspace navigation clarity', () => {
  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_quality'],
    ['LABORATORY', 'medical_lab_owner'],
    ['LABORATORY', 'medical_lab_finance'],
    ['LABORATORY', 'dental_lab_owner'],
    ['LABORATORY', 'dental_technician'],
    ['EMPLOYER', 'employer_owner'],
    ['PARTNER', 'partner'],
    ['LECTURER', 'lecturer'],
    ['ACADEMY', 'academy_owner'],
  ])('does not add a separate home shortcut when %s / %s already has that destination in the role menu', (scope, role) => {
    const home = getWorkspaceHomeTarget({ scopeType: scope, roleKey: role })
    const groups = getWorkspaceNavigationGroups(scope, role)
    expect(home).not.toBeNull()
    expect(hasExactWorkspaceNavigationTarget(groups, home!.path)).toBe(true)
  })

  it('does not keep a separate overview link for lecturer or Academy when courses is the default screen', () => {
    for (const [scope, role] of [['LECTURER', 'lecturer'], ['ACADEMY', 'academy_owner']]) {
      const home = getWorkspaceHomeTarget({ scopeType: scope, roleKey: role })
      const groups = getWorkspaceNavigationGroups(scope, role)
      expect(hasExactWorkspaceNavigationTarget(groups, home!.path)).toBe(true)
    }
  })

  it('keeps supplier Overview as a pinned cabinet action instead of duplicating it in operational navigation', () => {
    const home = getWorkspaceHomeTarget({ scopeType: 'SUPPLIER', roleKey: 'supplier.owner' })
    const groups = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.owner')
    const items = groups.flatMap((group) => group.items)
    expect(home?.path).toBe('/supplier')
    expect(items.map((item) => item.id)).not.toContain('overview')
    expect(hasExactWorkspaceNavigationTarget(groups, home!.path)).toBe(false)
    expect(shouldShowPartnerWorkspaceHomeShortcut(groups, home!.path, false)).toBe(true)
    expect(shouldShowPartnerWorkspaceHomeShortcut(groups, home!.path, true)).toBe(true)
  })

  it('sends a finance-only diagnostic cashier to settlements, not the patient cashier queue', () => {
    const home = getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic_cashier' })
    const ids = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_cashier')
      .flatMap((entry) => entry.items.map((item) => item.id))
    expect(home?.path).toBe('/diagnostics/center?tab=finance')
    expect(ids).toContain('finance')
    expect(ids).not.toContain('cashier')
  })

  it('retains the cashier link for a combined role that also performs clinical work', () => {
    const ids = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_radiologist,diagnostic_cashier')
      .flatMap((entry) => entry.items.map((item) => item.id))
    expect(ids).toContain('cashier')
  })

  it('groups supplier logistics with company sales conditions, not order execution', () => {
    const groups = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.owner')
    expect(groups.find((group) => group.id === 'supplier-company')?.items.map((item) => item.id))
      .toEqual(['profile', 'delivery'])
    expect(groups.find((group) => group.id === 'supplier-operations')?.items.map((item) => item.id))
      .toEqual(['sales', 'catalog', 'stock', 'returns'])
  })
})


describe('dotted laboratory role navigation compatibility', () => {
  it('keeps medical-lab management and finance destinations for dotted owner roles', () => {
    const groups = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab.owner')
    const home = getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'medical_lab.owner' })
    expect(home?.path).toBe('/diagnostics/lab?workspace=medical-lab')
    expect(groups.find((group) => group.id === 'medical-lab-work')?.items[0]?.path)
      .toBe(home?.path)
    expect(groups.find((group) => group.id === 'medical-lab-finance')?.items[0]?.path)
      .toBe('/diagnostics/lab?workspace=medical-lab&tab=finance')
    expect(groups.find((group) => group.id === 'medical-lab-management')?.items[0]?.path)
      .toBe('/diagnostics/workspace?tab=team')
  })

  it('routes dotted medical finance roles to finance only', () => {
    const groups = getWorkspaceNavigationGroups('LABORATORY', 'medical_lab.finance')
    const home = getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'medical_lab.finance' })
    expect(home?.path).toBe('/diagnostics/lab?workspace=medical-lab&tab=finance')
    expect(groups.map((group) => group.id)).toEqual(['medical-lab-finance'])
  })

  it('keeps branch-scoped dental managers on production and team workflows without organization pricing, finance or shared inventory', () => {
    const items = getWorkspaceNavigationGroups('DENTAL_LAB', 'dental_lab.manager').flatMap((group) => group.items)
    const ids = items.map((item) => item.id)
    expect(ids).toContain('board')
    expect(ids).toContain('team')
    expect(ids).not.toContain('services')
    expect(ids).not.toContain('materials')
    expect(ids).not.toContain('finance')
  })

  it('keeps organization-scoped dental administrators read-only in finance navigation', () => {
    const items = getWorkspaceNavigationGroups('DENTAL_LAB', 'dental_lab.admin').flatMap((group) => group.items)
    expect(items.map((item) => item.id)).toContain('finance')
  })

  it('opens the priority queue for dotted dental technician roles', () => {
    const home = getWorkspaceHomeTarget({ scopeType: 'LABORATORY', roleKey: 'dental_lab.technician' })
    const groups = getWorkspaceNavigationGroups('LABORATORY', 'dental_lab.technician')
    expect(home?.path).toBe('/diagnostics/lab?workspace=dental-lab&tab=priority')
    expect(groups.some((group) => group.items.some((item) => item.path === home?.path))).toBe(true)
  })
})


describe('dotted diagnostic-center role navigation compatibility', () => {
  it('shows the full management menu to a dotted diagnostic owner', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic.owner').flatMap((group) => group.items)
    const home = getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic.owner' })
    expect(home?.path).toBe('/diagnostics/center?tab=worklist')
    expect(items.map((item) => item.id)).toEqual(expect.arrayContaining([
      'queue', 'referrals', 'results', 'calendar', 'analytics', 'team', 'finance',
    ]))
  })

  it('keeps diagnostic admin away from the clinical cashier while exposing permitted management', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic.admin').flatMap((group) => group.items)
    expect(items.map((item) => item.id)).not.toContain('settings')
    expect(items.map((item) => item.id)).toContain('calendar')
    expect(items.map((item) => item.id)).toContain('team')
    expect(items.map((item) => item.id)).not.toContain('cashier')
  })

  it('routes a dotted diagnostic cashier to settlements rather than patient-facing cash collection', () => {
    const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic.cashier').flatMap((group) => group.items)
    const home = getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic.cashier' })
    expect(home?.path).toBe('/diagnostics/center?tab=finance')
    expect(items.map((item) => item.id)).toEqual(['finance', 'analytics'])
    expect(items.map((item) => item.id)).not.toContain('cashier')
  })

  it('does not classify a dotted diagnostic receptionist or operator as a finance-only employee', () => {
    for (const role of ['diagnostic.reception', 'diagnostic.operator']) {
      const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', role).flatMap((group) => group.items)
      expect(items.map((item) => item.id)).toContain('queue')
      expect(items.map((item) => item.id)).not.toContain('settings')
    }
  })
})


describe('employer workspace section navigation', () => {
  it('shows the team section in the shared navigation only to the employer owner', () => {
    const owner = getWorkspaceNavigationGroups('EMPLOYER', 'employer.owner').flatMap((group) => group.items)
    const canonicalOwner = getWorkspaceNavigationGroups('EMPLOYER', 'employer_owner').flatMap((group) => group.items)
    const recruiter = getWorkspaceNavigationGroups('EMPLOYER', 'employer.recruiter').flatMap((group) => group.items)
    const viewer = getWorkspaceNavigationGroups('EMPLOYER', 'employer.viewer').flatMap((group) => group.items)
    expect(owner.find((item) => item.id === 'team')?.path).toBe('/employer?section=team')
    expect(canonicalOwner.find((item) => item.id === 'team')?.path).toBe('/employer?section=team')
    expect(recruiter.some((item) => item.id === 'team')).toBe(false)
    expect(viewer.some((item) => item.id === 'team')).toBe(false)
  })
})


describe('explicit medical-lab scope with generic owner roles', () => {
  it.each(['owner', 'admin', 'manager', 'director'])('exposes medical-lab team navigation to scoped %s roles', (role) => {
    const groups = getWorkspaceNavigationGroups('MEDICAL_LAB', role)
    expect(groups.find((group) => group.id === 'medical-lab-management')?.items[0]?.path)
      .toBe('/diagnostics/workspace?tab=team')
  })

  it('does not infer a medical-lab team for an ambiguous legacy laboratory owner', () => {
    const groups = getWorkspaceNavigationGroups('LABORATORY', 'owner')
    expect(groups.some((group) => group.id === 'medical-lab-management')).toBe(false)
  })

  it('does not expose medical-lab team navigation to a reception role', () => {
    const groups = getWorkspaceNavigationGroups('MEDICAL_LAB', 'reception')
    expect(groups.some((group) => group.id === 'medical-lab-management')).toBe(false)
  })
})


describe('diagnostic partner team visibility by role', () => {
  it('shows team to owner, admin, and branch manager but not operator or quality roles', () => {
    for (const role of ['diagnostic_owner', 'diagnostic_admin', 'diagnostic_manager']) {
      const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', role).flatMap((group) => group.items)
      expect(items.some((item) => item.id === 'team')).toBe(true)
    }
    for (const role of ['diagnostic_operator', 'diagnostic_reception', 'diagnostic_quality']) {
      const items = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', role).flatMap((group) => group.items)
      expect(items.some((item) => item.id === 'team')).toBe(false)
    }
  })
})


describe('partner workspace navigation uniqueness', () => {
  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_admin'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_manager'],
    ['DIAGNOSTIC_CENTER', 'diagnostic.cashier'],
    ['DIAGNOSTIC_CENTER', 'cashier'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_reception'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_operator'],
    ['LABORATORY', 'medical_lab.owner'],
    ['LABORATORY', 'medical_lab.finance'],
    ['LABORATORY', 'dental_lab.owner'],
    ['LABORATORY', 'dental_lab.technician'],
    ['SUPPLIER', 'supplier.owner'],
    ['SUPPLIER', 'supplier.manager'],
    ['SUPPLIER_COMPANY', 'supplier.seller'],
    ['EMPLOYER', 'employer.owner'],
    ['EMPLOYER', 'employer.recruiter'],
    ['EMPLOYER', 'employer.viewer'],
    ['LECTURER', 'lecturer'],
    ['ACADEMY', 'academy_owner'],
    ['PARTNER', 'partner'],
  ])('has unique visible section IDs and destinations for %s / %s', (scope, role) => {
    const items = getWorkspaceNavigationGroups(scope, role).flatMap((group) => group.items)
    const ids = items.map((item) => item.id)
    const destinations = items.map((item) => item.path)
    expect(new Set(ids).size, 'duplicate section IDs').toBe(ids.length)
    expect(new Set(destinations).size, 'duplicate navigation destinations').toBe(destinations.length)
  })
})


describe('explicit medical and dental laboratory scope aliases', () => {
  it.each([
    ['MEDICAL_LAB', 'medical_lab.owner', '/diagnostics/lab?workspace=medical-lab'],
    ['MEDICAL_LABORATORY', 'medical_lab.owner', '/diagnostics/lab?workspace=medical-lab'],
    ['DENTAL_LAB', 'dental_lab.technician', '/diagnostics/lab?workspace=dental-lab&tab=priority'],
    ['DENTAL_LABORATORY', 'dental_lab.technician', '/diagnostics/lab?workspace=dental-lab&tab=priority'],
  ])('resolves %s / %s to the correct workspace and a visible navigation destination', (scope, role, expectedPath) => {
    const home = getWorkspaceHomeTarget({ scopeType: scope, roleKey: role })
    const items = getWorkspaceNavigationGroups(scope, role).flatMap((group) => group.items)

    expect(home?.path).toBe(expectedPath)
    expect(home?.label).toMatch(/лаборатори/i)
    expect(items.some((item) => item.path === expectedPath)).toBe(true)
    expect(new Set(items.map((item) => item.path)).size).toBe(items.length)
  })

  it('does not open medical team controls for an unrelated dental role', () => {
    const items = getWorkspaceNavigationGroups('DENTAL_LAB', 'dental_lab.technician')
      .flatMap((group) => group.items)
    expect(items.some((item) => item.id === 'team' && item.path === '/diagnostics/workspace?tab=team')).toBe(false)
  })
})


describe('pinned partner home shortcut', () => {
  it('keeps the return action visible outside the active workspace, even when the role menu owns the same destination', () => {
    const groups = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_owner')
    const home = getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic_owner' })
    expect(hasExactWorkspaceNavigationTarget(groups, home!.path)).toBe(true)
    expect(shouldShowPartnerWorkspaceHomeShortcut(groups, home!.path, false)).toBe(true)
  })

  it('suppresses the duplicate pinned action while the matching workspace route is already active', () => {
    const groups = getWorkspaceNavigationGroups('DIAGNOSTIC_CENTER', 'diagnostic_owner')
    const home = getWorkspaceHomeTarget({ scopeType: 'DIAGNOSTIC_CENTER', roleKey: 'diagnostic_owner' })
    expect(shouldShowPartnerWorkspaceHomeShortcut(groups, home!.path, true)).toBe(false)
  })

  it('pins Supplier Overview independently from the role-specific operational links', () => {
    const groups = getWorkspaceNavigationGroups('SUPPLIER', 'supplier.owner')
    const home = getWorkspaceHomeTarget({ scopeType: 'SUPPLIER', roleKey: 'supplier.owner' })
    const items = groups.flatMap((group) => group.items)
    expect(home?.path).toBe('/supplier')
    expect(home?.label).toBe('Обзор компании')
    expect(items.some((item) => item.id === 'overview')).toBe(false)
    expect(items.map((item) => item.id)).toEqual(expect.arrayContaining(['sales', 'catalog', 'stock', 'returns']))
    expect(hasExactWorkspaceNavigationTarget(groups, home!.path)).toBe(false)
    expect(shouldShowPartnerWorkspaceHomeShortcut(groups, home!.path, true)).toBe(true)
    expect(shouldShowPartnerWorkspaceHomeShortcut(groups, home!.path, false)).toBe(true)
  })
})
