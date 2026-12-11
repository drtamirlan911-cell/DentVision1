import { describe, expect, it } from 'vitest'
import {
  buildPlanFromOdontogram,
  normalizeTooth,
  summarizeOdontogram,
  normalizeSurfaceStatus,
  archTeeth,
  getSurfaceDisplayKey,
  getSurfaceTranslationKey,
} from './odontogram'
import { getToothMorphology } from '../components/odontogram/toothMorphology'

describe('odontogram', () => {
  it('does not interpret a missing tooth record as an explicit healthy assessment', () => {
    expect(normalizeTooth(undefined).status).toBeUndefined()
    expect(normalizeTooth(null).status).toBeUndefined()
    expect(normalizeTooth({}).status).toBeUndefined()
    expect(normalizeTooth('healthy').status).toBe('healthy')
    expect(buildPlanFromOdontogram({ 16: {} })).toHaveLength(0)
    expect(summarizeOdontogram({})).toContain('состояние зубов не оценено')
  })

  it('uses incisal and vestibular terminology on anterior teeth while retaining posterior terminology', () => {
    expect(getSurfaceDisplayKey(11, 'O')).toBe('I')
    expect(getSurfaceDisplayKey(13, 'B')).toBe('V')
    expect(getSurfaceDisplayKey(16, 'O')).toBe('O')
    expect(getSurfaceDisplayKey(16, 'B')).toBe('B')
    expect(getSurfaceDisplayKey(53, 'O')).toBe('I')
    expect(getSurfaceDisplayKey(55, 'B')).toBe('B')
    expect(getSurfaceTranslationKey(11, 'O')).toBe('surface_inc')
    expect(getSurfaceTranslationKey(16, 'O')).toBe('surface_occl')
  })

  it('removes contradictory crown-surface findings from absent teeth', () => {
    expect(normalizeTooth({ status: 'missing', surfaces: { O: 'caries' }, diagnosis: 'historical diagnosis' })).toEqual({ status: 'missing', surfaces: {}, diagnosis: 'historical diagnosis', notes: null })
    expect(normalizeTooth({ status: 'extracted', surfaces: { M: 'filled' } }).surfaces).toEqual({})
    expect(normalizeTooth({ status: 'implant', surfaces: { O: 'caries' } }).surfaces).toEqual({})
  })

  it('normalizes legacy hex surfaces to status keys', () => {
    const t = normalizeTooth({
      status: 'healthy',
      surfaces: { O: '#F39C12', M: 'filled' },
    })
    expect(normalizeSurfaceStatus(t.surfaces?.O)).toBe('caries')
    expect(t.surfaces?.M).toBe('filled')
  })

  it('builds plan from caries surfaces, implant gap and failed endo', () => {
    const plan = buildPlanFromOdontogram({
      16: { status: 'healthy', surfaces: { O: 'caries', M: 'caries' } },
      26: { status: 'missing' },
      36: { status: 'endo_fail' },
      11: 'healthy',
    })
    expect(plan.some((p) => p.tooth === '16' && p.procedure.includes('кариеса'))).toBe(true)
    expect(plan.some((p) => p.tooth === '26')).toBe(true)
    expect(plan.some((p) => p.tooth === '36' && p.urgency === 'high')).toBe(true)
    expect(plan.some((p) => p.tooth === '11')).toBe(false)
  })


  it('uses occlusal findings, not an anterior incisal edge, when raising surface-treatment urgency', () => {
    const anterior = buildPlanFromOdontogram({ 11: { surfaces: { O: 'caries', B: 'caries' } } })[0]
    const posterior = buildPlanFromOdontogram({ 16: { surfaces: { O: 'caries', M: 'caries' } } })[0]
    expect(anterior.procedure).toContain('И/В')
    expect(anterior.reason).toContain('I, V')
    expect(anterior.urgency).toBe('medium')
    expect(posterior.procedure).toContain('М/О')
    expect(posterior.urgency).toBe('high')
  })

  it('keeps permanent and primary dentitions anatomically distinct', () => {
    expect(archTeeth('permanent', true)).toEqual([18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28])
    expect(archTeeth('permanent', false)).toEqual([48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38])
    expect(archTeeth('primary', true)).toEqual([55, 54, 53, 52, 51, 61, 62, 63, 64, 65])
    expect(archTeeth('primary', false)).toEqual([85, 84, 83, 82, 81, 71, 72, 73, 74, 75])

    expect(getToothMorphology(11).pattern).toBe('incisor')
    expect(getToothMorphology(13).pattern).toBe('canine')
    expect(getToothMorphology(14).pattern).toBe('premolar1')
    expect(getToothMorphology(15).pattern).toBe('premolar2')
    expect(getToothMorphology(16).pattern).toBe('molarUpper')
    expect(getToothMorphology(46).pattern).toBe('molarLower')

    expect(getToothMorphology(16).roots).toBe(3)
    expect(getToothMorphology(36).roots).toBe(2)
    expect(getToothMorphology(18).roots).toBe(3)
    expect(getToothMorphology(48).roots).toBe(2)
  })

  it('summarizes anterior findings with incisal/vestibular names for AI', () => {
    const s = summarizeOdontogram({ 11: { surfaces: { O: 'caries', B: 'filled' } } })
    expect(s).toContain('I=Кариес')
    expect(s).toContain('V=Пломба')
  })

  it('summarizes odontogram for AI', () => {
    const s = summarizeOdontogram({ 46: { status: 'implant' }, 15: { status: 'endo_ok', surfaces: { D: 'filled' } } }, 'Тест')
    expect(s).toContain('Тест')
    expect(s).toContain('46')
    expect(s).toContain('Имплант')
    expect(s).toContain('Эндо ✓')
  })
})
