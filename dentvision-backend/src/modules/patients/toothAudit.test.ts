import { describe, expect, it } from 'vitest'
import { diffToothMaps } from './toothAudit.js'

describe('hasToothMapUpdate', () => {
  it('supports canonical, nested and explicit clear payloads', async () => {
    const { hasToothMapUpdate } = await import('./toothAudit.js')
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
