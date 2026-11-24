/**
 * Pure design-model helpers for the home designer (no React): upgrading saved v1 designs to v2, floors (elevations,
 * names, add / remove), the per-floor view of a design, placing a ready-made room, roof defaults, and the professional
 * editing operations (split / join walls, group move / rotate / mirror / copy / paste, extract and insert designs,
 * parallel wall moves) plus exterior dimension strings and room inside sizes. Every edit returns a new design.
 * All lengths are millimetres; plan y grows downward (see docs/api-contract.md, "Design v2").
 */
import type { Design, DesignFloor, DesignLabel, DesignOpening, DesignRoof, DesignWall, RoofType, RoomPreset, RoomSide } from '../../api/types'
import { distance, moveJoinedEndpoints, nextId, pointAlong, projectOnWall, SAME_POINT_MM, wallAngle, wallLength, type Point } from './geometry'

export const DEFAULT_FLOOR_ID = 'f1'
export const DEFAULT_SLAB_MM = 150
export const DEFAULT_ROOF: DesignRoof = { type: 'gable', pitch_deg: 30, overhang_mm: 450, covering_code: 'roof_shingles', ridge_axis: 'auto', slab_mm: 150 }
/** Roof types offered when /meta has no 'roof_type' pick list. */
export const ROOF_TYPE_FALLBACK: { value: RoofType; label: string }[] = [
  { value: 'gable', label: 'Gable' }, { value: 'hip', label: 'Hip' }, { value: 'shed', label: 'Shed (single slope)' },
  { value: 'flat', label: 'Flat concrete' }, { value: 'none', label: 'No roof' },
]
const FLOOR_NAMES = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor', 'Sixth floor']
/** A room edge counts as covered by an existing wall when it lies within this distance (mm) of it. */
const COLLINEAR_MM = 5

/** Display name for the floor at `index` (0 = ground). */
export const floorNameFor = (index: number) => FLOOR_NAMES[index] ?? `Floor ${index + 1}`

type LooseDesign = Partial<Omit<Design, 'version'>> & { version?: number; settings?: Partial<Design['settings']> & { show_roof?: boolean; roof_pitch_deg?: number } }

/**
 * Upgrades any saved design (v1 or v2) to a complete v2 design: one ground floor for v1, floor ids on every wall and
 * label, and a roof built from the v1 show_roof / roof_pitch_deg settings. Returns the same object when nothing changes.
 */
export function normalizeDesign(raw: LooseDesign): Design {
  const settings = { ...(raw.settings ?? {}) } as Design['settings']
  const floors: DesignFloor[] = raw.floors?.length ? raw.floors : [{ id: DEFAULT_FLOOR_ID, name: floorNameFor(0), height_mm: settings.default_height_mm || 2438.4, slab_mm: DEFAULT_SLAB_MM }]
  const firstFloorId = floors[0].id
  const knownFloorIds = new Set(floors.map((floor) => floor.id))
  const fixFloor = <T extends { floor_id?: string }>(item: T): T & { floor_id: string } =>
    (item.floor_id && knownFloorIds.has(item.floor_id) ? item as T & { floor_id: string } : { ...item, floor_id: firstFloorId })
  const roof: DesignRoof = raw.roof
    ? { ...DEFAULT_ROOF, ...raw.roof }
    : { ...DEFAULT_ROOF, type: settings.show_roof === false ? 'none' : 'gable', pitch_deg: settings.roof_pitch_deg ?? DEFAULT_ROOF.pitch_deg }
  const walls = (raw.walls ?? []).map(fixFloor) as DesignWall[]
  const labels = (raw.labels ?? []).map(fixFloor) as Design['labels']
  if (raw.version === 2 && raw.floors?.length && raw.roof && walls.every((wall, index) => wall === raw.walls![index]) && labels.every((label, index) => label === raw.labels![index])) {
    return raw as Design
  }
  return { version: 2, settings, floors, walls, openings: raw.openings ?? [], labels, roof }
}

/** Elevation (mm above the ground slab) of each floor: the walls plus slab of every floor below it. */
export function floorElevations(design: Design): Map<string, number> {
  const elevations = new Map<string, number>()
  let elevation = 0
  for (const floor of design.floors) {
    elevations.set(floor.id, elevation)
    elevation += floor.height_mm + floor.slab_mm
  }
  return elevations
}

