/**
 * Wall elevation (mason's view): the face of one wall drawn brick by brick in its bond (components/three/brickLayout),
 * with corner interlock, openings, lintels and sills, cut units highlighted, a story pole on the left (a mark every
 * course, numbered every 5 courses, spacing from the take-off's story-pole figures) and dimensions (length, height,
 * opening widths, sills and heads). Wheel zooms, drag pans, "Fit" re-frames.
 */
import { Button, Tag, theme } from 'antd'
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Design, DesignTakeoff, UnitType } from '../../api/types'
import { courseHeightMm, layoutWallUnits, wallThicknessMm, type OpeningCut } from '../../components/three/brickLayout'
import { FitIcon, SecondaryText, useUnits } from '../../components/ui'
import { palette } from '../../utils/colors'
import { fmtNumber } from '../../utils/format'
import { viewOfFloor } from './designModel'
import { cornerEnds, openingCut, unitFor, wallLength } from './geometry'

interface ElevationViewProps {
  design: Design
  wallId: string | null
  unitTypes: UnitType[]
  /** The wall's take-off row (story-pole figures), when the take-off has it. */
  row: DesignTakeoff['walls'][number] | undefined
}

/** Lintel bearing on each side of an opening (mm) — same as the 3D view. */
const LINTEL_BEARING_MM = 200
/** Room around the wall for the story pole and dimensions (mm). */
const MARGIN_MM = 1100
const CUT_COLOR = '#e8a33d'

interface ViewBox { x: number; y: number; width: number; height: number }

