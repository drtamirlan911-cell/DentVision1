import { describe, expect, it } from 'vitest'
import { canManagePatientPhotos, getPatientPhotoToothNumber, parsePatientPhotoToothNumber } from './patient-photo'

describe('patient photo tooth association', () => {
  it('accepts valid permanent and primary FDI numbers', () => {
    expect(parsePatientPhotoToothNumber('16')).toBe(16)
    expect(parsePatientPhotoToothNumber(48)).toBe(48)
    expect(parsePatientPhotoToothNumber('55')).toBe(55)
    expect(parsePatientPhotoToothNumber(85)).toBe(85)
  })

  it('rejects invalid, incomplete and non-numeric tooth numbers', () => {
    expect(parsePatientPhotoToothNumber('19')).toBeNull()
    expect(parsePatientPhotoToothNumber('49')).toBeNull()
    expect(parsePatientPhotoToothNumber('5')).toBeNull()
    expect(parsePatientPhotoToothNumber('abc')).toBeNull()
    expect(parsePatientPhotoToothNumber(null)).toBeNull()
  })

  it('reads the validated tooth number from image metadata', () => {
    expect(getPatientPhotoToothNumber({ category: 'xray', toothNumber: '26' })).toBe(26)
    expect(getPatientPhotoToothNumber({ category: 'smile' })).toBeNull()
    expect(getPatientPhotoToothNumber(null)).toBeNull()
  })
})


describe('canManagePatientPhotos', () => {
  it('requires chart-read and patient-write permissions', () => {
    expect(canManagePatientPhotos(['patients.read', 'medical.read', 'patients.write'], 'DOCTOR', true, false)).toBe(true)
    expect(canManagePatientPhotos(['patient.read', 'medical.read', 'patient.write'], 'ADMIN', true, false)).toBe(true)
    expect(canManagePatientPhotos(['*'], 'SUPERADMIN', true, false)).toBe(true)
  })
  it('does not grant photo writes to directory-only or clinical-read-only users', () => {
    expect(canManagePatientPhotos(['patients.read', 'billing.read', 'billing.write'], 'CASHIER', true, false)).toBe(false)
    expect(canManagePatientPhotos(['patients.read', 'medical.read'], 'DOCTOR', true, false)).toBe(false)
    expect(canManagePatientPhotos(['patients.read', 'medical.read', 'patient.write'], 'ASSISTANT', true, false)).toBe(false)
  })
  it('uses a conservative clinical-role fallback while permissions are loading', () => {
    expect(canManagePatientPhotos([], 'DOCTOR', false, false)).toBe(true)
    expect(canManagePatientPhotos([], 'OWNER', false, false)).toBe(true)
    expect(canManagePatientPhotos([], 'CASHIER', false, false)).toBe(false)
    expect(canManagePatientPhotos([], 'ASSISTANT', false, false)).toBe(false)
  })
  it('never exposes photo write controls in a read-only workspace', () => {
    expect(canManagePatientPhotos(['*'], 'SUPERADMIN', true, true)).toBe(false)
  })
})