/** Index of a floor in the stack (0 = ground), -1 when unknown. */
export const floorIndex = (design: Design, floorId: string) => design.floors.findIndex((floor) => floor.id === floorId)

/** The design reduced to one floor's walls, openings and labels (what the plan draws and snaps to). */
export function viewOfFloor(design: Design, floorId: string): Design {
  const walls = design.walls.filter((wall) => wall.floor_id === floorId)
  const wallIds = new Set(walls.map((wall) => wall.id))
  return { ...design, walls, openings: design.openings.filter((opening) => wallIds.has(opening.wall_id)), labels: design.labels.filter((label) => label.floor_id === floorId) }
}

/** Adds a floor on top, copying the top floor's exterior walls (unit, bond, wythes; no openings). Returns the new design and floor id. */
export function addFloorOnTop(design: Design): { design: Design; floorId: string } {
  const top = design.floors[design.floors.length - 1]
  const floorId = nextId('f', design.floors)
  const floor: DesignFloor = { id: floorId, name: floorNameFor(design.floors.length), height_mm: top?.height_mm ?? design.settings.default_height_mm, slab_mm: DEFAULT_SLAB_MM }
  const copied: DesignWall[] = []
  for (const wall of design.walls.filter((item) => item.floor_id === top?.id && item.kind === 'exterior')) {
    copied.push({ ...wall, id: nextId('w', [...design.walls, ...copied]), floor_id: floorId, height_mm: floor.height_mm })
  }
  return { design: { ...design, floors: [...design.floors, floor], walls: [...design.walls, ...copied] }, floorId }
}

/** Removes the top floor with everything on it (never the last remaining floor). */
export function removeTopFloor(design: Design): Design {
  if (design.floors.length < 2) return design
  const top = design.floors[design.floors.length - 1]
  const removedWallIds = new Set(design.walls.filter((wall) => wall.floor_id === top.id).map((wall) => wall.id))
  return {
    ...design,
    floors: design.floors.slice(0, -1),
    walls: design.walls.filter((wall) => !removedWallIds.has(wall.id)),
    openings: design.openings.filter((opening) => !removedWallIds.has(opening.wall_id)),
    labels: design.labels.filter((label) => label.floor_id !== top.id),
  }
}

/* ---------------------------------------------------------------- room presets */
const SIDES: RoomSide[] = ['top', 'right', 'bottom', 'left']
/** Sides whose run direction flips under a quarter turn clockwise (offsets are then measured from the other end). */
const FLIPS_ON_TURN: Record<RoomSide, boolean> = { top: false, right: true, bottom: false, left: true }

/** A preset turned clockwise by `quarterTurns` × 90°: width/depth swap and door/window sides move round. */
export function rotatePreset(preset: RoomPreset, quarterTurns: number): RoomPreset {
  let rotated = preset
  for (let turn = 0; turn < ((quarterTurns % 4) + 4) % 4; turn += 1) {
    const sideLength = (side: RoomSide) => (side === 'top' || side === 'bottom' ? rotated.width_mm : rotated.depth_mm)
    const turnItem = <T extends { side: RoomSide; offset_mm: number; width_mm: number }>(item: T): T => ({
      ...item,
      side: SIDES[(SIDES.indexOf(item.side) + 1) % 4],
      offset_mm: FLIPS_ON_TURN[item.side] ? sideLength(item.side) - item.offset_mm - item.width_mm : item.offset_mm,
    })
    rotated = { ...rotated, width_mm: rotated.depth_mm, depth_mm: rotated.width_mm, door: rotated.door ? turnItem(rotated.door) : null, windows: rotated.windows.map(turnItem) }
  }
  return rotated
}

/** The four edges of a room rectangle with its top-left corner at `origin`, each running left→right or top→bottom. */
export function roomEdges(origin: Point, widthMm: number, depthMm: number): Record<RoomSide, [Point, Point]> {
  const { x, y } = origin
  return {
    top: [{ x, y }, { x: x + widthMm, y }],
    right: [{ x: x + widthMm, y }, { x: x + widthMm, y: y + depthMm }],
    bottom: [{ x, y: y + depthMm }, { x: x + widthMm, y: y + depthMm }],
    left: [{ x, y }, { x, y: y + depthMm }],
  }
}

