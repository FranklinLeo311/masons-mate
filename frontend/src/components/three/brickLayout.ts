/**
 * Brick-by-brick layout of one wall, as plain boxes in wall-local millimetres (no three.js here, so it is testable).
 * Local frame: x runs along the wall from its start point, y is up from the top of the footing, z is across the
 * thickness centred on the wall's centre line. Units follow the bond pattern course by course, are clipped at the
 * wall ends and around openings (a unit crossing an opening edge is split into the pieces that remain), and corners
 * interlock: each wall end can extend or retract by a different amount on even and odd courses.
 */
import type { BondPattern } from '../../api/types'

export interface UnitSize { length_mm: number; height_mm: number; depth_mm: number; joint_mm: number }
/** An opening as a hole in the wall face: x range along the wall and y range from the bottom. */
export interface OpeningCut { start_mm: number; end_mm: number; bottom_mm: number; top_mm: number }
/** One unit (or cut piece) of masonry. */
export interface UnitBox { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; header: boolean; course: number }
/** One block of the mortar core behind the units (full thickness, slightly recessed from both faces). */
export interface MortarBox { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

export interface WallLayoutInput {
  length_mm: number
  height_mm: number
  unit: UnitSize
  wythes: number
  bond: BondPattern
  openings: OpeningCut[]
  /** How far the wall reaches past its start point on [even, odd] courses (negative = stops short). */
  startExtension?: [number, number]
  /** How far the wall reaches past its end point on [even, odd] courses. */
  endExtension?: [number, number]
}

/** Pieces shorter than this (mm) are dropped as slivers. */
const SLIVER_MM = 8
/** How far the mortar core sits back from each face, so units stand proud of the joints. */
const JOINT_RECESS_MM = 3

/** Wall thickness: wythes side by side with a collar joint between them. */
export const wallThicknessMm = (unit: UnitSize, wythes: number) =>
  Math.max(1, wythes) * unit.depth_mm + (Math.max(1, wythes) - 1) * unit.joint_mm

/** Course height: unit height plus one bed joint. */
export const courseHeightMm = (unit: UnitSize) => unit.height_mm + unit.joint_mm

/** Parts of [start, end] left after removing every cut range. */
export function subtractRanges(start: number, end: number, cuts: [number, number][]): [number, number][] {
  let pieces: [number, number][] = [[start, end]]
  for (const [cutStart, cutEnd] of cuts) {
    pieces = pieces.flatMap(([pieceStart, pieceEnd]): [number, number][] => {
      if (cutEnd <= pieceStart || cutStart >= pieceEnd) return [[pieceStart, pieceEnd]]
      const remaining: [number, number][] = []
      if (cutStart > pieceStart) remaining.push([pieceStart, cutStart])
      if (cutEnd < pieceEnd) remaining.push([cutEnd, pieceEnd])
      return remaining
    })
  }
  return pieces
}

interface CoursePattern { offset: number; sequence: { length: number; header: boolean }[] }

/** The repeating unit sequence of one course and where it starts, for each bond pattern. */
export function coursePattern(course: number, bond: BondPattern, unit: UnitSize): CoursePattern {
  const { length_mm: length, depth_mm: depth, joint_mm: joint } = unit
  const stretcher = { length, header: false }
  const header = { length: depth, header: true }
  const odd = course % 2 === 1
  const runningOffset = odd ? -(length + joint) / 2 : 0
  const headerOffset = -(depth + joint) / 2
  switch (bond) {
    case 'stack': return { offset: 0, sequence: [stretcher] }
    case 'english': return odd ? { offset: headerOffset, sequence: [header] } : { offset: 0, sequence: [stretcher] }
    case 'flemish': return { offset: odd ? -((length + depth) / 2 + joint) : 0, sequence: [stretcher, header] }
    case 'common': return course % 6 === 5 ? { offset: headerOffset, sequence: [header] } : { offset: runningOffset, sequence: [stretcher] }
    default: return { offset: runningOffset, sequence: [stretcher] }
  }
}

/** True when the course's y range overlaps the opening's y range. */
const overlapsVertically = (bottom: number, top: number, cut: OpeningCut) => bottom < cut.top_mm - 1 && top > cut.bottom_mm + 1

/** Every unit box of the wall, course by course from the bottom. */
export function layoutWallUnits(input: WallLayoutInput): UnitBox[] {
  const { length_mm: wallLength, height_mm: wallHeight, unit, bond, openings } = input
  const wythes = Math.max(1, Math.round(input.wythes))
  const courseHeight = courseHeightMm(unit)
  if (!(wallLength > 0 && wallHeight > 0 && unit.length_mm > 0 && unit.height_mm > 0 && courseHeight > 0)) return []
  const thickness = wallThicknessMm(unit, wythes)
  const boxes: UnitBox[] = []
  for (let course = 0; course * courseHeight + unit.joint_mm < wallHeight; course += 1) {
    const bottom = course * courseHeight + unit.joint_mm
    const top = Math.min(bottom + unit.height_mm, wallHeight)
    const parity = course % 2
    const courseStart = -(input.startExtension?.[parity] ?? 0)
    const courseEnd = wallLength + (input.endExtension?.[parity] ?? 0)
    const cuts = openings.filter((cut) => overlapsVertically(bottom, top, cut)).map((cut): [number, number] => [cut.start_mm, cut.end_mm])
    const pattern = coursePattern(course, bond, unit)
    let position = courseStart + pattern.offset
    for (let index = 0; position < courseEnd; index += 1) {
      const piece = pattern.sequence[index % pattern.sequence.length]
      const unitStart = position, unitEnd = position + piece.length
      position = unitEnd + unit.joint_mm
      if (unitEnd <= courseStart) continue
      const clippedStart = Math.max(unitStart, courseStart), clippedEnd = Math.min(unitEnd, courseEnd)
      for (const [pieceStart, pieceEnd] of subtractRanges(clippedStart, clippedEnd, cuts)) {
        if (pieceEnd - pieceStart < SLIVER_MM) continue
        if (piece.header) {
          boxes.push({ x0: pieceStart, x1: pieceEnd, y0: bottom, y1: top, z0: -thickness / 2, z1: thickness / 2, header: true, course })
        } else {
          for (let wythe = 0; wythe < wythes; wythe += 1) {
            const faceStart = -thickness / 2 + wythe * (unit.depth_mm + unit.joint_mm)
            boxes.push({ x0: pieceStart, x1: pieceEnd, y0: bottom, y1: top, z0: faceStart, z1: faceStart + unit.depth_mm, header: false, course })
          }
        }
      }
    }
  }
  return boxes
}

/** The mortar core: horizontal bands between opening edges, each with the openings cut out. */
export function layoutMortar(input: WallLayoutInput): MortarBox[] {
  const { length_mm: wallLength, height_mm: wallHeight, unit, openings } = input
  const thickness = wallThicknessMm(unit, input.wythes)
  if (!(wallLength > 0 && wallHeight > 0) || thickness <= JOINT_RECESS_MM * 2) return []
  const start = -Math.max(...(input.startExtension ?? [0, 0]))
  const end = wallLength + Math.max(...(input.endExtension ?? [0, 0]))
  const levels = [...new Set([0, wallHeight, ...openings.flatMap((cut) => [cut.bottom_mm, cut.top_mm])
    .map((level) => Math.min(wallHeight, Math.max(0, level)))])].sort((first, second) => first - second)
  const boxes: MortarBox[] = []
  for (let index = 0; index < levels.length - 1; index += 1) {
    const bandBottom = levels[index], bandTop = levels[index + 1]
    if (bandTop - bandBottom < 1) continue
    const cuts = openings.filter((cut) => overlapsVertically(bandBottom, bandTop, cut)).map((cut): [number, number] => [cut.start_mm, cut.end_mm])
    for (const [pieceStart, pieceEnd] of subtractRanges(start, end, cuts)) {
      if (pieceEnd - pieceStart < 1) continue
      boxes.push({ x0: pieceStart, x1: pieceEnd, y0: bandBottom, y1: bandTop, z0: -thickness / 2 + JOINT_RECESS_MM, z1: thickness / 2 - JOINT_RECESS_MM })
    }
  }
  return boxes
}

/** Deterministic 0..1 value from an integer (per-unit colour variation that does not flicker between renders). */
export function hashUnit(index: number): number {
  let value = (index + 1) * 2654435761
  value = Math.imul(value ^ (value >>> 16), 2246822507)
  value = Math.imul(value ^ (value >>> 13), 3266489909)
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295
}
