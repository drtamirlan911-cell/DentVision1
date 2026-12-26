import { describe, expect, it } from 'vitest'
import {
  getPersonalWorkspaceHomeTarget,
  getWorkspaceNavigationGroups,
} from './workspaceNavigation'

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