/** An existing wall on the floor that already covers the segment from `start` to `end` (collinear, both ends inside it). */
function coveringWall(walls: DesignWall[], start: Point, end: Point): DesignWall | null {
  return walls.find((wall) => {
    const first = projectOnWall(wall, start), second = projectOnWall(wall, end)
    const length = wallLength(wall)
    return first.offset < COLLINEAR_MM && second.offset < COLLINEAR_MM
      && Math.min(first.along, second.along) > -COLLINEAR_MM && Math.max(first.along, second.along) < length + COLLINEAR_MM
  }) ?? null
}

/**
 * Places a room on a floor: its four walls (an edge already covered by an existing collinear wall is skipped and the
 * room's openings on that edge go onto that wall), the door, the windows and a label with the room name.
 */
export function placeRoom(design: Design, preset: RoomPreset, origin: Point, floorId: string): Design {
  const settings = design.settings
  const floor = design.floors.find((item) => item.id === floorId)
  const height = floor?.height_mm ?? settings.default_height_mm
  const floorWalls = design.walls.filter((wall) => wall.floor_id === floorId)
  const walls = [...design.walls]
  const openings = [...design.openings]
  const edgeWall: Partial<Record<RoomSide, { wall: DesignWall; startAlong: number; reversed: boolean }>> = {}

  for (const [side, [start, end]] of Object.entries(roomEdges(origin, preset.width_mm, preset.depth_mm)) as [RoomSide, [Point, Point]][]) {
    const existing = coveringWall(floorWalls, start, end)
    if (existing) {
      const startAlong = projectOnWall(existing, start).along, endAlong = projectOnWall(existing, end).along
      edgeWall[side] = { wall: existing, startAlong, reversed: endAlong < startAlong }
      continue
    }
    const wall: DesignWall = {
      id: nextId('w', walls), x1: start.x, y1: start.y, x2: end.x, y2: end.y, height_mm: height, unit_code: settings.default_unit_code,
      wythes: preset.wall_kind === 'exterior' ? settings.default_wythes : 1, bond: settings.default_bond, kind: preset.wall_kind, floor_id: floorId,
    }
    walls.push(wall)
    edgeWall[side] = { wall, startAlong: 0, reversed: false }
  }

  /** Adds one opening on a room side at `offset` mm from that side's start. */
  const addOpening = (type: DesignOpening['type'], side: RoomSide, offset: number, width: number, openingHeight: number, sill: number) => {
    const target = edgeWall[side]
    if (!target) return
    const wallOffset = target.reversed ? target.startAlong - offset - width : target.startAlong + offset
    openings.push({ id: nextId('o', openings), wall_id: target.wall.id, type, offset_mm: Math.round(Math.max(0, wallOffset)), width_mm: width,
                    height_mm: Math.min(openingHeight, Math.max(100, height - sill)), sill_mm: sill })
  }
  if (preset.door) addOpening('door', preset.door.side, preset.door.offset_mm, preset.door.width_mm, preset.door.height_mm, 0)
  for (const window of preset.windows) addOpening('window', window.side, window.offset_mm, window.width_mm, window.height_mm, window.sill_mm)

  const label = { id: nextId('l', design.labels), text: preset.name, x: Math.round(origin.x + preset.width_mm / 2), y: Math.round(origin.y + preset.depth_mm / 2), floor_id: floorId }
  return { ...design, walls, openings, labels: [...design.labels, label] }
}

/** True when two points are the same corner (used by room snapping). */
export const samePoint = (first: Point, second: Point) => distance(first, second) < 1

/** Exterior-wall bounding box of a floor (plan mm), or null when the floor has no exterior walls. */
export function floorFootprint(design: Design, floorId: string): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const exterior = design.walls.filter((wall) => wall.floor_id === floorId && wall.kind === 'exterior')
  if (!exterior.length) return null
  const xs = exterior.flatMap((wall) => [wall.x1, wall.x2]), ys = exterior.flatMap((wall) => [wall.y1, wall.y2])
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

/* ================================================================ professional editing (pure, one undo step each) */

