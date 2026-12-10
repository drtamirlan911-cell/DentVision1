import { describe, expect, it } from 'vitest'
import { getPatientPhotoToothNumber, parsePatientPhotoToothNumber } from './patient-photo'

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