/** Elevation of the selected wall. */
function ElevationView({ design, wallId, unitTypes, row }: ElevationViewProps) {
  const { token } = theme.useToken()
  const units = useUnits()
  const wall = design.walls.find((item) => item.id === wallId)
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ x: number; y: number; box: ViewBox } | null>(null)

  const layout = useMemo(() => {
    if (!wall) return null
    const unit = unitFor(unitTypes, wall.unit_code)
    const length = wallLength(wall)
    const ends = cornerEnds(viewOfFloor(design, wall.floor_id), unitTypes).get(wall.id) ?? { start: [0, 0] as [number, number], end: [0, 0] as [number, number] }
    const openings = design.openings.filter((opening) => opening.wall_id === wall.id)
    const lintelHeight = courseHeightMm(unit) * (unit.height_mm < 120 ? 2 : 1)
    const cuts: OpeningCut[] = []
    const lintels: OpeningCut[] = []
    for (const opening of openings) {
      const cut = openingCut(opening)
      cuts.push(cut)
      if (cut.top_mm < wall.height_mm - 1 && opening.type !== 'gate') {
        const lintel = { start_mm: Math.max(0, cut.start_mm - LINTEL_BEARING_MM), end_mm: Math.min(length, cut.end_mm + LINTEL_BEARING_MM), bottom_mm: cut.top_mm, top_mm: Math.min(wall.height_mm, cut.top_mm + lintelHeight) }
        cuts.push(lintel)
        lintels.push(lintel)
      }
    }
    const boxes = layoutWallUnits({ length_mm: length, height_mm: wall.height_mm, unit, wythes: wall.wythes, bond: wall.bond, openings: cuts, startExtension: ends.start, endExtension: ends.end })
    // the face we look at: headers plus the first wythe's stretchers
    const faceZ = Math.min(...boxes.map((box) => box.z0))
    const face = boxes.filter((box) => box.header || Math.abs(box.z0 - faceZ) < 0.5)
    const isCut = (box: (typeof face)[number]) => (box.x1 - box.x0) < (box.header ? unit.depth_mm : unit.length_mm) - 1 || (box.y1 - box.y0) < unit.height_mm - 1
    return { unit, length, openings, lintels, face, isCut, cutCount: face.filter(isCut).length, startX: -Math.max(...ends.start), endX: length + Math.max(...ends.end), thickness: wallThicknessMm(unit, wall.wythes) }
  }, [wall, design, unitTypes])

  const fitBox = useMemo<ViewBox | null>(() => (wall && layout
    ? { x: layout.startX - MARGIN_MM, y: -MARGIN_MM * 0.6, width: layout.endX - layout.startX + MARGIN_MM * 2, height: wall.height_mm + MARGIN_MM * 1.4 } : null), [wall, layout])
  const [viewBox, setViewBox] = useState<ViewBox | null>(fitBox)
  // a different wall (or its size) re-frames the view
  useEffect(() => { setViewBox(fitBox) }, [fitBox])

  // Wheel zoom about the cursor (non-passive so the page does not scroll).
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const factor = event.deltaY < 0 ? 1 / 1.15 : 1.15
      setViewBox((box) => {
        if (!box) return box
        const pointX = box.x + ((event.clientX - rect.left) / rect.width) * box.width, pointY = box.y + ((event.clientY - rect.top) / rect.height) * box.height
        return { x: pointX - (pointX - box.x) * factor, y: pointY - (pointY - box.y) * factor, width: box.width * factor, height: box.height * factor }
      })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  if (!wall || !layout || !viewBox) {
    return <div className="flex h-full items-center justify-center p-6 text-center text-sm opacity-60">Select one wall on the plan to see its elevation brick by brick.</div>
  }

  const height = wall.height_mm
  /** Elevation y (up from the footing) -> SVG y. */
  const toY = (up: number) => height - up
  const poleSpacing = row?.pole_spacing_mm ?? courseHeightMm(layout.unit)
  const poleCourses = row?.whole_courses ?? Math.round(height / poleSpacing)
  const poleX = layout.startX - 450
  // mm per screen pixel (the svg fits the pane), so text and strokes keep a readable on-screen size
  const paneWidth = containerRef.current?.clientWidth || 900, paneHeight = containerRef.current?.clientHeight || 600
  const scale = Math.max(viewBox.width / paneWidth, viewBox.height / paneHeight, 0.05)
  const text = (value: number) => Math.max(40, value * scale)

  /** Starts a pan drag. */
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => { dragRef.current = { x: event.clientX, y: event.clientY, box: viewBox }; event.currentTarget.setPointerCapture(event.pointerId) }
  /** Pans while dragging. */
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const rect = containerRef.current?.getBoundingClientRect()
    if (!drag || !rect) return
    const ratio = Math.max(drag.box.width / rect.width, drag.box.height / rect.height)
    setViewBox({ ...drag.box, x: drag.box.x - (event.clientX - drag.x) * ratio, y: drag.box.y - (event.clientY - drag.y) * ratio })
  }
  const jointColor = token.colorBgContainer === '#ffffff' ? palette.mortar : '#4a4740'

  return (
    <div className="relative h-full w-full" style={{ background: token.colorBgContainer }}>
      <div ref={containerRef} className="h-full w-full cursor-grab" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { dragRef.current = null }}>
        <svg className="h-full w-full" viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`} preserveAspectRatio="xMidYMid meet" data-elevation>
          {/* mortar behind the units */}
          <rect x={layout.startX} y={toY(height)} width={layout.endX - layout.startX} height={height} fill={jointColor} />
          {layout.openings.map((opening) => (
            <rect key={`hole-${opening.id}`} x={opening.offset_mm} y={toY(opening.sill_mm + opening.height_mm)} width={opening.width_mm} height={opening.height_mm}
                  fill={opening.type === 'window' ? '#cfe3f3' : opening.type === 'door' ? '#8a5d36' : token.colorBgContainer} />
          ))}
          {layout.face.map((box, index) => (
            <rect key={index} x={box.x0} y={toY(box.y1)} width={box.x1 - box.x0} height={box.y1 - box.y0}
                  fill={layout.isCut(box) ? CUT_COLOR : layout.unit.color_hex} fillOpacity={box.header ? 0.85 : 1} stroke="rgba(0,0,0,0.18)" strokeWidth={scale * 0.6} />
          ))}
          {layout.lintels.map((lintel, index) => (
            <rect key={`lintel-${index}`} x={lintel.start_mm} y={toY(lintel.top_mm)} width={lintel.end_mm - lintel.start_mm} height={lintel.top_mm - lintel.bottom_mm} fill="#5d6266" />
          ))}
          {/* story pole */}
          <line x1={poleX} y1={toY(0)} x2={poleX} y2={toY(height)} stroke={palette.chalk} strokeWidth={scale * 1.5} />
          {Array.from({ length: poleCourses + 1 }, (_, course) => {
            const up = Math.min(height, course * poleSpacing)
            const numbered = course % 5 === 0
            return (
              <g key={`pole-${course}`}>
                <line x1={poleX - (numbered ? 120 : 60)} y1={toY(up)} x2={poleX} y2={toY(up)} stroke={palette.chalk} strokeWidth={scale * (numbered ? 1.5 : 0.8)} />
                {numbered && course > 0 && <text x={poleX - 150} y={toY(up)} fontSize={text(11)} textAnchor="end" dominantBaseline="middle" fill={palette.chalk} fontFamily="IBM Plex Mono, monospace">{course}</text>}
              </g>
            )
          })}
          {/* dimensions: overall length below, height on the right, openings */}
          <line x1={0} y1={toY(-250)} x2={layout.length} y2={toY(-250)} stroke={token.colorText} strokeWidth={scale} />
          {[0, layout.length].map((x) => <line key={`lt-${x}`} x1={x} y1={toY(-180)} x2={x} y2={toY(-320)} stroke={token.colorText} strokeWidth={scale} />)}
          <text x={layout.length / 2} y={toY(-420)} fontSize={text(12)} textAnchor="middle" fill={token.colorText} fontFamily="IBM Plex Mono, monospace">{units.length(layout.length)}</text>
          <line x1={layout.endX + 300} y1={toY(0)} x2={layout.endX + 300} y2={toY(height)} stroke={token.colorText} strokeWidth={scale} />
          <text x={layout.endX + 380} y={toY(height / 2)} fontSize={text(12)} fill={token.colorText} dominantBaseline="middle" fontFamily="IBM Plex Mono, monospace">{units.length(height)}</text>
          {layout.openings.map((opening) => (
            <g key={`dim-${opening.id}`}>
              <text x={opening.offset_mm + opening.width_mm / 2} y={toY(opening.sill_mm + opening.height_mm) - 60} fontSize={text(10)} textAnchor="middle" fill={palette.chalk} fontFamily="IBM Plex Mono, monospace">
                {units.length(opening.width_mm)} × {units.length(opening.height_mm)}
              </text>
              {opening.sill_mm > 0 && <text x={opening.offset_mm + opening.width_mm / 2} y={toY(opening.sill_mm) + text(14)} fontSize={text(9)} textAnchor="middle" fill={token.colorTextSecondary} fontFamily="IBM Plex Mono, monospace">sill {units.length(opening.sill_mm)}</text>}
            </g>
          ))}
        </svg>
      </div>
      <div className="pointer-events-none absolute left-3 top-3 flex max-w-[92%] flex-col gap-1 rounded bg-black/60 px-2 py-1 text-xs text-white">
        <span><b>Wall {wall.id.toUpperCase()}</b> · {layout.unit.name} · {wall.bond} bond · {units.length(layout.length)} × {units.length(height)}</span>
        <span>Story pole: {fmtNumber(poleCourses)} courses at {units.length(poleSpacing, 'short')}
          {row && Math.abs(row.bed_joint_adjust_mm) > 0.2 ? ` (${row.bed_joint_adjust_mm > 0 ? 'open' : 'close'} each bed joint ${units.length(Math.abs(row.bed_joint_adjust_mm), 'short')})` : ''}
        </span>
      </div>
      <div className="absolute right-3 top-3 flex items-center gap-2">
        <Tag color="orange" className="!m-0">{fmtNumber(layout.cutCount)} cut units</Tag>
        {row && <Tag className="!m-0">{fmtNumber(row.units)} to order</Tag>}
        <Button size="small" icon={<FitIcon />} onClick={() => setViewBox(fitBox)}>Fit</Button>
      </div>
      <SecondaryText small className="pointer-events-none absolute bottom-2 left-3">Orange = cut units · marks on the blue story pole every course, numbered every 5 · wheel zooms, drag pans</SecondaryText>
    </div>
  )
}

export default memo(ElevationView)