/** One selectable thing on the plan. */
export type SelectionItem = { kind: 'wall' | 'opening' | 'label'; id: string }
/** Walls and labels acted on together (openings travel with their walls). */
export interface GroupIds { wallIds: string[]; labelIds: string[] }
/** Result of an edit that can be refused (the design is returned unchanged with a message). */
export interface EditResult { design: Design; error?: string }
/** Settings the designer keeps in the design JSON on top of DesignSettings. */
export type DesignerSettings = Design['settings'] & { auto_join?: boolean; show_dimensions?: boolean }
/** Walls, openings and labels lifted out of a design (copy / paste, extract, insert). */
export interface DesignClip { walls: DesignWall[]; openings: DesignOpening[]; labels: DesignLabel[] }

/** Walls closer than this to a common line count as collinear (mm). */
const SAME_LINE_MM = 2
/** Pieces shorter than this cannot be split off (mm). */
const MIN_PIECE_MM = 50

/** Rounds plan coordinates to 0.1 mm so repeated edits do not accumulate float noise. */
const tidy = (value: number) => Math.round(value * 10) / 10
/** Rounds a point to 0.1 mm. */
const tidyPoint = (point: Point): Point => ({ x: tidy(point.x), y: tidy(point.y) })

/** Group of the walls and labels in a selection. */
export const groupOf = (items: SelectionItem[]): GroupIds => ({
  wallIds: items.filter((item) => item.kind === 'wall').map((item) => item.id),
  labelIds: items.filter((item) => item.kind === 'label').map((item) => item.id),
})

/** True when the group holds nothing. */
export const isEmptyGroup = (group: GroupIds) => !group.wallIds.length && !group.labelIds.length

/** Splits a wall at `alongMm` from its start into two walls; openings go to the piece that contains them. */
export function splitWall(design: Design, wallId: string, alongMm: number): EditResult {
  const wall = design.walls.find((item) => item.id === wallId)
  if (!wall) return { design, error: 'That wall no longer exists.' }
  const length = wallLength(wall)
  if (alongMm < MIN_PIECE_MM || alongMm > length - MIN_PIECE_MM) return { design, error: 'The split point is too close to the end of the wall.' }
  const crossing = design.openings.find((opening) => opening.wall_id === wallId && opening.offset_mm < alongMm - 1 && opening.offset_mm + opening.width_mm > alongMm + 1)
  if (crossing) return { design, error: `A ${crossing.type} crosses the split point. Split beside it, or move the ${crossing.type} first.` }
  const at = tidyPoint(pointAlong(wall, alongMm))
  const secondId = nextId('w', design.walls)
  const first: DesignWall = { ...wall, x2: at.x, y2: at.y }
  const second: DesignWall = { ...wall, id: secondId, x1: at.x, y1: at.y }
  return {
    design: {
      ...design,
      walls: design.walls.flatMap((item) => (item.id === wallId ? [first, second] : [item])),
      openings: design.openings.map((opening) => (opening.wall_id === wallId && opening.offset_mm >= alongMm - 1
        ? { ...opening, wall_id: secondId, offset_mm: tidy(Math.max(0, opening.offset_mm - alongMm)) } : opening)),
    },
  }
}

