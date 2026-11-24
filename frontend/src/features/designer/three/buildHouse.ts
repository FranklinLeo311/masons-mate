/**
 * Turns a design into 3D pieces: every unit of every wall (in its bond, interlocked at corners within its floor,
 * clipped around openings and lintels, lifted to its floor's elevation), the mortar cores, lintels, doors, glass,
 * sills, the slab under each floor and the outline the roof sits on. Kept free of React so the scene component only
 * places and colours what this returns. Units come pre-converted to world boxes, sorted bottom-up per brick type, so
 * the build-progress slider only has to change how many are drawn.
 */
import type { Design, DesignWall, UnitType } from '../../../api/types'
import type { BoxTransform } from '../../../components/three/InstancedBoxes'
import { courseHeightMm, layoutMortar, layoutWallUnits, wallThicknessMm, type MortarBox, type OpeningCut } from '../../../components/three/brickLayout'
import { toWorldBox, wallFrame, type WallFrame } from '../../../components/three/wallFrame'
import { floorElevations } from '../designModel'
import { cornerEnds, openingCut, unitFor, wallLength } from '../geometry'

/** A plain box in a wall's local frame with what it is made of. */
export interface WallPart { wallId: string; frame: WallFrame; box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number } }
export interface WallBuild {
  wall: DesignWall
  frame: WallFrame
  unitCode: string
  color: string
  mortar: MortarBox[]
  thickness: number
  /** Elevation of the wall's floor (mm). */
  baseMm: number
  /** Local x range the wall actually occupies (with corner extensions). */
  startX: number
  endX: number
}
/** Every unit of one brick/block type as world boxes sorted by their bottom (absolute mm). */
export interface UnitGroup { unitCode: string; color: string; boxes: BoxTransform[]; bottoms: number[]; wallIds: string[] }
/** A plan rectangle (mm) at a height range, used for slabs. */
export interface SlabBox { minX: number; minY: number; maxX: number; maxY: number; bottomMm: number; topMm: number }
export interface RoofBase { minX: number; minY: number; maxX: number; maxY: number; eaveMm: number; wallColor: string }
export interface HouseBuild {
  walls: WallBuild[]
  unitGroups: UnitGroup[]
  lintels: WallPart[]
  doors: WallPart[]
  glass: WallPart[]
  sills: WallPart[]
  slabs: SlabBox[]
  unitCount: number
  /** Top of the highest wall (absolute mm). */
  maxHeight: number
  /** Outline (outside faces of the top floor's exterior walls) and eave height for the roof, or null. */
  roofBase: RoofBase | null
  /** Bounds of everything (plan mm) for camera placement. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

/** Lintel bearing on each side of an opening (mm). */
const LINTEL_BEARING_MM = 200
const DOOR_LEAF_MM = 45
const GLASS_MM = 12

/** Outside-face bounding box of a set of wall builds (centre lines widened by half the thickest wall). */
function outsideBox(builds: WallBuild[]) {
  const halfThickness = Math.max(...builds.map((build) => build.thickness)) / 2
  const xs = builds.flatMap((build) => [build.wall.x1, build.wall.x2]), ys = builds.flatMap((build) => [build.wall.y1, build.wall.y2])
  return { minX: Math.min(...xs) - halfThickness, minY: Math.min(...ys) - halfThickness, maxX: Math.max(...xs) + halfThickness, maxY: Math.max(...ys) + halfThickness }
}

/** Builds every 3D piece of the design. */
export function buildHouse(design: Design, unitTypes: UnitType[], groundSlabMm: number): HouseBuild {
  const ends = cornerEnds(design, unitTypes)
  const elevations = floorElevations(design)
  const lintels: WallPart[] = [], doors: WallPart[] = [], glass: WallPart[] = [], sills: WallPart[] = []
  const groups = new Map<string, { color: string; items: { box: BoxTransform; bottom: number; wallId: string }[] }>()
  let unitCount = 0, maxHeight = 0

  const walls = design.walls.filter((wall) => wallLength(wall) > 1 && wall.height_mm > 0).map((wall): WallBuild => {
    const unit = unitFor(unitTypes, wall.unit_code)
    const thickness = wallThicknessMm(unit, wall.wythes)
    const baseMm = elevations.get(wall.floor_id) ?? 0
    const frame = wallFrame(wall.x1, wall.y1, wall.x2, wall.y2, baseMm)
    const length = wallLength(wall)
    const lintelHeight = courseHeightMm(unit) * (unit.height_mm < 120 ? 2 : 1)
    const cuts: OpeningCut[] = []
    for (const opening of design.openings.filter((item) => item.wall_id === wall.id)) {
      const cut = openingCut(opening)
      cuts.push(cut)
      const part = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): WallPart => ({ wallId: wall.id, frame, box: { x0, x1, y0, y1, z0, z1 } })
      if (cut.top_mm < wall.height_mm - 1 && opening.type !== 'gate') {
        const lintel = { start_mm: Math.max(0, cut.start_mm - LINTEL_BEARING_MM), end_mm: Math.min(length, cut.end_mm + LINTEL_BEARING_MM), bottom_mm: cut.top_mm, top_mm: Math.min(wall.height_mm, cut.top_mm + lintelHeight) }
        cuts.push(lintel)
        lintels.push(part(lintel.start_mm, lintel.end_mm, lintel.bottom_mm, lintel.top_mm, -thickness / 2, thickness / 2))
      }
      if (opening.type === 'door') doors.push(part(cut.start_mm + 15, cut.end_mm - 15, cut.bottom_mm, cut.top_mm - 10, -DOOR_LEAF_MM / 2, DOOR_LEAF_MM / 2))
      if (opening.type === 'window') {
        glass.push(part(cut.start_mm + 30, cut.end_mm - 30, cut.bottom_mm + 30, cut.top_mm - 30, -GLASS_MM / 2, GLASS_MM / 2))
        if (cut.bottom_mm > 1) sills.push(part(cut.start_mm - 40, cut.end_mm + 40, cut.bottom_mm - 50, cut.bottom_mm, -thickness / 2 - 30, thickness / 2 + 30))
      }
    }
    const wallEnds = ends.get(wall.id) ?? { start: [0, 0] as [number, number], end: [0, 0] as [number, number] }
    const layout = { length_mm: length, height_mm: wall.height_mm, unit, wythes: wall.wythes, bond: wall.bond, openings: cuts, startExtension: wallEnds.start, endExtension: wallEnds.end }
    const group = groups.get(wall.unit_code) ?? { color: unit.color_hex, items: [] }
    for (const unitBox of layoutWallUnits(layout)) group.items.push({ box: toWorldBox(frame, unitBox), bottom: baseMm + unitBox.y0, wallId: wall.id })
    groups.set(wall.unit_code, group)
    maxHeight = Math.max(maxHeight, baseMm + wall.height_mm)
    return {
      wall, frame, unitCode: wall.unit_code, color: unit.color_hex, mortar: layoutMortar(layout), thickness, baseMm,
      startX: -Math.max(...wallEnds.start), endX: length + Math.max(...wallEnds.end),
    }
  })

