import { describe, expect, it } from 'vitest'
import { getOcclusalSurfaceZones, shouldFlipOcclusalTooth } from './toothSurfaceGeometry'

describe('occlusal surface geometry', () => {
  it('places anterior incisal and vestibular findings in distinct anatomical zones', () => {
    const incisor = getOcclusalSurfaceZones(11, 'incisor')
    const canine = getOcclusalSurfaceZones(13, 'canine')

    expect(incisor.O.cy).toBeGreaterThan(incisor.B.cy)
    expect(incisor.O.ry).toBeLessThan(incisor.B.ry)
    expect(canine.O.cy).toBeLessThan(canine.B.cy)
    expect(canine.O.ry).toBeLessThan(canine.B.ry)
  })

  it('orients mesial and distal contact zones toward the interproximal midline in all FDI quadrants', () => {
    for (const tooth of [16, 26, 36, 46, 55, 65, 75, 85]) {
      const zones = getOcclusalSurfaceZones(tooth, 'molarUpper')
      const quadrant = Math.floor(tooth / 10) % 4 || 4
      if (quadrant === 1 || quadrant === 4) {
        expect(zones.M.cx).toBeGreaterThan(zones.D.cx)
      } else {
        expect(zones.M.cx).toBeLessThan(zones.D.cx)
      }
    }
  })

  it('mirrors primary and permanent lower arches while keeping upper arches in the base orientation', () => {
    for (const tooth of [36, 46, 75, 85]) expect(shouldFlipOcclusalTooth(tooth)).toBe(true)
    for (const tooth of [16, 26, 55, 65]) expect(shouldFlipOcclusalTooth(tooth)).toBe(false)
  })

  it('keeps every surface marker inside the 40×40 SVG viewport', () => {
    const teeth = [
      [11, 'incisor'], [13, 'canine'], [16, 'molarUpper'],
      [36, 'molarLower'], [53, 'incisor'], [83, 'canine'],
    ] as const
    for (const [tooth, pattern] of teeth) {
      const zones = getOcclusalSurfaceZones(tooth, pattern)
      for (const zone of Object.values(zones)) {
        expect(zone.cx - zone.rx).toBeGreaterThanOrEqual(0)
        expect(zone.cy - zone.ry).toBeGreaterThanOrEqual(0)
        expect(zone.cx + zone.rx).toBeLessThanOrEqual(40)
        expect(zone.cy + zone.ry).toBeLessThanOrEqual(40)
      }
    }
  })
})