/** Joins collinear walls that touch end to end (same floor, unit, wythes, bond, kind and height) into one wall. */
export function joinWalls(design: Design, wallIds: string[]): EditResult {
  const walls = wallIds.map((id) => design.walls.find((wall) => wall.id === id)).filter((wall): wall is DesignWall => !!wall)
  if (walls.length < 2) return { design, error: 'Select two or more walls in a straight line to join them.' }
  const [first] = walls
  const sameBuild = walls.every((wall) => wall.floor_id === first.floor_id && wall.unit_code === first.unit_code && wall.wythes === first.wythes
    && wall.bond === first.bond && wall.kind === first.kind && Math.abs(wall.height_mm - first.height_mm) < 1)
  if (!sameBuild) return { design, error: 'Walls to join need the same floor, brick, wythes, bond, wall type and height.' }
  const angle = wallAngle(first)
  const direction = { x: Math.cos(angle), y: Math.sin(angle) }
  const origin = { x: first.x1, y: first.y1 }
  const along = (point: Point) => (point.x - origin.x) * direction.x + (point.y - origin.y) * direction.y
  const across = (point: Point) => Math.abs((point.x - origin.x) * -direction.y + (point.y - origin.y) * direction.x)
  const ends = walls.flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }])
  if (ends.some((point) => across(point) > SAME_LINE_MM)) return { design, error: 'Only walls in one straight line can be joined.' }
  const spans = walls.map((wall) => [Math.min(along({ x: wall.x1, y: wall.y1 }), along({ x: wall.x2, y: wall.y2 })), Math.max(along({ x: wall.x1, y: wall.y1 }), along({ x: wall.x2, y: wall.y2 }))])
    .sort((left, right) => left[0] - right[0])
  let reach = spans[0][1]
  for (const [start, end] of spans.slice(1)) {
    if (start > reach + SAME_POINT_MM) return { design, error: 'The walls must touch end to end to be joined (there is a gap).' }
    reach = Math.max(reach, end)
  }
  const startAlong = spans[0][0]
  const joined: DesignWall = { ...first, ...renameEnds(tidyPoint({ x: origin.x + direction.x * startAlong, y: origin.y + direction.y * startAlong }), tidyPoint({ x: origin.x + direction.x * reach, y: origin.y + direction.y * reach })) }
  const joinedIds = new Set(walls.map((wall) => wall.id))
  const openings = design.openings.map((opening) => {
    if (!joinedIds.has(opening.wall_id)) return opening
    const host = walls.find((wall) => wall.id === opening.wall_id)!
    const startPoint = along(pointAlong(host, opening.offset_mm)), endPoint = along(pointAlong(host, opening.offset_mm + opening.width_mm))
    return { ...opening, wall_id: first.id, offset_mm: tidy(Math.min(startPoint, endPoint) - startAlong) }
  })
  return { design: { ...design, walls: design.walls.filter((wall) => wall.id === first.id || !joinedIds.has(wall.id)).map((wall) => (wall.id === first.id ? joined : wall)), openings } }
}

/** x1/y1/x2/y2 fields of a wall from its two end points. */
const renameEnds = (start: Point, end: Point) => ({ x1: start.x, y1: start.y, x2: end.x, y2: end.y })

/** After drawing: joins a wall with straight continuations at its ends (only where exactly two walls meet). */
export function autoJoinAt(design: Design, wallId: string): Design {
  let current = design
  for (let pass = 0; pass < 2; pass += 1) {
    const wall = current.walls.find((item) => item.id === wallId)
    if (!wall) return current
    for (const end of [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]) {
      const touching = current.walls.filter((other) => other.floor_id === wall.floor_id && other.id !== wall.id
        && (distance(end, { x: other.x1, y: other.y1 }) < SAME_POINT_MM || distance(end, { x: other.x2, y: other.y2 }) < SAME_POINT_MM))
      if (touching.length !== 1) continue
      const result = joinWalls(current, [touching[0].id, wall.id])
      if (!result.error) { current = result.design; wallId = touching[0].id; break }
    }
  }
  return current
}

/** Every wall on the same floor connected to `wallId` through shared end points (double-click selection). */
export function connectedWalls(design: Design, wallId: string): string[] {
  const start = design.walls.find((wall) => wall.id === wallId)
  if (!start) return []
  const floorWalls = design.walls.filter((wall) => wall.floor_id === start.floor_id)
  const found = new Set([wallId])
  const queue = [start]
  while (queue.length) {
    const wall = queue.shift()!
    const ends = [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]
    for (const other of floorWalls) {
      if (found.has(other.id)) continue
      /** True when `point` lies on the body of `host` (a T-junction). */
      const onBody = (host: DesignWall, point: Point) => { const projected = projectOnWall(host, point); return projected.offset < SAME_POINT_MM * 5 && projected.along > 0 && projected.along < wallLength(host) }
      const otherEnds = [{ x: other.x1, y: other.y1 }, { x: other.x2, y: other.y2 }]
      // shared corner, this wall ending on the other's body, or the other ending on this wall's body (both T directions)
      const touches = ends.some((end) => otherEnds.some((otherEnd) => distance(end, otherEnd) < SAME_POINT_MM) || onBody(other, end))
        || otherEnds.some((otherEnd) => onBody(wall, otherEnd))
      if (touches) { found.add(other.id); queue.push(other) }
    }
  }
  return [...found]
}

