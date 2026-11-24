/**
 * Pure plan geometry for the home designer (all millimetres, plan y grows downward): wall lengths and directions,
 * snapping (grid, wall end points, 45° angles, brick modules), hit-testing, moving connected end points,
 * opening placement and the corner interlock used by the 3D brick layout.
 */
import type { Design, DesignOpening, DesignWall, OpeningType, UnitType } from '../../api/types'
import { wallThicknessMm, type OpeningCut, type UnitSize } from '../../components/three/brickLayout'

export interface Point { x: number; y: number }

/** Two points closer than this (mm) count as the same point. */
export const SAME_POINT_MM = 1

/** Fallback when a wall names a unit that is no longer in the catalog. */
export const FALLBACK_UNIT: UnitSize & { color_hex: string; name: string } = { length_mm: 193.7, height_mm: 57.2, depth_mm: 92.1, joint_mm: 9.5, color_hex: '#a9472e', name: 'Unknown unit' }

/** Length of a wall's centre line. */
export const wallLength = (wall: DesignWall) => Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1)

/** Plan direction of a wall (radians). */
export const wallAngle = (wall: DesignWall) => Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1)

/** Point `distance` mm along the wall from its start. */
export function pointAlong(wall: DesignWall, distance: number): Point {
  const length = wallLength(wall) || 1
  return { x: wall.x1 + ((wall.x2 - wall.x1) * distance) / length, y: wall.y1 + ((wall.y2 - wall.y1) * distance) / length }
}

/** Distance between two points. */
export const distance = (first: Point, second: Point) => Math.hypot(first.x - second.x, first.y - second.y)

/** Catalog unit for a code (or the fallback). */
export function unitFor(unitTypes: UnitType[], code: string): UnitType | (typeof FALLBACK_UNIT & { code: string; category: 'brick' }) {
  return unitTypes.find((unitType) => unitType.code === code) ?? { ...FALLBACK_UNIT, code, category: 'brick' }
}

/** Horizontal module of a unit: length plus one head joint. */
export const unitModuleMm = (unit: UnitSize) => unit.length_mm + unit.joint_mm

/** Thickness of a wall from its unit and wythes. */
export const thicknessOf = (wall: DesignWall, unitTypes: UnitType[]) => wallThicknessMm(unitFor(unitTypes, wall.unit_code), wall.wythes)

/** Fresh id such as "w7" that is not used yet in the list. */
export function nextId(prefix: string, existing: { id: string }[]): string {
  const taken = new Set(existing.map((item) => item.id))
  let index = existing.length + 1
  while (taken.has(`${prefix}${index}`)) index += 1
  return `${prefix}${index}`
}

/** Rounds a point to the grid. */
export const snapToGrid = (point: Point, grid: number): Point =>
  (grid > 0 ? { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid } : point)

/** Every wall end point of the design (for end-point snapping). */
export const wallEndpoints = (design: Design): Point[] => design.walls.flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }])

export interface SnapOptions {
  grid: number
  endpoints: Point[]
  /** End-point capture distance in mm (screen pixels / zoom). */
  tolerance: number
  /** Start of the wall being drawn; enables angle and length snapping. */
  from?: Point | null
  /** Snap the direction to multiples of 45°. */
  snapAngle: boolean
  /** Snap the wall length to multiples of this (half a brick module), else to the grid. */
  lengthStep?: number | null
}

export interface SnapResult { point: Point; kind: 'endpoint' | 'module' | 'grid' | 'free' }

/** Snaps a cursor point: end points first, then (while drawing) angle + length, else the grid. */
export function snapPoint(raw: Point, options: SnapOptions): SnapResult {
  const nearest = options.endpoints.reduce<{ point: Point | null; gap: number }>((best, candidate) => {
    const gap = distance(candidate, raw)
    return gap < best.gap ? { point: candidate, gap } : best
  }, { point: null, gap: options.tolerance })
  if (nearest.point && !(options.from && distance(nearest.point, options.from) < SAME_POINT_MM)) return { point: { ...nearest.point }, kind: 'endpoint' }
  if (options.from) {
    let angle = Math.atan2(raw.y - options.from.y, raw.x - options.from.x)
    if (options.snapAngle) angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4)
    const rawLength = distance(raw, options.from)
    const step = options.lengthStep && options.lengthStep > 0 ? options.lengthStep : options.grid
    const length = step > 0 ? Math.max(step, Math.round(rawLength / step) * step) : rawLength
    const point = { x: options.from.x + Math.cos(angle) * length, y: options.from.y + Math.sin(angle) * length }
    return { point: { x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 }, kind: options.lengthStep ? 'module' : 'grid' }
  }
  return { point: snapToGrid(raw, options.grid), kind: options.grid > 0 ? 'grid' : 'free' }
}

