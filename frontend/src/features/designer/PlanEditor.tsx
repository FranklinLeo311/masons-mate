/**
 * 2D plan editor (SVG) of the active floor; the floor below is drawn as a faint ghost (its wall ends can be snapped
 * to) so upper floors line up.
 * Navigation: wheel zooms; middle-drag, right-drag or Space+drag pans.
 * Select tool: click selects (Shift+click adds / removes), drag on empty space draws a selection box, double-click a
 * wall selects every wall connected to it. Dragging a single wall moves it sideways and drags the walls joined at its
 * corners with it; dragging a selected group moves the group (grid-snapped); wall end points, openings and labels can be
 * dragged too.
 * Wall tool: click-click to draw chained walls (Esc / right-click / double-click ends), snapping to wall ends, 45°
 * directions (Shift = any angle) and whole half-bricks when "snap to brick module" is on; optional auto-join of straight
 * continuations. Split tool: click a wall to cut it in two at a module / grid point. Measure tool: click two points.
 * Door / Window / Gate drop an opening on a wall; Label drops a room name; Room places a ready-made room; Insert places
 * another design. Optional dimension strings outside the exterior walls and room inside sizes under room names.
 */
import { theme } from 'antd'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Design, DesignOpening, DesignWall, RoomPreset, UnitType } from '../../api/types'
import { useUnits } from '../../components/ui'
import { palette } from '../../utils/colors'
import { isTextEntryTarget } from '../../utils/keyboard'
import {
  autoJoinAt, connectedWalls, exteriorDimensions, insertDesign, moveWallParallel, placedSource, placeRoom, roomEdges, roomInnerSize, splitWall, translateGroup,
  viewOfFloor, type DesignerSettings, type GroupIds, type SelectionItem,
} from './designModel'
import {
  clampOpenings, cornerEnds, designBounds, distance, moveJoinedEndpoints, nextId, openingDefaults, pointAlong, projectOnWall,
  snapPoint, thicknessOf, unitFor, unitModuleMm, wallAngle, wallEndpoints, wallLength, wallOutline, type Point,
} from './geometry'

export type DesignerTool = 'select' | 'wall' | 'split' | 'measure' | 'room' | 'insert' | 'door' | 'window' | 'gate' | 'label'

const LABEL_FONT_PX = 14, LABEL_MIN_FONT_PX = 8, SIZE_FONT_PX = 11, SIZE_MIN_FONT_PX = 7
const NAME_GLYPH_EM = 0.7, SIZE_GLYPH_EM = 0.62   // average glyph width of the uppercase name / the mono size line

/** How a room name (and its inside size) fits the room on screen: the name's lines (a "Bathroom / washroom" style
    name may break at the slash), font sizes, a shortened name when even the smallest font is too wide, and whether
    the size line has room. A label outside any room keeps its full size. */
export function fitRoomLabel(text: string, sizeText: string | null, roomWidthPx: number | null, roomDepthPx: number | null) {
  if (roomWidthPx === null || roomDepthPx === null) return { lines: [text], nameFont: LABEL_FONT_PX, sizeFont: sizeText ? SIZE_FONT_PX : 0 }
  const available = roomWidthPx * 0.9 - 4
  const fontFor = (lines: string[]) => Math.min(LABEL_FONT_PX, available / (Math.max(1, ...lines.map((line) => line.length)) * NAME_GLYPH_EM),
                                                 roomDepthPx * 0.45 / lines.length)
  let lines = [text]
  const parts = text.split(/\s*\/\s*/)
  if (fontFor(lines) < LABEL_MIN_FONT_PX + 2 && parts.length === 2 && fontFor([`${parts[0]} /`, parts[1]]) > fontFor(lines)) lines = [`${parts[0]} /`, parts[1]]
  const nameFont = Math.max(LABEL_MIN_FONT_PX, fontFor(lines))
  const maxChars = Math.floor(available / (nameFont * NAME_GLYPH_EM))
  lines = lines.map((line) => (line.length <= maxChars ? line : maxChars >= 3 ? `${line.slice(0, maxChars - 1).trimEnd()}…` : ''))
  if (lines.some((line) => !line)) lines = []
  let sizeFont = sizeText ? Math.min(SIZE_FONT_PX, nameFont * 0.82, available / (sizeText.length * SIZE_GLYPH_EM)) : 0
  if (sizeFont < SIZE_MIN_FONT_PX || nameFont * 1.15 * lines.length + sizeFont * 1.3 + 6 > roomDepthPx) sizeFont = 0
  return { lines, nameFont, sizeFont }
}
/** Zoom / fit request from the toolbar; `nonce` changes on every click. */
export interface ViewCommand { type: 'fit' | 'in' | 'out'; nonce: number }

interface PlanEditorProps {
  design: Design
  unitTypes: UnitType[]
  tool: DesignerTool
  /** Selected walls / openings / labels (all on the active floor). */
  selected: SelectionItem[]
  onSelect: (items: SelectionItem[]) => void
  /** Ids of walls the take-off flagged (drawn with a red dashed outline). */
  warningWallIds: Set<string>
  commit: (change: (design: Design) => Design, mergeKey?: string) => void
  preview: (change: (design: Design) => Design) => void
  finishPreview: () => void
  viewCommand: ViewCommand | null
  /** Called after a label is placed so the page can switch back to the Select tool. */
  onToolDone: () => void
  /** Floor being edited; the floor below it is drawn as a ghost. */
  activeFloorId: string
  /** Room being placed with the Room tool (already rotated), or null. */
  roomPreset: RoomPreset | null
  /** Design being inserted with the Insert tool (normalised), its quarter turns, and what to do once it is placed. */
  insertSource: Design | null
  insertTurns: number
  onInserted: (group: GroupIds) => void
  /** Draw dimension strings and room inside sizes. */
  showDimensions: boolean
  /** Shows a short message (e.g. why a split was refused). */
  onMessage: (text: string) => void
}