/** Bounding box of a group's wall end points and labels, or null for an empty group. */
export function groupBounds(design: Design, group: GroupIds): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const wallIds = new Set(group.wallIds), labelIds = new Set(group.labelIds)
  const points = [
    ...design.walls.filter((wall) => wallIds.has(wall.id)).flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]),
    ...design.labels.filter((label) => labelIds.has(label.id)).map((label) => ({ x: label.x, y: label.y })),
  ]
  if (!points.length) return null
  return { minX: Math.min(...points.map((point) => point.x)), minY: Math.min(...points.map((point) => point.y)),
           maxX: Math.max(...points.map((point) => point.x)), maxY: Math.max(...points.map((point) => point.y)) }
}

/** Applies a point mapping to every wall end and label of a group (openings keep their offsets along their walls). */
export function transformGroup(design: Design, group: GroupIds, map: (point: Point) => Point): Design {
  const wallIds = new Set(group.wallIds), labelIds = new Set(group.labelIds)
  return {
    ...design,
    walls: design.walls.map((wall) => (wallIds.has(wall.id) ? { ...wall, ...renameEnds(tidyPoint(map({ x: wall.x1, y: wall.y1 })), tidyPoint(map({ x: wall.x2, y: wall.y2 }))) } : wall)),
    labels: design.labels.map((label) => (labelIds.has(label.id) ? { ...label, ...tidyPoint(map({ x: label.x, y: label.y })) } : label)),
  }
}

/** Moves a group by (dx, dy). */
export const translateGroup = (design: Design, group: GroupIds, dx: number, dy: number) =>
  transformGroup(design, group, (point) => ({ x: point.x + dx, y: point.y + dy }))

/** Turns a group 90° clockwise about the centre of its bounding box. */
export function rotateGroup90(design: Design, group: GroupIds): Design {
  const bounds = groupBounds(design, group)
  if (!bounds) return design
  const centerX = (bounds.minX + bounds.maxX) / 2, centerY = (bounds.minY + bounds.maxY) / 2
  return transformGroup(design, group, (point) => ({ x: centerX - (point.y - centerY), y: centerY + (point.x - centerX) }))
}

/** Mirrors a group left-right ('horizontal') or top-bottom ('vertical') about the centre of its bounding box. */
export function mirrorGroup(design: Design, group: GroupIds, axis: 'horizontal' | 'vertical'): Design {
  const bounds = groupBounds(design, group)
  if (!bounds) return design
  const centerX = (bounds.minX + bounds.maxX) / 2, centerY = (bounds.minY + bounds.maxY) / 2
  return transformGroup(design, group, (point) => (axis === 'horizontal' ? { x: 2 * centerX - point.x, y: point.y } : { x: point.x, y: 2 * centerY - point.y }))
}

/** The walls (with their openings) and labels of a group, detached from the design. */
export function clipOf(design: Design, group: GroupIds): DesignClip {
  const wallIds = new Set(group.wallIds), labelIds = new Set(group.labelIds)
  return {
    walls: design.walls.filter((wall) => wallIds.has(wall.id)),
    openings: design.openings.filter((opening) => wallIds.has(opening.wall_id)),
    labels: design.labels.filter((label) => labelIds.has(label.id)),
  }
}

/** Adds a clip to the design on `floorId`, moved by (dx, dy), with fresh ids; returns the new design and the pasted group. */
export function pasteClip(design: Design, clip: DesignClip, floorId: string, dx: number, dy: number): { design: Design; group: GroupIds } {
  const walls = [...design.walls], openings = [...design.openings], labels = [...design.labels]
  const wallIdMap = new Map<string, string>()
  for (const wall of clip.walls) {
    const id = nextId('w', walls)
    wallIdMap.set(wall.id, id)
    walls.push({ ...wall, id, floor_id: floorId, ...renameEnds(tidyPoint({ x: wall.x1 + dx, y: wall.y1 + dy }), tidyPoint({ x: wall.x2 + dx, y: wall.y2 + dy })) })
  }
  for (const opening of clip.openings) {
    const wallId = wallIdMap.get(opening.wall_id)
    if (wallId) openings.push({ ...opening, id: nextId('o', openings), wall_id: wallId })
  }
  const labelIds: string[] = []
  for (const label of clip.labels) {
    const id = nextId('l', labels)
    labelIds.push(id)
    labels.push({ ...label, id, floor_id: floorId, ...tidyPoint({ x: label.x + dx, y: label.y + dy }) })
  }
  return { design: { ...design, walls, openings, labels }, group: { wallIds: [...wallIdMap.values()], labelIds } }
}