/** Where a point falls along a wall (mm from the start, unclamped) and how far it is from the centre line. */
export function projectOnWall(wall: DesignWall, point: Point): { along: number; offset: number } {
  const length = wallLength(wall) || 1
  const directionX = (wall.x2 - wall.x1) / length, directionY = (wall.y2 - wall.y1) / length
  const relativeX = point.x - wall.x1, relativeY = point.y - wall.y1
  return { along: relativeX * directionX + relativeY * directionY, offset: Math.abs(relativeX * -directionY + relativeY * directionX) }
}

/** Id of the wall under a point (within half its thickness plus `tolerance`), nearest first. */
export function hitWall(design: Design, point: Point, unitTypes: UnitType[], tolerance: number): string | null {
  let best: { id: string; offset: number } | null = null
  for (const wall of design.walls) {
    const { along, offset } = projectOnWall(wall, point)
    if (along < -tolerance || along > wallLength(wall) + tolerance) continue
    if (offset <= thicknessOf(wall, unitTypes) / 2 + tolerance && (!best || offset < best.offset)) best = { id: wall.id, offset }
  }
  return best?.id ?? null
}

/** Moves every wall end point sitting on `from` to `to` (keeps corners joined); only walls of `floorId` when given. */
export function moveJoinedEndpoints(design: Design, from: Point, to: Point, floorId?: string): Design {
  const moves = (x: number, y: number) => distance({ x, y }, from) < SAME_POINT_MM
  return {
    ...design,
    walls: design.walls.map((wall) => (floorId && wall.floor_id !== floorId ? wall : {
      ...wall,
      ...(moves(wall.x1, wall.y1) ? { x1: to.x, y1: to.y } : {}),
      ...(moves(wall.x2, wall.y2) ? { x2: to.x, y2: to.y } : {}),
    })),
  }
}

/** Sets a wall's length by moving its end point along its direction (joined walls follow). */
export function setWallLength(design: Design, wallId: string, lengthMm: number): Design {
  const wall = design.walls.find((item) => item.id === wallId)
  if (!wall || !(lengthMm > 0)) return design
  const angle = wallAngle(wall)
  const newEnd = { x: Math.round((wall.x1 + Math.cos(angle) * lengthMm) * 10) / 10, y: Math.round((wall.y1 + Math.sin(angle) * lengthMm) * 10) / 10 }
  return clampOpenings(moveJoinedEndpoints(design, { x: wall.x2, y: wall.y2 }, newEnd, wall.floor_id))
}

/** Keeps every opening inside its wall (shrinking it when the wall got shorter than the opening). */
export function clampOpenings(design: Design): Design {
  const walls = new Map(design.walls.map((wall) => [wall.id, wall]))
  return {
    ...design,
    openings: design.openings.filter((opening) => walls.has(opening.wall_id)).map((opening) => {
      const wall = walls.get(opening.wall_id)!
      const length = wallLength(wall)
      const width = Math.min(opening.width_mm, length)
      const height = Math.min(opening.height_mm, wall.height_mm - Math.min(opening.sill_mm, wall.height_mm))
      return { ...opening, width_mm: width, height_mm: Math.max(1, height), offset_mm: Math.min(Math.max(0, opening.offset_mm), length - width) }
    }),
  }
}

/** Default size of a new opening of a type, scaled down to fit the wall. */
export function openingDefaults(type: OpeningType, wall: DesignWall): Pick<DesignOpening, 'width_mm' | 'height_mm' | 'sill_mm'> {
  const sizes: Record<OpeningType, Pick<DesignOpening, 'width_mm' | 'height_mm' | 'sill_mm'>> = {
    door: { width_mm: 914.4, height_mm: 2032, sill_mm: 0 },
    window: { width_mm: 1219.2, height_mm: 1219.2, sill_mm: 914.4 },
    gate: { width_mm: 1828.8, height_mm: wall.height_mm, sill_mm: 0 },
    arch: { width_mm: 1219.2, height_mm: 2133.6, sill_mm: 0 },
  }
  const size = sizes[type]
  const height = Math.min(size.height_mm, wall.height_mm - size.sill_mm)
  return { width_mm: Math.min(size.width_mm, wallLength(wall)), height_mm: Math.max(100, height), sill_mm: Math.min(size.sill_mm, Math.max(0, wall.height_mm - 100)) }
}

