import { describe, expect, it } from 'vitest'
import { getClinicFinanceRoleRedirect, isPartnerSharedPageAllowed, isPublicGuestCatalogueRoute, isScopedWorkspaceRouteAllowed } from './RequirePage'

describe('clinic finance role destinations', () => {
  it('keeps accountant and cashier entry points distinct', () => {
    expect(getClinicFinanceRoleRedirect('cashier', 'CLINIC', 'clinic.accountant')).toBe('/crm/finance')
    expect(getClinicFinanceRoleRedirect('finance', 'CLINIC', 'clinic.cashier')).toBe('/crm/cashier')
    expect(getClinicFinanceRoleRedirect('cashier', 'CLINIC', 'clinic.cashier')).toBeNull()
    expect(getClinicFinanceRoleRedirect('finance', 'CLINIC', 'clinic.accountant')).toBeNull()
  })

  it('does not apply clinic finance redirects outside a clinic workspace', () => {
    expect(getClinicFinanceRoleRedirect('cashier', 'SUPPLIER', 'clinic.accountant')).toBeNull()
    expect(getClinicFinanceRoleRedirect('finance', 'ACADEMY', 'clinic.cashier')).toBeNull()
  })
})

describe('partner workspace route authorization', () => {
  it('allows a supplier cabinet only in the active supplier organization', () => {
    expect(isScopedWorkspaceRouteAllowed('supplier', 'SUPPLIER')).toBe(true)
    expect(isScopedWorkspaceRouteAllowed('supplier', 'SUPPLIER_COMPANY')).toBe(true)
    expect(isScopedWorkspaceRouteAllowed('supplier', 'CLINIC')).toBe(false)
    expect(isScopedWorkspaceRouteAllowed('supplier', 'EMPLOYER')).toBe(false)
    expect(isScopedWorkspaceRouteAllowed('supplier', null)).toBe(false)
  })

  it('allows the lecturer workspace only in an active lecturer context', () => {
    expect(isScopedWorkspaceRouteAllowed('school', 'LECTURER')).toBe(true)
    expect(isScopedWorkspaceRouteAllowed('school', 'ACADEMY')).toBe(false)
    expect(isScopedWorkspaceRouteAllowed('school', 'CLINIC')).toBe(false)
  })

  it('allows diagnostic finance only at settlements and analytics, not clinical cashier routes', () => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'DIAGNOSTIC_CENTER', 'diagnostic_finance',
      '/diagnostics/center', '?tab=finance',
    )).toBe(true)
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'DIAGNOSTIC_CENTER', 'diagnostic_finance',
      '/diagnostics/center', '?tab=cashier',
    )).toBe(false)
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-statistics', 'DIAGNOSTIC_CENTER', 'diagnostic_finance',
      '/diagnostics/statistics', '',
    )).toBe(true)
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'DIAGNOSTIC_CENTER', 'diagnostic_reception',
      '/diagnostics/results', '',
    )).toBe(false)
  })

  it.each([
    ['dental_lab_owner', '?workspace=dental-lab'],
    ['dental_lab_admin', '?workspace=dental-lab'],
    ['dental_lab_manager', '?workspace=dental-lab'],
  ])('allows the canonical dental-lab home route for %s', (roleKey, search) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'LABORATORY', roleKey,
      '/diagnostics/lab', search,
    )).toBe(true)
  })

  it('does not let a medical-lab membership open another laboratory type at its home path', () => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'LABORATORY', 'medical_lab_technician',
      '/diagnostics/lab', '?workspace=dental-lab',
    )).toBe(false)
  })

  it('allows QC specialists into the dental-lab QC queue but not into another role tab', () => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'LABORATORY', 'qc_specialist',
      '/diagnostics/lab', '?workspace=dental-lab&tab=quality',
    )).toBe(true)
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics', 'LABORATORY', 'dental_technician',
      '/diagnostics/lab', '?workspace=dental-lab&tab=quality',
    )).toBe(false)
  })


  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_operator'],
    ['LABORATORY', 'medical_lab_owner'],
    ['LABORATORY', 'medical_lab_technician'],
    ['LABORATORY', 'dental_lab_owner'],
    ['LABORATORY', 'dental_technician'],
  ])('keeps receiving workspace %s / %s from clinic-side referral creation', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-referral-create', scopeType, roleKey,
      '/diagnostics/referrals/new', '',
    )).toBe(false)
  })

  it('keeps inbound referral lists and existing referral details available to diagnostic staff', () => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-referrals', 'DIAGNOSTIC_CENTER', 'diagnostic_operator',
      '/diagnostics/referrals', '',
    )).toBe(true)
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-referrals', 'DIAGNOSTIC_CENTER', 'diagnostic_operator',
      '/diagnostics/referrals/referral-123', '',
    )).toBe(true)
  })

  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_admin'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_manager'],
    ['DIAGNOSTIC_CENTER', 'radiologist'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_quality'],
  ])('allows results only for diagnostic-center roles with an explicit results menu item: %s / %s', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-results', scopeType, roleKey,
      '/diagnostics/results', '',
    )).toBe(true)
  })

  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_operator'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_reception'],
    ['LABORATORY', 'medical_lab_owner'],
    ['LABORATORY', 'medical_lab_admin'],
    ['LABORATORY', 'medical_lab_technician'],
    ['LABORATORY', 'medical_lab_validator'],
    ['LABORATORY', 'dental_lab_owner'],
    ['LABORATORY', 'dental_lab_admin'],
    ['LABORATORY', 'dental_technician'],
  ])('does not grant the shared results screen without a partner menu entry: %s / %s', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-results', scopeType, roleKey,
      '/diagnostics/results', '',
    )).toBe(false)
  })

  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_owner'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_admin'],
    ['LABORATORY', 'medical_lab_owner'],
    ['LABORATORY', 'medical_lab_admin'],
    ['LABORATORY', 'dental_lab_owner'],
    ['LABORATORY', 'dental_lab_admin'],
  ])('allows owners and organization admins to view partner profile settings for %s / %s', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-settings', scopeType, roleKey,
      '/diagnostics/settings', '',
    )).toBe(true)
  })

  it.each([
    ['DIAGNOSTIC_CENTER', 'diagnostic_operator'],
    ['DIAGNOSTIC_CENTER', 'diagnostic_manager'],
    ['LABORATORY', 'medical_lab_technician'],
    ['LABORATORY', 'medical_lab_reception'],
    ['LABORATORY', 'dental_technician'],
    ['LABORATORY', 'dental_lab_manager'],
  ])('does not expose organization profile settings to operational staff %s / %s', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-settings', scopeType, roleKey,
      '/diagnostics/settings', '',
    )).toBe(false)
  })

  it.each([
    ['MEDICAL_LAB', 'medical_lab_owner'],
    ['MEDICAL_LABORATORY', 'medical_lab_admin'],
    ['DENTAL_LAB', 'dental_lab_owner'],
    ['DENTAL_LABORATORY', 'dental_lab_admin'],
  ])('supports explicit laboratory scope aliases for %s / %s', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-settings', scopeType, roleKey,
      '/diagnostics/settings', '',
    )).toBe(true)
  })

  it.each([
    ['MEDICAL_LAB', 'dental_lab_owner'],
    ['MEDICAL_LABORATORY', 'dental_lab_admin'],
    ['DENTAL_LAB', 'medical_lab_owner'],
    ['DENTAL_LABORATORY', 'medical_lab_admin'],
  ])('rejects mismatched organization types for settings: %s / %s', (scopeType, roleKey) => {
    expect(isScopedWorkspaceRouteAllowed(
      'diagnostics-settings', scopeType, roleKey,
      '/diagnostics/settings', '',
    )).toBe(false)
  })

  it('allows an employer cabinet only in employer or explicitly supported clinic context', () => {
    expect(isScopedWorkspaceRouteAllowed('employer', 'EMPLOYER')).toBe(true)
    expect(isScopedWorkspaceRouteAllowed('employer', 'CLINIC')).toBe(true)
    expect(isScopedWorkspaceRouteAllowed('employer', 'SUPPLIER')).toBe(false)
    expect(isScopedWorkspaceRouteAllowed('employer', null)).toBe(false)
  })

  it('does not turn partner context into access to unrelated pages', () => {
    expect(isScopedWorkspaceRouteAllowed('admin', 'SUPPLIER')).toBe(false)
    expect(isScopedWorkspaceRouteAllowed('crm/patients', 'EMPLOYER')).toBe(false)
  })
})
describe('partner workspace shared-page authorization', () => {
  it('does not inherit global or clinic inventory access inside a supplier workspace', () => {
    expect(isPartnerSharedPageAllowed('inventory', 'SUPPLIER', ['inventory.read'])).toBe(false)
    expect(isPartnerSharedPageAllowed('inventory', 'SUPPLIER', ['inventory.manage'])).toBe(false)
  })

  it('allows shared marketplace and learning only from active-workspace grants', () => {
    expect(isPartnerSharedPageAllowed('shop', 'SUPPLIER', ['shop.read'])).toBe(true)
    expect(isPartnerSharedPageAllowed('shop', 'EMPLOYER', ['jobs.read'])).toBe(false)
    expect(isPartnerSharedPageAllowed('shop', 'LECTURER', ['academy.read'])).toBe(false)
    expect(isPartnerSharedPageAllowed('school', 'ACADEMY', ['academy.read'])).toBe(true)
    expect(isPartnerSharedPageAllowed('jobs', 'EMPLOYER', ['jobs.read'])).toBe(true)
  })

  it('keeps personal account surfaces available in partner contexts', () => {
    expect(isPartnerSharedPageAllowed('profile', 'EMPLOYER', [])).toBe(true)
    expect(isPartnerSharedPageAllowed('settings', 'SUPPLIER', [])).toBe(true)
  })
})


describe('public Academy catalogue route', () => {
  it('allows the catalogue and published course preview while keeping personal routes private', () => {
    expect(isPublicGuestCatalogueRoute('school', '/school')).toBe(true)
    expect(isPublicGuestCatalogueRoute('school', '/school/')).toBe(true)
    expect(isPublicGuestCatalogueRoute('school', '/school/course/course-123')).toBe(true)
    expect(isPublicGuestCatalogueRoute('school', '/school/course/course-123/')).toBe(true)
    expect(isPublicGuestCatalogueRoute('school', '/school/my-learning')).toBe(false)
    expect(isPublicGuestCatalogueRoute('school', '/school/workspace')).toBe(false)
    expect(isPublicGuestCatalogueRoute('school', '/school/course')).toBe(false)
    expect(isPublicGuestCatalogueRoute('crm/patients', '/crm/patients')).toBe(false)
  })
})