/** Removes a group's walls (with their openings) and labels. */
export function removeGroup(design: Design, group: GroupIds): Design {
  const wallIds = new Set(group.wallIds), labelIds = new Set(group.labelIds)
  return {
    ...design,
    walls: design.walls.filter((wall) => !wallIds.has(wall.id)),
    openings: design.openings.filter((opening) => !wallIds.has(opening.wall_id)),
    labels: design.labels.filter((label) => !labelIds.has(label.id)),
  }
}

/** A new standalone design holding only a group (same settings and roof; only the floors it uses). */
export function extractDesign(design: Design, group: GroupIds): Design {
  const clip = clipOf(design, group)
  const usedFloors = new Set([...clip.walls.map((wall) => wall.floor_id), ...clip.labels.map((label) => label.floor_id)])
  const floors = design.floors.filter((floor) => usedFloors.has(floor.id))
  return { ...design, floors: floors.length ? floors : [design.floors[0]], walls: clip.walls, openings: clip.openings, labels: clip.labels }
}

/** Moves one wall sideways (parallel to itself) by the part of (dx, dy) across it; walls joined at its corners follow. */
export function moveWallParallel(design: Design, wallId: string, dx: number, dy: number): Design {
  const wall = design.walls.find((item) => item.id === wallId)
  if (!wall) return design
  const angle = wallAngle(wall)
  const normal = { x: -Math.sin(angle), y: Math.cos(angle) }
  const shift = dx * normal.x + dy * normal.y
  const delta = { x: normal.x * shift, y: normal.y * shift }
  const start = { x: wall.x1, y: wall.y1 }, end = { x: wall.x2, y: wall.y2 }
  const moved = moveJoinedEndpoints(design, start, tidyPoint({ x: start.x + delta.x, y: start.y + delta.y }), wall.floor_id)
  return moveJoinedEndpoints(moved, end, tidyPoint({ x: end.x + delta.x, y: end.y + delta.y }), wall.floor_id)
}

/**
 * A source design (any floors) turned `quarterTurns` × 90° clockwise and moved so its bounding box's top-left sits at
 * `origin`; walls keep their source floor id (callers map floors). Used for the insert ghost and the insert itself.
 */
export function placedSource(source: Design, origin: Point, quarterTurns: number): DesignClip {
  const points = [...source.walls.flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]), ...source.labels.map((label) => ({ x: label.x, y: label.y }))]
  if (!points.length) return { walls: [], openings: [], labels: [] }
  const turns = ((quarterTurns % 4) + 4) % 4
  /** Clockwise quarter turns about the plan origin. */
  const turn = (point: Point): Point => {
    let { x, y } = point
    for (let index = 0; index < turns; index += 1) [x, y] = [-y, x]
    return { x, y }
  }
  const turned = points.map(turn)
  const minX = Math.min(...turned.map((point) => point.x)), minY = Math.min(...turned.map((point) => point.y))
  /** Source point -> placed plan point. */
  const place = (point: Point) => { const rotated = turn(point); return tidyPoint({ x: rotated.x - minX + origin.x, y: rotated.y - minY + origin.y }) }
  return {
    walls: source.walls.map((wall) => ({ ...wall, ...renameEnds(place({ x: wall.x1, y: wall.y1 }), place({ x: wall.x2, y: wall.y2 })) })),
    openings: source.openings,
    labels: source.labels.map((label) => ({ ...label, ...place({ x: label.x, y: label.y }) })),
  }
}

/**
 * Inserts another design: its ground floor lands on `floorId`, its upper floors on the floors above (floors are added
 * when the open design has fewer). Everything gets fresh ids. Returns the design and the group placed on `floorId`.
 */