/** Opening as a hole in its wall's face (for the brick layout). */
export const openingCut = (opening: DesignOpening): OpeningCut =>
  ({ start_mm: opening.offset_mm, end_mm: opening.offset_mm + opening.width_mm, bottom_mm: opening.sill_mm, top_mm: opening.sill_mm + opening.height_mm })

/** Bounding box of walls and labels, or null for an empty plan. */
export function designBounds(design: Design): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const points = [...wallEndpoints(design), ...design.labels.map((label) => ({ x: label.x, y: label.y }))]
  if (!points.length) return null
  return {
    minX: Math.min(...points.map((point) => point.x)), minY: Math.min(...points.map((point) => point.y)),
    maxX: Math.max(...points.map((point) => point.x)), maxY: Math.max(...points.map((point) => point.y)),
  }
}

/** Per-wall end adjustments: how far each end reaches past (or stops short of) its end point on [even, odd] courses. */
export interface WallEnds { start: [number, number]; end: [number, number] }

/**
 * Corner interlock (within each floor): at an L corner the two walls take turns to run through the corner (the lower-index wall on even
 * courses, the other on odd courses), which is how a mason bonds a corner; at a T junction the abutting wall stops
 * at the face of the wall it meets. Straight continuations are left alone.
 */
export function cornerEnds(design: Design, unitTypes: UnitType[]): Map<string, WallEnds> {
  const result = new Map<string, WallEnds>(design.walls.map((wall) => [wall.id, { start: [0, 0], end: [0, 0] }]))
  design.walls.forEach((wall, wallIndex) => {
    const ends = result.get(wall.id)!
    for (const which of ['start', 'end'] as const) {
      const point = which === 'start' ? { x: wall.x1, y: wall.y1 } : { x: wall.x2, y: wall.y2 }
      const partners = design.walls.map((other, otherIndex) => ({ other, otherIndex })).filter(({ other }) => other.id !== wall.id
        && other.floor_id === wall.floor_id && (distance(point, { x: other.x1, y: other.y1 }) < SAME_POINT_MM || distance(point, { x: other.x2, y: other.y2 }) < SAME_POINT_MM))
      if (partners.length === 1) {
        const { other, otherIndex } = partners[0]
        const cross = Math.abs(Math.sin(wallAngle(wall) - wallAngle(other)))
        if (cross < 0.05) continue
        const halfOther = thicknessOf(other, unitTypes) / 2
        const ownsEven = wallIndex < otherIndex
        ends[which] = ownsEven ? [halfOther, -halfOther] : [-halfOther, halfOther]
        continue
      }
      if (partners.length) continue
      const host = design.walls.find((other) => {
        if (other.id === wall.id || other.floor_id !== wall.floor_id) return false
        const { along, offset } = projectOnWall(other, point)
        return offset < SAME_POINT_MM * 5 && along > SAME_POINT_MM && along < wallLength(other) - SAME_POINT_MM
      })
      if (host) { const half = thicknessOf(host, unitTypes) / 2; ends[which] = [-half, -half] }
    }
  })
  return result
}

/** Plan polygon of a wall's footprint (extended / shortened at its ends), for drawing. */
export function wallOutline(wall: DesignWall, thickness: number, startExtension: number, endExtension: number): Point[] {
  const angle = wallAngle(wall)
  const directionX = Math.cos(angle), directionY = Math.sin(angle)
  const normalX = -directionY * thickness / 2, normalY = directionX * thickness / 2
  const start = { x: wall.x1 - directionX * startExtension, y: wall.y1 - directionY * startExtension }
  const end = { x: wall.x2 + directionX * endExtension, y: wall.y2 + directionY * endExtension }
  return [
    { x: start.x + normalX, y: start.y + normalY }, { x: end.x + normalX, y: end.y + normalY },
    { x: end.x - normalX, y: end.y - normalY }, { x: start.x - normalX, y: start.y - normalY },
  ]
}
