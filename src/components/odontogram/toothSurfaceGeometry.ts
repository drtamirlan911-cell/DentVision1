import type { SurfaceKey } from '@/lib/odontogram'
import type { RootPattern } from './toothMorphology'

export interface OcclusalSurfaceZone {
  cx: number
  cy: number
  rx: number
  ry: number
}

export type OcclusalSurfaceZones = Record<SurfaceKey, OcclusalSurfaceZone>

function fdiQuadrant(toothNumber: number): 1 | 2 | 3 | 4 {
  const raw = Math.floor(toothNumber / 10)
  const quadrant = raw > 4 ? raw - 4 : raw
  return (quadrant >= 1 && quadrant <= 4 ? quadrant : 1) as 1 | 2 | 3 | 4
}

/** Lower-arch teeth are mirrored so their incisal/cuspal edge faces the opposing arch. */
export function shouldFlipOcclusalTooth(toothNumber: number): boolean {
  return fdiQuadrant(toothNumber) >= 3
}

/**
 * Surface markers for the 40×40 occlusal drawing.
 * Persisted slots remain M/O/D/B/L. On anterior teeth O is displayed as I
 * (incisal edge/cusp) and B as V (labial/vestibular) by the shared label helper.
 */
export function getOcclusalSurfaceZones(
  toothNumber: number,
  pattern: RootPattern,
): OcclusalSurfaceZones {
  const quadrant = fdiQuadrant(toothNumber)
  const mesialOnRight = quadrant === 1 || quadrant === 4
  const anterior = pattern === 'incisor' || pattern === 'canine'
  const isMolar = pattern === 'molarUpper' || pattern === 'molarLower'
  const edgeX = pattern === 'incisor' ? 15 : pattern === 'canine' ? 14 : isMolar ? 8 : 11
  const mesialX = mesialOnRight ? 40 - edgeX : edgeX
  const distalX = mesialOnRight ? edgeX : 40 - edgeX

  const contact = {
    M: { cx: mesialX, cy: 20, rx: anterior ? 1.8 : 2.4, ry: 5.2 },
    D: { cx: distalX, cy: 20, rx: anterior ? 1.8 : 2.4, ry: 5.2 },
  }

  if (pattern === 'incisor') {
    return {
      ...contact,
      O: { cx: 20, cy: 30, rx: 5.7, ry: 1.9 },
      B: { cx: 20, cy: 14.5, rx: 4.5, ry: 4.6 },
      L: { cx: 20, cy: 24, rx: 3.8, ry: 3.1 },
    }
  }

  if (pattern === 'canine') {
    return {
      ...contact,
      O: { cx: 20, cy: 8.3, rx: 2.8, ry: 2.8 },
      B: { cx: 20, cy: 17, rx: 4.8, ry: 5.0 },
      L: { cx: 20, cy: 27.2, rx: 3.5, ry: 3.4 },
    }
  }

  const edge = isMolar ? 8.2 : 10
  return {
    ...contact,
    O: { cx: 20, cy: 20, rx: isMolar ? 4.5 : 3.8, ry: isMolar ? 4.0 : 3.5 },
    B: { cx: 20, cy: edge, rx: isMolar ? 5.2 : 4.0, ry: isMolar ? 3.2 : 2.6 },
    L: { cx: 20, cy: 40 - edge, rx: isMolar ? 5.2 : 4.0, ry: isMolar ? 3.2 : 2.6 },
  }
}
