import { describe, expect, it } from 'vitest'
import { getRegistrationOrganizationHome, resolveRegistrationOrganizationType } from './registrationIntent'

describe('registration organization intent', () => {
  it.each([
    ['owner', 'clinic'],
    ['lab', 'dental_lab'],
    ['dental_lab', 'dental_lab'],
    ['medical_lab', 'medical_lab'],
    ['diagnostic_center', 'diagnostic_center'],
    ['supplier', 'supplier'],
    ['academy', 'academy'],
    ['employer', 'employer'],
  ] as const)('maps %s to its own organization type', (role, expected) => {
    expect(resolveRegistrationOrganizationType(role)).toBe(expected)
  })

  it('normalizes role casing and surrounding whitespace', () => {
    expect(resolveRegistrationOrganizationType('  MEDICAL_LAB ')).toBe('medical_lab')
  })

  it('does not guess the vertical for a generic or unknown laboratory role', () => {
    expect(resolveRegistrationOrganizationType('laboratory')).toBeNull()
    expect(resolveRegistrationOrganizationType('unknown')).toBeNull()
  })

  it.each([
    ['clinic', '/crm/schedule'],
    ['dental_lab', '/diagnostics/lab?workspace=dental-lab'],
    ['medical_lab', '/diagnostics/lab?workspace=medical-lab'],
    ['diagnostic_center', '/diagnostics/center'],
    ['supplier', '/supplier'],
    ['academy', '/academy/workspace'],
    ['employer', '/employer'],
  ] as const)('resolves the canonical first destination for %s', (type, path) => {
    expect(getRegistrationOrganizationHome(type)).toBe(path)
  })
})
