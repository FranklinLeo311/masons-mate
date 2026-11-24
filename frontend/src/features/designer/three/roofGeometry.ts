/**
 * Roof geometry over the top floor's exterior walls (pure, no React): gable, hip, shed (single slope) and flat
 * concrete roofs with overhang, brick gable / shed end walls, fascia boards along the eaves and a parapet on flat
 * roofs. Works in a ridge-aligned frame (u along the ridge, v across it) and maps back to world metres.
 */
import type { DesignRoof } from '../../../api/types'
import type { BoxTransform } from '../../../components/three/InstancedBoxes'
import type { RoofBase } from './buildHouse'

const MM_TO_M = 0.001
const FASCIA_HEIGHT_MM = 180
const FASCIA_THICKNESS_MM = 25
const PARAPET_HEIGHT_MM = 450
const PARAPET_THICKNESS_MM = 110

export interface RoofGeometry {
  /** Roof covering triangles (x, y, z per vertex, metres). */
  cover: number[]
  /** Brick gable / shed end triangles (metres). */
  ends: number[]
  /** Fascia boards and, for flat roofs, the slab and parapets. */
  boards: BoxTransform[]
  concrete: BoxTransform[]
  parapets: BoxTransform[]
}

/** Covering colour by price-book code (shingles, clay tiles, metal, concrete). */
export function roofColor(coveringCode: string, type: DesignRoof['type']): string {
  const code = coveringCode.toLowerCase()
  if (type === 'flat' || code.includes('concrete')) return '#b9b6ae'
  if (code.includes('tile') || code.includes('clay')) return '#a4553a'
  if (code.includes('metal')) return '#5d6f80'
  if (code.includes('shingle')) return '#3d3f42'
  return '#5b3a33'
}

