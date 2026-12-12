import { describe, expect, it } from 'vitest'
import { diagnosticWorkspaceRoleLabel } from './config'

describe('diagnostic workspace role labels', () => {
  it('uses medical laboratory wording for laboratory owners and staff', () => {
    expect(diagnosticWorkspaceRoleLabel('LAB', 'medical_lab_owner')).toBe('Владелец медицинской лаборатории')
    expect(diagnosticWorkspaceRoleLabel('LAB', 'medical_lab_admin')).toBe('Администратор медицинской лаборатории')
    expect(diagnosticWorkspaceRoleLabel('LAB', 'medical_lab_manager')).toBe('Управляющий медицинской лабораторией')
    expect(diagnosticWorkspaceRoleLabel('LAB', 'medical_lab_technician')).toBe('Сотрудник медицинской лаборатории')
  })

  it('uses diagnostic-centre wording for diagnostic-centre roles', () => {
    expect(diagnosticWorkspaceRoleLabel('CENTER', 'diagnostic_center_owner')).toBe('Владелец диагностического центра')
    expect(diagnosticWorkspaceRoleLabel('CENTER', 'diagnostic_center_admin')).toBe('Администратор диагностического центра')
    expect(diagnosticWorkspaceRoleLabel('CENTER', 'diagnostic_center_manager')).toBe('Управляющий диагностическим центром')
  })

  it('supports the short role keys supplied by older membership records', () => {
    expect(diagnosticWorkspaceRoleLabel('LAB', 'owner')).toBe('Владелец медицинской лаборатории')
    expect(diagnosticWorkspaceRoleLabel('CENTER', 'manager')).toBe('Управляющий диагностическим центром')
  })
})
