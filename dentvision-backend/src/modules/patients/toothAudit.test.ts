import { describe, expect, it } from 'vitest'
import { diffToothMaps, getToothMapForSync, hasOnlyValidFdiToothKeys, hasToothMapUpdate } from './toothAudit.js'

describe('hasToothMapUpdate', () => {
  it('supports canonical, nested and explicit clear payloads', () => {
    expect(hasToothMapUpdate({ teeth: {} })).toBe(true)
    expect(hasToothMapUpdate({ medicalHistory: { teeth: {} } })).toBe(true)
    expect(hasToothMapUpdate({ medicalHistory: null })).toBe(true)
    expect(hasToothMapUpdate({ medicalHistory: { allergies: ['latex'] } })).toBe(false)
    expect(hasToothMapUpdate({ notes: 'unrelated' })).toBe(false)
  })
})

describe('diffToothMaps', () => {
  it('records the FDI tooth and before/after status and surface changes', () => {
    expect(diffToothMaps(
      { 16: { status: 'healthy', surfaces: {} } },
      { 16: { status: 'caries', surfaces: { O: 'caries' } } },
    )).toEqual([{
      tooth: 16,
      changedFields: ['status', 'surfaces'],
      before: { status: 'healthy', surfaces: {}, hasDiagnosis: false, hasNote: false },
      after: { status: 'caries', surfaces: { O: 'caries' }, hasDiagnosis: false, hasNote: false },
    }])
  })

  it('records added and cleared teeth', () => {
    const changes = diffToothMaps({ 16: { status: 'crown' } }, { 26: { status: 'caries' } })
    expect(changes.map((change) => change.tooth)).toEqual([16, 26])
    expect(changes[0].after).toBeNull()
    expect(changes[1].before).toBeNull()
  })

  it('records that a note changed without copying its clinical text to audit metadata', () => {
    const changes = diffToothMaps(
      { 16: { notes: 'Sensitive previous note' } },
      { 16: { notes: 'Sensitive replacement note' } },
    )
    expect(changes[0].changedFields).toEqual(['note'])
    expect(JSON.stringify(changes)).not.toContain('Sensitive')
  })

  it('detects a diagnosis replacement while keeping the text out of the audit payload', () => {
    const changes = diffToothMaps(
      { 16: { diagnosis: 'K02.1' } },
      { 16: { diagnosis: 'K02.2' } },
    )
    expect(changes[0].changedFields).toEqual(['diagnosis'])
    expect(JSON.stringify(changes)).not.toContain('K02.')
  })

  it('ignores unchanged teeth and invalid FDI keys', () => {
    expect(diffToothMaps(
      { 16: { status: 'crown' }, 99: { status: 'caries' } },
      { 16: { status: 'crown' }, 99: { status: 'filled' } },
    )).toEqual([])
  })
})


describe('getToothMapForSync', () => {
  it('extracts the canonical map from top-level and nested legacy updates', () => {
    const topLevel = { teeth: { 16: { status: 'caries' } } }
    const nested = { medicalHistory: { teeth: { 26: { status: 'crown' } } } }
    expect(getToothMapForSync(topLevel, { teeth: topLevel.teeth })).toEqual(topLevel.teeth)
    expect(getToothMapForSync(nested, { teeth: nested.medicalHistory.teeth })).toEqual(nested.medicalHistory.teeth)
  })

  it('turns explicit history clears and empty maps into an empty canonical map', () => {
    expect(getToothMapForSync({ medicalHistory: null }, {})).toEqual({})
    expect(getToothMapForSync({ teeth: {} }, { teeth: {} })).toEqual({})
    expect(getToothMapForSync({ medicalHistory: { teeth: null } }, { teeth: null })).toEqual({})
  })

  it('does not treat unrelated or malformed values as a request to erase tooth rows', () => {
    expect(getToothMapForSync({ notes: 'unrelated' }, { notes: 'unrelated' })).toBeUndefined()
    expect(getToothMapForSync({ medicalHistory: { teeth: 'not-a-map' } }, { teeth: 'not-a-map' })).toBeUndefined()
    expect(getToothMapForSync({ medicalHistory: { teeth: [] } }, { teeth: [] })).toBeUndefined()
  })
})


describe('hasOnlyValidFdiToothKeys', () => {
  it('accepts valid permanent and primary FDI keys, including mixed dentition', () => {
    expect(hasOnlyValidFdiToothKeys({ 11: {}, 48: {}, 55: {}, 85: {} })).toBe(true)
    expect(hasOnlyValidFdiToothKeys({})).toBe(true)
  })

  it('rejects the entire map when any key is invalid or non-canonical', () => {
    expect(hasOnlyValidFdiToothKeys({ 16: {}, 19: {} })).toBe(false)
    expect(hasOnlyValidFdiToothKeys({ 16: {}, 99: {} })).toBe(false)
    expect(hasOnlyValidFdiToothKeys({ '016': {} })).toBe(false)
    expect(hasOnlyValidFdiToothKeys({ notATooth: {} })).toBe(false)
  })
})