/** Builds the roof pieces for a roof type over `base`. */
export function buildRoof(roof: DesignRoof, base: RoofBase): RoofGeometry {
  const result: RoofGeometry = { cover: [], ends: [], boards: [], concrete: [], parapets: [] }
  if (roof.type === 'none') return result
  const alongX = roof.ridge_axis === 'x' ? true : roof.ridge_axis === 'y' ? false : base.maxX - base.minX >= base.maxY - base.minY
  const u0 = alongX ? base.minX : base.minY, u1 = alongX ? base.maxX : base.maxY
  const v0 = alongX ? base.minY : base.minX, v1 = alongX ? base.maxY : base.maxX
  const overhang = Math.max(0, roof.overhang_mm)
  const eave = base.eaveMm
  const slope = Math.tan((Math.max(3, Math.min(60, roof.pitch_deg)) * Math.PI) / 180)
  const span = v1 - v0, middleV = (v0 + v1) / 2

  /** (u, y, v) in mm -> world (x, y, z) in metres. */
  const world = (u: number, y: number, v: number): number[] => (alongX ? [u * MM_TO_M, y * MM_TO_M, v * MM_TO_M] : [v * MM_TO_M, y * MM_TO_M, u * MM_TO_M])
  /** Appends a triangle to a list. */
  const triangle = (list: number[], ...points: [number, number, number][]) => { for (const [u, y, v] of points) list.push(...world(u, y, v)) }
  /** Appends a quad (two triangles) to a list. */
  const quad = (list: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => { triangle(list, a, b, c); triangle(list, a, c, d) }
  /** A box between u/y/v ranges (mm) as a world transform. */
  const box = (ua: number, ub: number, ya: number, yb: number, va: number, vb: number): BoxTransform => {
    const [x, y, z] = world((ua + ub) / 2, (ya + yb) / 2, (va + vb) / 2)
    const sizeU = Math.abs(ub - ua) * MM_TO_M, sizeY = Math.abs(yb - ya) * MM_TO_M, sizeV = Math.abs(vb - va) * MM_TO_M
    return { position: [x, y, z], size: alongX ? [sizeU, sizeY, sizeV] : [sizeV, sizeY, sizeU], rotationY: 0 }
  }
  /** Fascia board along u at cross position v whose top is at height y. */
  const fasciaAlongU = (v: number, y: number) => result.boards.push(box(u0 - overhang, u1 + overhang, y - FASCIA_HEIGHT_MM, y, v - FASCIA_THICKNESS_MM / 2, v + FASCIA_THICKNESS_MM / 2))
  /** Fascia board along v at position u whose top is at height y. */
  const fasciaAlongV = (u: number, y: number) => result.boards.push(box(u - FASCIA_THICKNESS_MM / 2, u + FASCIA_THICKNESS_MM / 2, y - FASCIA_HEIGHT_MM, y, v0 - overhang, v1 + overhang))

  if (roof.type === 'flat') {
    const slabTop = eave + Math.max(50, roof.slab_mm)
    result.concrete.push(box(u0 - overhang, u1 + overhang, eave, slabTop, v0 - overhang, v1 + overhang))
    const top = slabTop + PARAPET_HEIGHT_MM
    result.parapets.push(box(u0, u1, slabTop, top, v0, v0 + PARAPET_THICKNESS_MM), box(u0, u1, slabTop, top, v1 - PARAPET_THICKNESS_MM, v1),
                         box(u0, u0 + PARAPET_THICKNESS_MM, slabTop, top, v0, v1), box(u1 - PARAPET_THICKNESS_MM, u1, slabTop, top, v0, v1))
    return result
  }

  const eaveEdge = eave - overhang * slope   // the roof plane keeps falling past the wall line
  if (roof.type === 'shed') {
    const high = eave + span * slope
    quad(result.cover, [u0 - overhang, eaveEdge, v0 - overhang], [u1 + overhang, eaveEdge, v0 - overhang], [u1 + overhang, high + overhang * slope, v1 + overhang], [u0 - overhang, high + overhang * slope, v1 + overhang])
    quad(result.ends, [u0, eave, v1], [u1, eave, v1], [u1, high, v1], [u0, high, v1])
    triangle(result.ends, [u0, eave, v0], [u0, eave, v1], [u0, high, v1])
    triangle(result.ends, [u1, eave, v0], [u1, high, v1], [u1, eave, v1])
    fasciaAlongU(v0 - overhang, eaveEdge)
    fasciaAlongU(v1 + overhang, high + overhang * slope)
    return result
  }

  const ridge = eave + (span / 2) * slope
  if (roof.type === 'hip') {
    const middleU = (u0 + u1) / 2
    const ridgeStart = Math.min(middleU, u0 + span / 2), ridgeEnd = Math.max(middleU, u1 - span / 2)
    quad(result.cover, [u0 - overhang, eaveEdge, v0 - overhang], [u1 + overhang, eaveEdge, v0 - overhang], [ridgeEnd, ridge, middleV], [ridgeStart, ridge, middleV])
    quad(result.cover, [u1 + overhang, eaveEdge, v1 + overhang], [u0 - overhang, eaveEdge, v1 + overhang], [ridgeStart, ridge, middleV], [ridgeEnd, ridge, middleV])
    triangle(result.cover, [u0 - overhang, eaveEdge, v1 + overhang], [u0 - overhang, eaveEdge, v0 - overhang], [ridgeStart, ridge, middleV])
    triangle(result.cover, [u1 + overhang, eaveEdge, v0 - overhang], [u1 + overhang, eaveEdge, v1 + overhang], [ridgeEnd, ridge, middleV])
    fasciaAlongU(v0 - overhang, eaveEdge); fasciaAlongU(v1 + overhang, eaveEdge)
    fasciaAlongV(u0 - overhang, eaveEdge); fasciaAlongV(u1 + overhang, eaveEdge)
    return result
  }

  // gable: two planes meeting at the ridge, brick triangles closing both ends
  quad(result.cover, [u0 - overhang, eaveEdge, v0 - overhang], [u1 + overhang, eaveEdge, v0 - overhang], [u1 + overhang, ridge, middleV], [u0 - overhang, ridge, middleV])
  quad(result.cover, [u1 + overhang, eaveEdge, v1 + overhang], [u0 - overhang, eaveEdge, v1 + overhang], [u0 - overhang, ridge, middleV], [u1 + overhang, ridge, middleV])
  triangle(result.ends, [u0, eave, v0], [u0, eave, v1], [u0, ridge, middleV])
  triangle(result.ends, [u1, eave, v0], [u1, ridge, middleV], [u1, eave, v1])
  fasciaAlongU(v0 - overhang, eaveEdge); fasciaAlongU(v1 + overhang, eaveEdge)
  return result
}