export function insertDesign(target: Design, rawSource: LooseDesign, origin: Point, quarterTurns: number, floorId: string): { design: Design; group: GroupIds } {
  const source = normalizeDesign(rawSource)
  const placed = placedSource(source, origin, quarterTurns)
  let design = target
  const startIndex = Math.max(0, floorIndex(target, floorId))
  let activeGroup: GroupIds = { wallIds: [], labelIds: [] }
  source.floors.forEach((sourceFloor, index) => {
    while (design.floors.length <= startIndex + index) {
      const sourceHeight = sourceFloor.height_mm
      const added = { id: nextId('f', design.floors), name: floorNameFor(design.floors.length), height_mm: sourceHeight, slab_mm: sourceFloor.slab_mm }
      design = { ...design, floors: [...design.floors, added] }
    }
    const targetFloorId = design.floors[startIndex + index].id
    const wallIds = new Set(placed.walls.filter((wall) => wall.floor_id === sourceFloor.id).map((wall) => wall.id))
    const clip: DesignClip = {
      walls: placed.walls.filter((wall) => wallIds.has(wall.id)),
      openings: placed.openings.filter((opening) => wallIds.has(opening.wall_id)),
      labels: placed.labels.filter((label) => label.floor_id === sourceFloor.id),
    }
    const result = pasteClip(design, clip, targetFloorId, 0, 0)
    design = result.design
    if (index === 0) activeGroup = result.group
  })
  return { design, group: activeGroup }
}

/* ================================================================ dimensions */

/** A dimension string along one exterior wall: tick positions (mm from its start) and the outward side. */
export interface WallDimension { wallId: string; start: Point; end: Point; outward: Point; ticks: number[]; length: number }

/** Dimension strings outside each exterior wall of a floor view: overall length plus segments between openings. */
export function exteriorDimensions(floorView: Design): WallDimension[] {
  const exterior = floorView.walls.filter((wall) => wall.kind === 'exterior' && wallLength(wall) > 1)
  if (!exterior.length) return []
  const ends = exterior.flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }])
  const center = { x: ends.reduce((sum, point) => sum + point.x, 0) / ends.length, y: ends.reduce((sum, point) => sum + point.y, 0) / ends.length }
  return exterior.map((wall) => {
    const angle = wallAngle(wall)
    let outward = { x: -Math.sin(angle), y: Math.cos(angle) }
    const middle = { x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2 }
    if ((middle.x - center.x) * outward.x + (middle.y - center.y) * outward.y < 0) outward = { x: -outward.x, y: -outward.y }
    const length = wallLength(wall)
    const edges = floorView.openings.filter((opening) => opening.wall_id === wall.id).flatMap((opening) => [opening.offset_mm, opening.offset_mm + opening.width_mm])
    const ticks = [...new Set([0, ...edges.map((edge) => Math.max(0, Math.min(length, edge))), length].map((tick) => Math.round(tick)))].sort((left, right) => left - right)
    return { wallId: wall.id, start: { x: wall.x1, y: wall.y1 }, end: { x: wall.x2, y: wall.y2 }, outward, ticks, length }
  })
}

/**
 * Clear inside size of the room a label sits in, when the nearest walls left, right, above and below it are
 * axis-aligned and enclose it; null otherwise. `thicknessOf` gives each wall's thickness.
 */
export function roomInnerSize(floorView: Design, label: DesignLabel, thicknessOf: (wall: DesignWall) => number): { width: number; depth: number } | null {
  let left: number | null = null, right: number | null = null, top: number | null = null, bottom: number | null = null
  for (const wall of floorView.walls) {
    const vertical = Math.abs(wall.x1 - wall.x2) < 1, horizontal = Math.abs(wall.y1 - wall.y2) < 1
    const half = thicknessOf(wall) / 2
    if (vertical && label.y > Math.min(wall.y1, wall.y2) && label.y < Math.max(wall.y1, wall.y2)) {
      if (wall.x1 < label.x && (left === null || wall.x1 + half > left)) left = wall.x1 + half
      if (wall.x1 > label.x && (right === null || wall.x1 - half < right)) right = wall.x1 - half
    }
    if (horizontal && label.x > Math.min(wall.x1, wall.x2) && label.x < Math.max(wall.x1, wall.x2)) {
      if (wall.y1 < label.y && (top === null || wall.y1 + half > top)) top = wall.y1 + half
      if (wall.y1 > label.y && (bottom === null || wall.y1 - half < bottom)) bottom = wall.y1 - half
    }
  }
  if (left === null || right === null || top === null || bottom === null) return null
  return { width: right - left, depth: bottom - top }
}
