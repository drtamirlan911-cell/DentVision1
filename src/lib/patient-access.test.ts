import { describe, expect, it } from 'vitest'
import { canReadClinicalPatientChart } from './patient-access'

describe('clinical patient chart access', () => {
  it('requires both patient-read and medical-read permissions', () => {
    expect(canReadClinicalPatientChart(['patients.read', 'medical.read'], 'DOCTOR', true)).toBe(true)
    expect(canReadClinicalPatientChart(['patient.read', 'medical.read'], 'ADMIN', true)).toBe(true)
    expect(canReadClinicalPatientChart(['patients.read'], 'CASHIER', true)).toBe(false)
    expect(canReadClinicalPatientChart(['medical.read'], 'DOCTOR', true)).toBe(false)
  })
  it('denies backend-excluded operational roles even with a wildcard grant', () => {
    for (const role of ['ASSISTANT', 'MANAGER', 'LAB', 'SUPPORT', 'STUDENT', 'PATIENT', 'RECEPTION', 'RECEPTIONIST']) {
      expect(canReadClinicalPatientChart(['*'], role, true)).toBe(false)
    }
  })
  it('allows a cashier only when the resolved scope really includes medical.read', () => {
    expect(canReadClinicalPatientChart(['patients.read', 'billing.read'], 'CASHIER', true)).toBe(false)
    expect(canReadClinicalPatientChart(['patients.read', 'medical.read'], 'CASHIER', true)).toBe(true)
  })
  it('uses a conservative role fallback before permissions load', () => {
    for (const role of ['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'SUPERADMIN']) {
      expect(canReadClinicalPatientChart([], role, false)).toBe(true)
    }
    expect(canReadClinicalPatientChart([], 'CASHIER', false)).toBe(false)
    expect(canReadClinicalPatientChart([], 'ASSISTANT', false)).toBe(false)
  })
})
