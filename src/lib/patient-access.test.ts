import { describe, expect, it } from 'vitest'
import { canReadClinicalPatientChart, canReadPatientBilling } from './patient-access'

describe('clinical patient chart access', () => {
  it('requires both patient-read and medical-read permissions', () => {
    expect(canReadClinicalPatientChart(['patients.read', 'medical.read'], 'DOCTOR', true)).toBe(true)
    expect(canReadClinicalPatientChart(['patient.read', 'medical.read'], 'ADMIN', true)).toBe(true)
    expect(canReadClinicalPatientChart(['patients.read'], 'CASHIER', true)).toBe(false)
    expect(canReadClinicalPatientChart(['medical.read'], 'DOCTOR', true)).toBe(false)
  })
  it('denies backend-excluded operational roles even with a wildcard grant', () => {
    for (const role of ['ASSISTANT', 'MANAGER', 'LAB', 'CASHIER', 'SUPPORT', 'STUDENT', 'PATIENT', 'RECEPTION', 'RECEPTIONIST']) {
      expect(canReadClinicalPatientChart(['*'], role, true)).toBe(false)
    }
  })
  it('denies cashier clinical-chart reads even if unrelated grants are accidentally added', () => {
    expect(canReadClinicalPatientChart(['patients.read', 'billing.read'], 'CASHIER', true)).toBe(false)
    expect(canReadClinicalPatientChart(['patients.read', 'medical.read'], 'CASHIER', true)).toBe(false)
    expect(canReadClinicalPatientChart(['*'], 'CASHIER', true)).toBe(false)
  })
  it('uses a conservative role fallback before permissions load', () => {
    for (const role of ['OWNER', 'DIRECTOR', 'ADMIN', 'DOCTOR', 'SUPERADMIN']) {
      expect(canReadClinicalPatientChart([], role, false)).toBe(true)
    }
    expect(canReadClinicalPatientChart([], 'CASHIER', false)).toBe(false)
    expect(canReadClinicalPatientChart([], 'ASSISTANT', false)).toBe(false)
  })
})


describe('patient billing access independent from clinical chart access', () => {
  it('allows cashier billing permissions without granting a clinical chart', () => {
    expect(canReadPatientBilling(['billing.read'], 'CASHIER', true)).toBe(true)
    expect(canReadPatientBilling(['billing.write'], 'CASHIER', true)).toBe(true)
    expect(canReadClinicalPatientChart(['patients.read', 'billing.read'], 'CASHIER', true)).toBe(false)
  })

  it('does not infer billing access from patient or medical read permissions', () => {
    expect(canReadPatientBilling(['patients.read', 'medical.read'], 'DOCTOR', true)).toBe(false)
  })

  it('keeps the existing safe role fallback while permissions load', () => {
    expect(canReadPatientBilling([], 'CASHIER', false)).toBe(true)
    expect(canReadPatientBilling([], 'OWNER', false)).toBe(true)
    expect(canReadPatientBilling([], 'ASSISTANT', false)).toBe(false)
  })
})