  const unitGroups: UnitGroup[] = [...groups.entries()].map(([unitCode, group]) => {
    group.items.sort((first, second) => first.bottom - second.bottom)
    unitCount += group.items.length
    return { unitCode, color: group.color, boxes: group.items.map((item) => item.box), bottoms: group.items.map((item) => item.bottom), wallIds: group.items.map((item) => item.wallId) }
  })

  // slab under each floor: the ground slab, then each upper floor stands on a slab over the floor below
  const slabs: SlabBox[] = []
  const exteriorOf = (floorId: string) => walls.filter((build) => build.wall.floor_id === floorId && build.wall.kind === 'exterior')
  design.floors.forEach((floor, index) => {
    const supporting = index === 0 ? exteriorOf(floor.id) : exteriorOf(design.floors[index - 1].id)
    if (!supporting.length) return
    const elevation = elevations.get(floor.id) ?? 0
    if (index === 0) {
      if (design.settings.show_slab) slabs.push({ ...outsideBox(supporting), bottomMm: -groundSlabMm, topMm: 0 })
    } else {
      slabs.push({ ...outsideBox(supporting), bottomMm: elevation - design.floors[index - 1].slab_mm, topMm: elevation })
    }
  })

  // the roof sits on the highest floor that has exterior walls
  let roofBase: RoofBase | null = null
  for (const floor of [...design.floors].reverse()) {
    const exterior = exteriorOf(floor.id)
    if (!exterior.length) continue
    roofBase = { ...outsideBox(exterior), eaveMm: Math.max(...exterior.map((build) => build.baseMm + build.wall.height_mm)), wallColor: exterior[0].color }
    break
  }

  const xs = design.walls.flatMap((wall) => [wall.x1, wall.x2]), ys = design.walls.flatMap((wall) => [wall.y1, wall.y2])
  const bounds = xs.length ? { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) } : { minX: 0, minY: 0, maxX: 6000, maxY: 4000 }
  return { walls, unitGroups, lintels, doors, glass, sills, slabs, unitCount, maxHeight, roofBase, bounds }
}

/** A wall-local box limited to what is built below the absolute `cutoff` mm (null when nothing of it is built yet). */
export function clipToHeight<T extends { y0: number; y1: number }>(box: T, cutoff: number, baseMm = 0): T | null {
  const localCutoff = cutoff - baseMm
  if (box.y0 >= localCutoff) return null
  return box.y1 <= localCutoff ? box : { ...box, y1: localCutoff }
}

/** How many entries of an ascending list are below `limit` (binary search). */
export function countBelow(sorted: number[], limit: number): number {
  let low = 0, high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle] < limit) low = middle + 1
    else high = middle
  }
  return low
}
