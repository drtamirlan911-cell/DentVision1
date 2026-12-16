import { describe, expect, it } from 'vitest'
import { getDentalLabAvailableTabs, hasDentalLabRole, resolveDentalLabRoleCapabilities, resolveDentalLabRoleLabel, resolveDentalLabWorkspaceRole, shouldLoadDentalLabProductionDashboard } from './dentalLabWorkspaceRole'

describe('dental-lab role capabilities', () => {
  it('maps canonical owner and manager roles to the full management workspace', () => {
    const owner = resolveDentalLabRoleCapabilities('dental_lab_owner')
    const manager = resolveDentalLabRoleCapabilities('dental_lab_manager')
    expect(owner.canManageQc).toBe(true)
    expect(owner.canPerformQc).toBe(true)
    expect(owner.canManageFinance).toBe(true)
    expect(owner.canReadFinance).toBe(true)
    expect(owner.canManageServices).toBe(true)
    expect(owner.canReadMaterials).toBe(true)
    expect(manager.canManageShipping).toBe(true)
    expect(manager.canReadProduction).toBe(true)
    expect(manager.canReadFinance).toBe(false)
    expect(manager.canManageFinance).toBe(false)
    expect(manager.canManageServices).toBe(false)
    expect(manager.canReadMaterials).toBe(false)
    expect(manager.canConsumeMaterials).toBe(false)
  })

  it('gives a canonical dental technician production and materials only', () => {
    expect(resolveDentalLabRoleCapabilities('dental_lab_technician')).toEqual({
      canManageQc: false,
      canPerformQc: false,
      canManageShipping: false,
      canReadFinance: false,
      canManageFinance: false,
      canManageServices: false,
      canReadMaterials: true,
      canReadProduction: true,
      canConsumeMaterials: true,
      canReadOrders: true,
    })
  })

  it('allows QC specialists to complete quality checks without granting team or finance management', () => {
    const access = resolveDentalLabRoleCapabilities('qc_specialist')
    expect(access).toEqual({
      canManageQc: false,
      canPerformQc: true,
      canManageShipping: false,
      canReadFinance: false,
      canManageFinance: false,
      canManageServices: false,
      canReadMaterials: true,
      canReadProduction: true,
      canConsumeMaterials: false,
      canReadOrders: true,
    })
  })

  it('isolates a finance-only employee from production and shipping without requiring the production dashboard', () => {
    expect(resolveDentalLabRoleCapabilities('lab_finance')).toEqual({
      canManageQc: false,
      canPerformQc: false,
      canManageShipping: false,
      canReadFinance: true,
      canManageFinance: true,
      canManageServices: false,
      canReadMaterials: false,
      canReadProduction: false,
      canConsumeMaterials: false,
      canReadOrders: false,
    })
    expect(shouldLoadDentalLabProductionDashboard('lab_finance')).toBe(false)
    expect(shouldLoadDentalLabProductionDashboard('dental_lab_owner')).toBe(true)
    expect(shouldLoadDentalLabProductionDashboard('courier')).toBe(true)
  })

  it('keeps delivery staff limited to ready and delivered order work', () => {
    expect(resolveDentalLabRoleCapabilities('courier')).toEqual({
      canManageQc: false,
      canPerformQc: false,
      canManageShipping: true,
      canReadFinance: false,
      canManageFinance: false,
      canManageServices: false,
      canReadMaterials: false,
      canReadProduction: false,
      canConsumeMaterials: false,
      canReadOrders: true,
    })
  })

  it('allows an organization-scoped administrator to read finance without payout authority', () => {
    const access = resolveDentalLabRoleCapabilities('dental_lab_admin')
    expect(access.canReadFinance).toBe(true)
    expect(access.canManageFinance).toBe(false)
    expect(access.canManageServices).toBe(true)
    expect(access.canReadMaterials).toBe(true)
  })

  it.each(['dental_lab_admin', 'dental_lab.admin', 'admin'])('keeps %s organization-scoped and read-only for finance', (role) => {
    const access = resolveDentalLabRoleCapabilities(role)
    expect(access.canReadFinance).toBe(true)
    expect(access.canManageFinance).toBe(false)
    expect(access.canManageServices).toBe(true)
    expect(access.canReadMaterials).toBe(true)
  })

  it('keeps dotted branch manager scope separate from organization administration', () => {
    const access = resolveDentalLabRoleCapabilities('dental_lab.manager')
    expect(access.canReadFinance).toBe(false)
    expect(access.canManageFinance).toBe(false)
    expect(access.canManageServices).toBe(false)
    expect(access.canReadMaterials).toBe(false)
    expect(access.canReadProduction).toBe(true)
  })

  it('supports multiple role memberships without discarding either capability', () => {
    expect(hasDentalLabRole('dental_lab_technician,lab_finance', 'lab_finance')).toBe(true)
    const access = resolveDentalLabRoleCapabilities('dental_lab_technician,lab_finance')
    expect(access.canReadProduction).toBe(true)
    expect(access.canManageFinance).toBe(true)
  })
})


  it('keeps service pricing behind organization-scoped management, including direct URL tabs', () => {
    expect(getDentalLabAvailableTabs('dental_lab_owner')).toContain('services');
    expect(getDentalLabAvailableTabs('dental_lab_admin')).toContain('services');

    for (const role of [
      'dental_lab_manager',
      'dental_lab.manager',
      'dental_technician',
      'cad_designer',
      'ceramist',
      'orthodontic_technician',
      'lab_coordinator',
      'qc_specialist',
      'courier',
    ]) {
      expect(getDentalLabAvailableTabs(role), role).not.toContain('services');
    }
  });

  it('never upgrades the active IAM role from the legacy dashboard membership role', () => {
    expect(resolveDentalLabWorkspaceRole('dental_technician', 'dental_lab_owner')).toBe('dental_technician');
    expect(resolveDentalLabWorkspaceRole('', 'dental_lab_owner')).toBe('dental_lab_owner');
  });

describe('dental laboratory role labels', () => {
  it.each([
    ['dental_lab_owner', 'Владелец зуботехнической лаборатории'],
    ['dental_lab_admin', 'Администратор зуботехнической лаборатории'],
    ['dental_lab_manager', 'Управляющий зуботехнической лабораторией'],
    ['lab_manager', 'Управляющий зуботехнической лабораторией'],
    ['qc_specialist', 'Специалист контроля качества'],
    ['lab_finance', 'Финансовый специалист лаборатории'],
    ['dental_technician', 'Зубной техник'],
    ['cad_designer', 'CAD-дизайнер'],
    ['ceramist', 'Керамист'],
    ['orthodontic_technician', 'Ортодонтический техник'],
    ['courier', 'Сотрудник доставки'],
    ['lab_coordinator', 'Координатор зуботехнической лаборатории'],
  ])('labels %s as %s', (role, expected) => {
    expect(resolveDentalLabRoleLabel(role)).toBe(expected);
  });

  it('does not infer owner status for a generic production member', () => {
    expect(resolveDentalLabRoleLabel('production_staff')).toBe('Сотрудник зуботехнической лаборатории');
  });
});