interface ViewState { scale: number; offsetX: number; offsetY: number }
type DragState =
  | { kind: 'pan'; startX: number; startY: number; startOffsetX: number; startOffsetY: number }
  | { kind: 'endpoint'; current: Point; anchor: Point; wallId: string }
  | { kind: 'opening'; id: string; grab: number }
  | { kind: 'label'; id: string; grabX: number; grabY: number }
  | { kind: 'group'; group: GroupIds; start: Point; applied: Point; moved: boolean }
  | { kind: 'wall'; wallId: string; start: Point; applied: number; moved: boolean; screenX: number; screenY: number }
  | { kind: 'marquee'; start: Point; additive: boolean }

/** End-point capture radius in screen pixels. */
const SNAP_PX = 12
/** A press must move this far (screen px) before it becomes a drag. */
const DRAG_THRESHOLD_PX = 4
const MIN_SCALE = 0.005, MAX_SCALE = 2

/** Polygon points attribute from plan points. */
const polygonPoints = (points: Point[]) => points.map((point) => `${point.x},${point.y}`).join(' ')
/** Key of a selection item in a lookup set. */
const itemKey = (item: SelectionItem) => `${item.kind}:${item.id}`

/** The SVG plan editor (memoised: it re-renders only when its own props change). */
function PlanEditor(props: PlanEditorProps) {
  const {
    design: fullDesign, unitTypes, tool, selected, onSelect, warningWallIds, commit, preview, finishPreview, viewCommand, onToolDone, activeFloorId,
    roomPreset, insertSource, insertTurns, onInserted, showDimensions, onMessage,
  } = props
  const { token } = theme.useToken()
  const units = useUnits()
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  // 0 until the ResizeObserver reports, so the first fit uses the real pane size
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [view, setView] = useState<ViewState>({ scale: 0.05, offsetX: 60, offsetY: 60 })
  const [drawFrom, setDrawFrom] = useState<Point | null>(null)
  const [cursor, setCursor] = useState<{ point: Point; kind: string } | null>(null)
  const [freeAngle, setFreeAngle] = useState(false)
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [marquee, setMarquee] = useState<{ from: Point; to: Point } | null>(null)
  const [measure, setMeasure] = useState<{ from: Point; to: Point | null } | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const fittedRef = useRef(false)
  // true once the user zooms or pans; until then a pane resize (e.g. Plan + 3D → Plan) re-fits the plan
  const viewTouchedRef = useRef(false)
  const lastSizeRef = useRef({ width: 0, height: 0 })

  // everything drawn, hit-tested and snapped to belongs to the active floor; edits still go to the full design
  const design = useMemo(() => viewOfFloor(fullDesign, activeFloorId), [fullDesign, activeFloorId])
  const floorBelowId = fullDesign.floors[fullDesign.floors.findIndex((floor) => floor.id === activeFloorId) - 1]?.id
  const ghost = useMemo(() => (floorBelowId ? viewOfFloor(fullDesign, floorBelowId) : null), [fullDesign, floorBelowId])
  const activeFloor = fullDesign.floors.find((floor) => floor.id === activeFloorId)
  const settings = design.settings as DesignerSettings
  const activeUnit = unitFor(unitTypes, settings.default_unit_code)
  const ends = useMemo(() => cornerEnds(design, unitTypes), [design, unitTypes])
  const snapTargets = useMemo(() => [...wallEndpoints(design), ...(ghost ? wallEndpoints(ghost) : [])], [design, ghost])
  const selectedKeys = useMemo(() => new Set(selected.map(itemKey)), [selected])
  const selectedWalls = useMemo(() => design.walls.filter((wall) => selectedKeys.has(`wall:${wall.id}`)), [design, selectedKeys])
  const dimensions = useMemo(() => (showDimensions ? exteriorDimensions(design) : []), [design, showDimensions])
  const insertGhost = useMemo(() => (tool === 'insert' && insertSource && cursor ? placedSource(insertSource, cursor.point, insertTurns) : null), [tool, insertSource, cursor, insertTurns])

  // Tracks the container size.
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize((current) => (current.width === entry.contentRect.width && current.height === entry.contentRect.height
      ? current : { width: entry.contentRect.width, height: entry.contentRect.height })))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  /** Zooms and centres so the whole plan fits. */
  const fit = useCallback(() => {
    const bounds = designBounds(design) ?? designBounds(fullDesign) ?? { minX: 0, minY: 0, maxX: 12000, maxY: 9000 }
    const planWidth = Math.max(3000, bounds.maxX - bounds.minX), planHeight = Math.max(3000, bounds.maxY - bounds.minY)
    const scale = Math.min((size.width - 140) / planWidth, (size.height - 190) / planHeight)   // 50 px more at the top for the hint bar
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
    viewTouchedRef.current = false
    setView({ scale: clamped, offsetX: size.width / 2 - ((bounds.minX + bounds.maxX) / 2) * clamped, offsetY: size.height / 2 + 25 - ((bounds.minY + bounds.maxY) / 2) * clamped })
  }, [design, fullDesign, size])

  // Fit once when the editor first has a real size; after that a resized pane re-fits an untouched view, or keeps
  // the point that was in the middle of the pane in the middle.
  useEffect(() => {
    const previous = lastSizeRef.current
    lastSizeRef.current = size
    if (size.width <= 100) return
    if (!fittedRef.current) { fittedRef.current = true; fit(); return }
    if (previous.width === size.width && previous.height === size.height) return
    if (!viewTouchedRef.current) { fit(); return }
    setView((current) => ({ ...current, offsetX: current.offsetX + (size.width - previous.width) / 2, offsetY: current.offsetY + (size.height - previous.height) / 2 }))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size])

  /** Zooms by `factor` keeping the screen point (x, y) fixed. */
  const zoomAt = useCallback((factor: number, screenX: number, screenY: number) => {
    viewTouchedRef.current = true
    setView((current) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * factor))
      const ratio = scale / current.scale
      return { scale, offsetX: screenX - (screenX - current.offsetX) * ratio, offsetY: screenY - (screenY - current.offsetY) * ratio }
    })
  }, [])

  // Toolbar zoom / fit commands.
  useEffect(() => {
    if (!viewCommand) return
    if (viewCommand.type === 'fit') fit()
    else zoomAt(viewCommand.type === 'in' ? 1.25 : 0.8, size.width / 2, size.height / 2)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewCommand?.nonce])

  // Wheel zoom (non-passive so the page does not scroll).
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = svg.getBoundingClientRect()
      zoomAt(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX - rect.left, event.clientY - rect.top)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // Esc ends the wall chain / measurement; Shift frees the angle; Space held pans with the left button.
  useEffect(() => {
    const typing = (event: KeyboardEvent) => isTextEntryTarget(event.target)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setDrawFrom(null); setMeasure(null) }
      if (event.key === 'Shift') setFreeAngle(true)
      if (event.key === ' ' && !typing(event)) { event.preventDefault(); setSpaceHeld(true) }
    }
    const onKeyUp = (event: KeyboardEvent) => { if (event.key === 'Shift') setFreeAngle(false); if (event.key === ' ') setSpaceHeld(false) }
    window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp)
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp) }
  }, [])

  // Leaving a tool ends what it had in progress.
  useEffect(() => { if (tool !== 'wall') setDrawFrom(null); if (tool !== 'measure') setMeasure(null) }, [tool])

  /** Screen event -> plan millimetres. */
  const toPlan = (event: { clientX: number; clientY: number }): Point => {
    const rect = svgRef.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left - view.offsetX) / view.scale, y: (event.clientY - rect.top - view.offsetY) / view.scale }
  }

  /** Snaps a point for the wall tool (or an end-point drag anchored at `anchor`). */
  const snapFor = (raw: Point, anchor: Point | null, unit: { length_mm: number; joint_mm: number }, excluded?: Point) => snapPoint(raw, {
    grid: settings.grid_mm,
    endpoints: snapTargets.filter((point) => !excluded || distance(point, excluded) > 1),
    tolerance: SNAP_PX / view.scale,
    from: anchor,
    snapAngle: !freeAngle,
    lengthStep: settings.snap_to_module ? unitModuleMm({ ...unit, height_mm: 0, depth_mm: 0 }) / 2 : null,
  })
  /** A free point snapped to wall ends, else the grid (measure, room and insert placement). */
  const snapFree = (raw: Point): Point => snapPoint(raw, { grid: settings.grid_mm, endpoints: snapTargets, tolerance: SNAP_PX / view.scale, snapAngle: false }).point
  /** Grid step used for dragging (falls back to 10 mm). */
  const dragStep = settings.grid_mm > 0 ? settings.grid_mm : 10
  /** Rounds a drag distance to the grid. */
  const snapDistance = (value: number) => Math.round(value / dragStep) * dragStep

  /** Where a click on a wall splits it: half-brick module steps from its start (or grid steps). */
  const splitAlong = (wall: DesignWall, point: Point) => {
    const step = settings.snap_to_module ? unitModuleMm(unitFor(unitTypes, wall.unit_code)) / 2 : dragStep
    const along = Math.round(projectOnWall(wall, point).along / step) * step
    return Math.min(wallLength(wall) - 1, Math.max(1, along))
  }

  /** Adds a wall from `start` to `end` with the design defaults (auto-joining straight continuations when that is on). */
  const addWall = (start: Point, end: Point) => {
    if (distance(start, end) < 50) return false
    commit((current) => {
      const id = nextId('w', current.walls)
      const next: Design = {
        ...current,
        walls: [...current.walls, {
          id, x1: start.x, y1: start.y, x2: end.x, y2: end.y,
          height_mm: current.floors.find((floor) => floor.id === activeFloorId)?.height_mm ?? current.settings.default_height_mm,
          unit_code: current.settings.default_unit_code, wythes: current.settings.default_wythes, bond: current.settings.default_bond, kind: 'exterior',
          floor_id: activeFloorId,
        }],
      }
      return (current.settings as DesignerSettings).auto_join ? autoJoinAt(next, id) : next
    })
    return true
  }

  /** Places an opening of the active tool's type centred where the wall was clicked. */
  const addOpening = (wall: DesignWall, point: Point) => {
    const type = tool as DesignOpening['type']
    const openingSize = openingDefaults(type, wall)
    const along = projectOnWall(wall, point).along
    const id = nextId('o', fullDesign.openings)
    commit((current) => clampOpenings({ ...current, openings: [...current.openings, { id, wall_id: wall.id, type, offset_mm: Math.round(along - openingSize.width_mm / 2), ...openingSize }] }))
    onSelect([{ kind: 'opening', id }])
  }

  /** Finds the wall under a plan point (generous tolerance in screen pixels). */
  const wallUnder = (point: Point) => {
    let best: { wall: DesignWall; offset: number } | null = null
    for (const wall of design.walls) {
      const { along, offset } = projectOnWall(wall, point)
      if (along < 0 || along > wallLength(wall)) continue
      if (offset <= thicknessOf(wall, unitTypes) / 2 + 8 / view.scale && (!best || offset < best.offset)) best = { wall, offset }
    }
    return best?.wall ?? null
  }

  /** Adds / removes one item from the selection (Shift+click). */
  const toggle = (item: SelectionItem) => onSelect(selectedKeys.has(itemKey(item)) ? selected.filter((entry) => itemKey(entry) !== itemKey(item)) : [...selected, item])
  /** The selection as a group of walls and labels. */
  const selectedGroup = (): GroupIds => ({ wallIds: selected.filter((item) => item.kind === 'wall').map((item) => item.id), labelIds: selected.filter((item) => item.kind === 'label').map((item) => item.id) })

  /** Pointer down: draw, place, select, drag or pan depending on the tool, button and target. */
  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const raw = toPlan(event)
    const startPan = () => {
      dragRef.current = { kind: 'pan', startX: event.clientX, startY: event.clientY, startOffsetX: view.offsetX, startOffsetY: view.offsetY }
      svgRef.current?.setPointerCapture(event.pointerId)
    }
    if (event.button === 2 && tool === 'wall' && drawFrom) { setDrawFrom(null); return }
    if (event.button === 1 || event.button === 2 || spaceHeld) { event.preventDefault(); startPan(); return }
    if (tool === 'wall') {
      const snapped = snapFor(raw, drawFrom, activeUnit).point
      if (!drawFrom) { setDrawFrom(snapped); return }
      if (addWall(drawFrom, snapped)) {
        // closing a loop on an existing end point ends the chain
        const closesLoop = wallEndpoints(design).some((point) => distance(point, snapped) < 1)
        setDrawFrom(closesLoop ? null : snapped)
      }
      return
    }
    if (tool === 'door' || tool === 'window' || tool === 'gate') {
      const wall = wallUnder(raw)
      if (wall) addOpening(wall, raw)
      return
    }
    if (tool === 'split') {
      const wall = wallUnder(raw)
      if (!wall) return
      const result = splitWall(fullDesign, wall.id, splitAlong(wall, raw))
      if (result.error) onMessage(result.error)
      else commit(() => result.design)
      return
    }
    if (tool === 'measure') {
      const point = snapFree(raw)
      setMeasure((current) => (!current || current.to ? { from: point, to: null } : { ...current, to: point }))
      return
    }
    if (tool === 'room') {
      if (roomPreset) commit((current) => placeRoom(current, roomPreset, snapFree(raw), activeFloorId))
      return
    }
    if (tool === 'insert') {
      if (!insertSource) return
      const result = insertDesign(fullDesign, insertSource, snapFree(raw), insertTurns, activeFloorId)
      commit(() => result.design)
      onInserted(result.group)
      return
    }
    if (tool === 'label') {
      const id = nextId('l', fullDesign.labels)
      const at = { x: Math.round(raw.x), y: Math.round(raw.y) }
      commit((current) => ({ ...current, labels: [...current.labels, { id, text: 'Room', ...at, floor_id: activeFloorId }] }))
      onSelect([{ kind: 'label', id }])
      onToolDone()
      return
    }
    // select tool: what was hit?
    const target = (event.target as Element).closest('[data-kind]') as SVGElement | null
    const kind = target?.dataset.kind, id = target?.dataset.id ?? ''
    const inGroup = (item: SelectionItem) => selectedKeys.has(itemKey(item)) && selected.length > 1
    if (kind === 'handle') {
      const wall = design.walls.find((item) => item.id === id)!
      const atStart = target!.dataset.which === 'start'
      dragRef.current = { kind: 'endpoint', wallId: id, current: atStart ? { x: wall.x1, y: wall.y1 } : { x: wall.x2, y: wall.y2 }, anchor: atStart ? { x: wall.x2, y: wall.y2 } : { x: wall.x1, y: wall.y1 } }
    } else if (kind === 'opening') {
      const opening = design.openings.find((item) => item.id === id)!
      const wall = design.walls.find((item) => item.id === opening.wall_id)!
      if (event.shiftKey) { toggle({ kind: 'opening', id }); return }
      onSelect([{ kind: 'opening', id }])
      dragRef.current = { kind: 'opening', id, grab: projectOnWall(wall, raw).along - opening.offset_mm }
    } else if (kind === 'label') {
      const label = design.labels.find((item) => item.id === id)!
      if (event.shiftKey) { toggle({ kind: 'label', id }); return }
      if (inGroup({ kind: 'label', id })) dragRef.current = { kind: 'group', group: selectedGroup(), start: raw, applied: { x: 0, y: 0 }, moved: false }
      else { onSelect([{ kind: 'label', id }]); dragRef.current = { kind: 'label', id, grabX: raw.x - label.x, grabY: raw.y - label.y } }
    } else if (kind === 'wall') {
      if (event.shiftKey) { toggle({ kind: 'wall', id }); return }
      if (inGroup({ kind: 'wall', id })) dragRef.current = { kind: 'group', group: selectedGroup(), start: raw, applied: { x: 0, y: 0 }, moved: false }
      else {
        if (!selectedKeys.has(`wall:${id}`) || selected.length !== 1) onSelect([{ kind: 'wall', id }])
        dragRef.current = { kind: 'wall', wallId: id, start: raw, applied: 0, moved: false, screenX: event.clientX, screenY: event.clientY }
      }
    } else {
      dragRef.current = { kind: 'marquee', start: raw, additive: event.shiftKey }
      if (!event.shiftKey && selected.length) onSelect([])
    }
    svgRef.current?.setPointerCapture(event.pointerId)
  }

  /** Double-click: ends a wall chain, or selects every wall connected to the clicked wall. */
  const onDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (tool === 'wall') { setDrawFrom(null); return }
    if (tool !== 'select') return
    // hit-test by position: pointer capture from the preceding press retargets the double-click to the svg itself
    const wall = wallUnder(toPlan(event))
    if (wall) onSelect(connectedWalls(fullDesign, wall.id).map((wallId) => ({ kind: 'wall', id: wallId })))
  }

  /** Pointer move: live cursor for the drawing / placing tools, or the active drag. */
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const raw = toPlan(event)
    if (tool === 'wall') { const snapped = snapFor(raw, drawFrom, activeUnit); setCursor({ point: snapped.point, kind: snapped.kind }) }
    else if (tool === 'room' || tool === 'insert' || tool === 'measure') setCursor({ point: snapFree(raw), kind: tool })
    else if (tool === 'split') setCursor({ point: raw, kind: 'split' })
    else if (cursor) setCursor(null)
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === 'pan') {
      viewTouchedRef.current = true
      setView((current) => ({ ...current, offsetX: drag.startOffsetX + event.clientX - drag.startX, offsetY: drag.startOffsetY + event.clientY - drag.startY }))
    } else if (drag.kind === 'marquee') {
      setMarquee({ from: drag.start, to: raw })
    } else if (drag.kind === 'endpoint') {
      const wall = design.walls.find((item) => item.id === drag.wallId)
      const next = snapFor(raw, drag.anchor, wall ? unitFor(unitTypes, wall.unit_code) : activeUnit, drag.current).point
      if (distance(next, drag.current) < 0.5 || distance(next, drag.anchor) < 50) return
      const from = drag.current
      drag.current = next
      preview((current) => clampOpenings(moveJoinedEndpoints(current, from, next, activeFloorId)))
    } else if (drag.kind === 'opening') {
      preview((current) => clampOpenings({
        ...current,
        openings: current.openings.map((opening) => {
          if (opening.id !== drag.id) return opening
          const wall = current.walls.find((item) => item.id === opening.wall_id)
          return wall ? { ...opening, offset_mm: Math.round((projectOnWall(wall, raw).along - drag.grab) / 10) * 10 } : opening
        }),
      }))
    } else if (drag.kind === 'label') {
      preview((current) => ({ ...current, labels: current.labels.map((label) => (label.id === drag.id ? { ...label, x: Math.round(raw.x - drag.grabX), y: Math.round(raw.y - drag.grabY) } : label)) }))
    } else if (drag.kind === 'group') {
      const target = { x: snapDistance(raw.x - drag.start.x), y: snapDistance(raw.y - drag.start.y) }
      if (target.x === drag.applied.x && target.y === drag.applied.y) return
      const step = { x: target.x - drag.applied.x, y: target.y - drag.applied.y }
      drag.applied = target
      drag.moved = true
      preview((current) => translateGroup(current, drag.group, step.x, step.y))
    } else if (drag.kind === 'wall') {
      if (!drag.moved && Math.hypot(event.clientX - drag.screenX, event.clientY - drag.screenY) < DRAG_THRESHOLD_PX) return
      const wall = design.walls.find((item) => item.id === drag.wallId)
      if (!wall) return
      const angle = wallAngle(wall)
      const across = snapDistance((raw.x - drag.start.x) * -Math.sin(angle) + (raw.y - drag.start.y) * Math.cos(angle))
      if (across === drag.applied) { drag.moved = true; return }
      const step = across - drag.applied
      drag.applied = across
      drag.moved = true
      preview((current) => clampOpenings(moveWallParallel(current, drag.wallId, -Math.sin(angle) * step, Math.cos(angle) * step)))
    }
  }

  /** Pointer up: finishes a drag (one undo step) or applies the selection box. */
  const onPointerUp = () => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) return
    if (drag.kind === 'marquee') {
      if (marquee) {
        const minX = Math.min(marquee.from.x, marquee.to.x), maxX = Math.max(marquee.from.x, marquee.to.x)
        const minY = Math.min(marquee.from.y, marquee.to.y), maxY = Math.max(marquee.from.y, marquee.to.y)
        const inside = (point: Point) => point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY
        const boxed: SelectionItem[] = [
          ...design.walls.filter((wall) => inside({ x: wall.x1, y: wall.y1 }) && inside({ x: wall.x2, y: wall.y2 })).map((wall) => ({ kind: 'wall' as const, id: wall.id })),
          ...design.labels.filter((label) => inside(label)).map((label) => ({ kind: 'label' as const, id: label.id })),
        ]
        const merged = drag.additive ? [...selected, ...boxed.filter((item) => !selectedKeys.has(itemKey(item)))] : boxed
        onSelect(merged)
      }
      setMarquee(null)
      return
    }
    if (drag.kind !== 'pan') finishPreview()
  }

  /* ---------------------------------------------------------------- drawing */
  const gridLines = useMemo(() => {
    const grid = settings.grid_mm
    if (!(grid > 0)) return []
    let step = grid
    while (step * view.scale < 10) step *= 5
    const left = -view.offsetX / view.scale, top = -view.offsetY / view.scale
    const right = (size.width - view.offsetX) / view.scale, bottom = (size.height - view.offsetY) / view.scale
    const lines: { key: string; x1: number; y1: number; x2: number; y2: number; major: boolean }[] = []
    for (let x = Math.floor(left / step) * step; x <= right; x += step) lines.push({ key: `x${x}`, x1: x, y1: top, x2: x, y2: bottom, major: Math.round(x / step) % 10 === 0 })
    for (let y = Math.floor(top / step) * step; y <= bottom; y += step) lines.push({ key: `y${y}`, x1: left, y1: y, x2: right, y2: y, major: Math.round(y / step) % 10 === 0 })
    return lines.length > 1200 ? [] : lines
  }, [settings.grid_mm, view, size])

  const pixel = 1 / view.scale   // one screen pixel in plan mm
  const background = token.colorBgContainer
  const singleWall = selectedWalls.length === 1 && selected.length === 1 ? selectedWalls[0] : undefined
  const groupBox = useMemo(() => {
    if (selected.length < 2) return null
    const points = [...selectedWalls.flatMap((wall) => [{ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }]),
                    ...design.labels.filter((label) => selectedKeys.has(`label:${label.id}`)).map((label) => ({ x: label.x, y: label.y }))]
    if (!points.length) return null
    return { minX: Math.min(...points.map((point) => point.x)), minY: Math.min(...points.map((point) => point.y)), maxX: Math.max(...points.map((point) => point.x)), maxY: Math.max(...points.map((point) => point.y)) }
  }, [selected, selectedWalls, design.labels, selectedKeys])

  /** The wall body, opening gaps and opening symbols of one wall. */
  const renderWall = (wall: DesignWall) => {
    const unit = unitFor(unitTypes, wall.unit_code)
    const thickness = thicknessOf(wall, unitTypes)
    const wallEnds = ends.get(wall.id)
    const startExtension = wallEnds ? (Math.max(...wallEnds.start) > 0 ? Math.max(...wallEnds.start) : Math.min(...wallEnds.start)) : 0
    const endExtension = wallEnds ? (Math.max(...wallEnds.end) > 0 ? Math.max(...wallEnds.end) : Math.min(...wallEnds.end)) : 0
    const outline = wallOutline(wall, thickness, startExtension, endExtension)
    const isSelected = selectedKeys.has(`wall:${wall.id}`)
    const flagged = warningWallIds.has(wall.id)
    const angle = wallAngle(wall)
    const normal = { x: -Math.sin(angle), y: Math.cos(angle) }
    return (
      <g key={wall.id}>
        <polygon data-kind="wall" data-id={wall.id} points={polygonPoints(outline)} fill={unit.color_hex} fillOpacity={wall.kind === 'interior' ? 0.5 : 0.9}
                 stroke={isSelected ? palette.chalk : flagged ? palette.bad : 'rgba(0,0,0,0.45)'} strokeWidth={isSelected ? 2.5 : flagged ? 2 : 1}
                 strokeDasharray={flagged && !isSelected ? '6 4' : undefined} vectorEffect="non-scaling-stroke" className={tool === 'select' ? 'cursor-move' : 'cursor-pointer'} />
        {design.openings.filter((opening) => opening.wall_id === wall.id).map((opening) => {
          const start = pointAlong(wall, opening.offset_mm), end = pointAlong(wall, opening.offset_mm + opening.width_mm)
          const half = thickness / 2 + pixel
          const gap = [
            { x: start.x + normal.x * half, y: start.y + normal.y * half }, { x: end.x + normal.x * half, y: end.y + normal.y * half },
            { x: end.x - normal.x * half, y: end.y - normal.y * half }, { x: start.x - normal.x * half, y: start.y - normal.y * half },
          ]
          const isOpeningSelected = selectedKeys.has(`opening:${opening.id}`)
          const stroke = isOpeningSelected ? palette.chalk : token.colorText
          const swingEnd = { x: start.x + normal.x * opening.width_mm, y: start.y + normal.y * opening.width_mm }
          return (
            <g key={opening.id} data-kind="opening" data-id={opening.id} className="cursor-move">
              <polygon points={polygonPoints(gap)} fill={background} stroke={isOpeningSelected ? palette.chalk : 'none'} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              {opening.type === 'door' && <>
                <line x1={start.x} y1={start.y} x2={swingEnd.x} y2={swingEnd.y} stroke={stroke} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                <path d={`M ${swingEnd.x} ${swingEnd.y} A ${opening.width_mm} ${opening.width_mm} 0 0 ${normal.x * (end.y - start.y) - normal.y * (end.x - start.x) > 0 ? 0 : 1} ${end.x} ${end.y}`}
                      fill="none" stroke={stroke} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
              </>}
              {opening.type === 'window' && [-0.18, 0.18].map((side) => (
                <line key={side} x1={start.x + normal.x * thickness * side} y1={start.y + normal.y * thickness * side} x2={end.x + normal.x * thickness * side} y2={end.y + normal.y * thickness * side}
                      stroke={palette.chalk} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              ))}
              {(opening.type === 'gate' || opening.type === 'arch') && (
                <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={stroke} strokeWidth={1.5} strokeDasharray="8 5" vectorEffect="non-scaling-stroke" />
              )}
            </g>
          )
        })}
      </g>
    )
  }

  /** A dimension line from `from` to `to` with end ticks and a centred length label. */
  const renderDimension = (key: string, from: Point, to: Point, label: string, normal: Point, color: string, minLabelPx = 46) => {
    const length = distance(from, to)
    const tick = 5 * pixel
    const middle = { x: (from.x + to.x) / 2 + normal.x * 8 * pixel, y: (from.y + to.y) / 2 + normal.y * 8 * pixel }
    let textAngle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
    if (textAngle > 90 || textAngle < -90) textAngle += 180
    return (
      <g key={key} pointerEvents="none">
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {[from, to].map((point, index) => <line key={index} x1={point.x - normal.x * tick} y1={point.y - normal.y * tick} x2={point.x + normal.x * tick} y2={point.y + normal.y * tick} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        {length * view.scale >= minLabelPx && (
          <text x={middle.x} y={middle.y} fontSize={11 * pixel} fill={color} textAnchor="middle" dominantBaseline="middle" fontFamily="IBM Plex Mono, monospace"
                transform={`rotate(${textAngle} ${middle.x} ${middle.y})`}>{label}</text>
        )}
      </g>
    )
  }

  /** Dimension string beside the single selected wall, plus its end-point handles' positions. */
  const renderSelectedWall = (wall: DesignWall) => {
    const angle = wallAngle(wall)
    const normal = { x: -Math.sin(angle), y: Math.cos(angle) }
    const offset = thicknessOf(wall, unitTypes) / 2 + 30 * pixel
    return renderDimension('selected', { x: wall.x1 + normal.x * offset, y: wall.y1 + normal.y * offset }, { x: wall.x2 + normal.x * offset, y: wall.y2 + normal.y * offset },
      units.length(wallLength(wall)), normal, palette.chalk, 0)
  }

  /** Exterior dimension strings: segments between openings, then the overall length further out. */
  const renderDimensions = () => dimensions.map((dimension) => {
    const wall = design.walls.find((item) => item.id === dimension.wallId)
    if (!wall) return null
    const half = thicknessOf(wall, unitTypes) / 2
    const near = half + 22 * pixel, far = half + 44 * pixel
    const at = (along: number, offset: number) => {
      const point = pointAlong(wall, along)
      return { x: point.x + dimension.outward.x * offset, y: point.y + dimension.outward.y * offset }
    }
    const color = token.colorTextSecondary
    return (
      <g key={`dim-${dimension.wallId}`}>
        {dimension.ticks.length > 2 && dimension.ticks.slice(1).map((tick, index) => renderDimension(`${dimension.wallId}-s${index}`, at(dimension.ticks[index], near), at(tick, near),
          units.length(tick - dimension.ticks[index]), dimension.outward, color))}
        {renderDimension(`${dimension.wallId}-all`, at(0, far), at(dimension.length, far), units.length(dimension.length), dimension.outward, palette.chalk)}
      </g>
    )
  })

  const splitPreview = tool === 'split' && cursor ? (() => {
    const wall = wallUnder(cursor.point)
    if (!wall) return null
    const along = splitAlong(wall, cursor.point)
    const point = pointAlong(wall, along)
    const angle = wallAngle(wall)
    const normal = { x: -Math.sin(angle), y: Math.cos(angle) }
    const reach = thicknessOf(wall, unitTypes) / 2 + 10 * pixel
    return (
      <g pointerEvents="none">
        <line x1={point.x - normal.x * reach} y1={point.y - normal.y * reach} x2={point.x + normal.x * reach} y2={point.y + normal.y * reach} stroke={palette.bad} strokeWidth={3} vectorEffect="non-scaling-stroke" />
        <text x={point.x + normal.x * (reach + 14 * pixel)} y={point.y + normal.y * (reach + 14 * pixel)} fontSize={11 * pixel} fill={palette.bad} textAnchor="middle" fontFamily="IBM Plex Mono, monospace">
          {units.length(along)} | {units.length(wallLength(wall) - along)}
        </text>
      </g>
    )
  })() : null

  const toolHint: Record<DesignerTool, string> = {
    select: selected.length > 1 ? `${selected.length} selected · drag to move · R rotate · F flip · Ctrl+D duplicate · Del delete` : 'Click to select · Shift+click adds · drag empty space to box-select · double-click selects connected walls · drag a wall to move it',
    wall: drawFrom ? 'Click to place the next corner · Shift = any angle · Esc / right-click / double-click to finish' : 'Click to start a wall',
    split: 'Click a wall where it should be cut in two',
    measure: measure && !measure.to ? 'Click the second point' : 'Click two points to measure · Esc clears',
    door: 'Click a wall to add a door', window: 'Click a wall to add a window', gate: 'Click a wall to add a gate or gap', label: 'Click to place a room name',
    room: roomPreset ? `Click to place the ${roomPreset.name.toLowerCase()} (top-left corner) · R rotates · Esc stops` : 'Pick a room in the Rooms tab',
    insert: insertSource ? 'Click to place the design (top-left corner) · R rotates · Esc cancels' : 'Pick a design to insert',
  }

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden" style={{ background }} data-plan-editor>
      <svg ref={svgRef} width={size.width} height={size.height} className={`block select-none ${spaceHeld ? 'cursor-grab' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
           onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => setCursor(null)}
           onDoubleClick={onDoubleClick} onContextMenu={(event) => event.preventDefault()}>
        <g transform={`translate(${view.offsetX} ${view.offsetY}) scale(${view.scale})`}>
          {gridLines.map((line) => <line key={line.key} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke="rgba(128,128,128,1)" strokeOpacity={line.major ? 0.28 : 0.12} strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          {ghost && ghost.walls.map((wall) => (
            <polygon key={`ghost-${wall.id}`} points={polygonPoints(wallOutline(wall, thicknessOf(wall, unitTypes), 0, 0))} fill="none" stroke={token.colorTextTertiary}
                     strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          ))}
          {design.walls.map(renderWall)}
          {showDimensions && renderDimensions()}
          {/* the exterior dimension strings already show an exterior wall's length */}
          {singleWall && !(showDimensions && singleWall.kind === 'exterior') && renderSelectedWall(singleWall)}
          {singleWall && (['start', 'end'] as const).map((which) => (
            <circle key={which} data-kind="handle" data-id={singleWall.id} data-which={which} className="cursor-grab"
                    cx={which === 'start' ? singleWall.x1 : singleWall.x2} cy={which === 'start' ? singleWall.y1 : singleWall.y2} r={7 * pixel}
                    fill="#ffffff" stroke={palette.chalk} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          ))}
          {groupBox && (
            <rect x={groupBox.minX - 20 * pixel} y={groupBox.minY - 20 * pixel} width={groupBox.maxX - groupBox.minX + 40 * pixel} height={groupBox.maxY - groupBox.minY + 40 * pixel}
                  fill="none" stroke={palette.chalk} strokeWidth={1} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {design.labels.map((label) => {
            const isSelected = selectedKeys.has(`label:${label.id}`)
            const inside = roomInnerSize(design, label, (wall) => thicknessOf(wall, unitTypes))
            const sizeText = inside && showDimensions ? `${units.length(inside.width)} × ${units.length(inside.depth)}` : null
            // shrink (or shorten) the name to fit its room so neighbouring small rooms never overprint each other
            const fit = fitRoomLabel(label.text, sizeText, inside ? inside.width * view.scale : null, inside ? inside.depth * view.scale : null)
            const lineStep = fit.nameFont * 1.15 * pixel
            // first line's centre, so the whole block (name lines + size line) is centred on the label point
            const nameY = label.y - ((fit.lines.length - 1) * lineStep) / 2 - (fit.sizeFont ? fit.sizeFont * 0.6 * pixel : 0)
            return (
              <g key={label.id} data-kind="label" data-id={label.id} className="cursor-move">
                <title>{sizeText ? `${label.text} · ${sizeText}` : label.text}</title>
                {fit.lines.length ? fit.lines.map((line, index) => (
                  <text key={index} x={label.x} y={nameY + index * lineStep} fontSize={fit.nameFont * pixel} fontWeight={600} textAnchor="middle" dominantBaseline="middle"
                        fill={isSelected ? palette.chalk : token.colorText} className="uppercase" style={{ letterSpacing: '0.06em' }}>{line}</text>
                )) : (
                  <circle cx={label.x} cy={label.y} r={3 * pixel} fill={isSelected ? palette.chalk : token.colorTextSecondary} />
                )}
                {sizeText && fit.sizeFont > 0 && (
                  <text x={label.x} y={nameY + (fit.lines.length - 1) * lineStep + (fit.nameFont * 0.65 + fit.sizeFont * 0.75) * pixel} fontSize={fit.sizeFont * pixel} textAnchor="middle"
                        dominantBaseline="middle" fill={token.colorTextSecondary} fontFamily="IBM Plex Mono, monospace">{sizeText}</text>
                )}
              </g>
            )
          })}
          {marquee && (
            <rect x={Math.min(marquee.from.x, marquee.to.x)} y={Math.min(marquee.from.y, marquee.to.y)} width={Math.abs(marquee.to.x - marquee.from.x)} height={Math.abs(marquee.to.y - marquee.from.y)}
                  fill={palette.chalk} fillOpacity={0.08} stroke={palette.chalk} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
          {splitPreview}
          {measure && (() => {
            const to = measure.to ?? cursor?.point
            if (!to) return null
            const angle = Math.atan2(to.y - measure.from.y, to.x - measure.from.x)
            return renderDimension('measure', measure.from, to, units.length(distance(measure.from, to)), { x: -Math.sin(angle), y: Math.cos(angle) }, palette.bad, 0)
          })()}
          {tool === 'room' && roomPreset && cursor && (() => {
            const edges = roomEdges(cursor.point, roomPreset.width_mm, roomPreset.depth_mm)
            const marks = [...(roomPreset.door ? [{ ...roomPreset.door, color: token.colorText }] : []), ...roomPreset.windows.map((window) => ({ ...window, color: palette.chalk }))]
            return (
              <g pointerEvents="none">
                <rect x={cursor.point.x} y={cursor.point.y} width={roomPreset.width_mm} height={roomPreset.depth_mm} fill={palette.chalk} fillOpacity={0.08}
                      stroke={palette.chalk} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                {marks.map((mark, index) => {
                  const [start, end] = edges[mark.side]
                  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1
                  const along = (offset: number) => ({ x: start.x + ((end.x - start.x) * offset) / length, y: start.y + ((end.y - start.y) * offset) / length })
                  const from = along(mark.offset_mm), to = along(mark.offset_mm + mark.width_mm)
                  return <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={mark.color} strokeWidth={5} vectorEffect="non-scaling-stroke" />
                })}
                <text x={cursor.point.x + roomPreset.width_mm / 2} y={cursor.point.y + roomPreset.depth_mm / 2} fontSize={13 * pixel} fontWeight={600} textAnchor="middle"
                      dominantBaseline="middle" fill={palette.chalk}>{roomPreset.name} · {units.length(roomPreset.width_mm)} × {units.length(roomPreset.depth_mm)}</text>
              </g>
            )
          })()}
          {insertGhost && (
            <g pointerEvents="none">
              {insertGhost.walls.filter((wall) => wall.floor_id === insertSource?.floors[0]?.id).map((wall) => (
                <polygon key={`insert-${wall.id}`} points={polygonPoints(wallOutline(wall, thicknessOf(wall, unitTypes), 0, 0))} fill={palette.chalk} fillOpacity={0.15}
                         stroke={palette.chalk} strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
              ))}
            </g>
          )}
          {tool === 'wall' && drawFrom && cursor && (() => {
            const drawing: DesignWall = { id: 'drawing', x1: drawFrom.x, y1: drawFrom.y, x2: cursor.point.x, y2: cursor.point.y, height_mm: 0, unit_code: settings.default_unit_code, wythes: settings.default_wythes, bond: 'running', kind: 'exterior', floor_id: activeFloorId }
            const length = wallLength(drawing)
            const middle = { x: (drawFrom.x + cursor.point.x) / 2, y: (drawFrom.y + cursor.point.y) / 2 }
            return (
              <g pointerEvents="none">
                {length > 1 && <polygon points={polygonPoints(wallOutline(drawing, thicknessOf(drawing, unitTypes), 0, 0))} fill={activeUnit.color_hex} fillOpacity={0.45} stroke={palette.chalk} strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
                <rect x={middle.x - 46 * pixel} y={middle.y - 30 * pixel} width={92 * pixel} height={20 * pixel} rx={4 * pixel} fill={palette.chalk} />
                <text x={middle.x} y={middle.y - 20 * pixel} fontSize={12 * pixel} fill="#ffffff" textAnchor="middle" dominantBaseline="middle" fontFamily="IBM Plex Mono, monospace">{units.length(length)}</text>
              </g>
            )
          })()}
          {(tool === 'wall' || tool === 'measure') && cursor && (
            <circle cx={cursor.point.x} cy={cursor.point.y} r={5 * pixel} fill={cursor.kind === 'endpoint' ? palette.ok : palette.chalk} stroke="#ffffff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
        </g>
      </svg>
      <div className="pointer-events-none absolute left-3 top-3 max-w-[90%] rounded bg-black/60 px-2 py-1 text-xs text-white">
        <span className="font-semibold">{activeFloor?.name}</span> · {toolHint[tool]}
      </div>
      {tool === 'wall' && settings.snap_to_module && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-black/60 px-2 py-1 text-xs text-white">
          Lengths snap to half-units of {activeUnit.name} ({units.length(unitModuleMm(activeUnit) / 2, 'short')})
        </div>
      )}
    </div>
  )
}

export default memo(PlanEditor)
