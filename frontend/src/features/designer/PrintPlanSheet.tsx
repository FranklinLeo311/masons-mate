/**
 * Printable plan sheet: a title block (company from settings, design name, job / client, date, scale), one page per
 * floor with the plan drawn to a standard scale (walls at their thickness, openings, room names with inside sizes and
 * exterior dimension strings), a 3D snapshot and the take-off summary. Print rules show only #plan-print (same
 * approach as the estimate quote), one floor per printed page.
 */
import { Button, Modal } from 'antd'
import { useMemo } from 'react'
import { useMeta } from '../../api/hooks'
import type { Design, DesignTakeoff, UnitType } from '../../api/types'
import { PrintIcon, useUnits } from '../../components/ui'
import { fmtNumber, todayIso, fmtDate } from '../../utils/format'
import { exteriorDimensions, roomInnerSize, viewOfFloor } from './designModel'
import { cornerEnds, designBounds, pointAlong, thicknessOf, wallAngle, wallOutline, type Point } from './geometry'

interface PrintPlanSheetProps {
  open: boolean
  onClose: () => void
  design: Design
  designName: string
  jobLabel: string | null
  unitTypes: UnitType[]
  takeoff: DesignTakeoff | undefined
  /** PNG data URL of the 3D view, or null when the 3D view was not open. */
  snapshot: string | null
}

/** Print rules: only #plan-print is visible, each floor on its own page. */
const printCss = `
@media print {
  body * { visibility: hidden !important; }
  #plan-print, #plan-print * { visibility: visible !important; }
  #plan-print { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; color: #000; background: #fff; }
  #plan-print .sheet-page { break-after: page; page-break-after: always; }
  #plan-print .sheet-page:last-child { break-after: auto; page-break-after: auto; }
  .ant-modal-mask, .ant-modal-footer, .ant-modal-close { display: none !important; }
  @page { size: A4 portrait; margin: 14mm; }
}`

/** Printable width of an A4 page (mm) used to pick the drawing scale. */
const PRINT_WIDTH_MM = 175
const PRINT_HEIGHT_MM = 170
const STANDARD_SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 1000]
const PLAN_MARGIN_MM = 1600
const polygonPoints = (points: Point[]) => points.map((point) => `${point.x},${point.y}`).join(' ')

/** One floor drawn for print at 1:scale. */
function FloorSheet({ floorView, unitTypes, scale, bounds }: { floorView: Design; unitTypes: UnitType[]; scale: number; bounds: { minX: number; minY: number; maxX: number; maxY: number } }) {
  const units = useUnits()
  const ends = cornerEnds(floorView, unitTypes)
  const dimensions = exteriorDimensions(floorView)
  const width = bounds.maxX - bounds.minX + PLAN_MARGIN_MM * 2, height = bounds.maxY - bounds.minY + PLAN_MARGIN_MM * 2
  const textSize = 2.4 * scale   // 2.4 mm text on paper
  /** One dimension line with ticks and a label. */
  const dimension = (key: string, from: Point, to: Point, label: string, normal: Point, small = false) => {
    const tick = 1.2 * scale
    const middle = { x: (from.x + to.x) / 2 + normal.x * 2 * scale, y: (from.y + to.y) / 2 + normal.y * 2 * scale }
    let angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
    if (angle > 90 || angle < -90) angle += 180
    const showLabel = Math.hypot(to.x - from.x, to.y - from.y) > label.length * textSize * 0.55
    return (
      <g key={key}>
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#333" strokeWidth={0.18 * scale} />
        {[from, to].map((point, index) => <line key={index} x1={point.x - normal.x * tick} y1={point.y - normal.y * tick} x2={point.x + normal.x * tick} y2={point.y + normal.y * tick} stroke="#333" strokeWidth={0.18 * scale} />)}
        {showLabel && <text x={middle.x} y={middle.y} fontSize={small ? textSize * 0.85 : textSize} textAnchor="middle" dominantBaseline="middle" transform={`rotate(${angle} ${middle.x} ${middle.y})`} fontFamily="IBM Plex Mono, monospace">{label}</text>}
      </g>
    )
  }
  return (
    <svg viewBox={`${bounds.minX - PLAN_MARGIN_MM} ${bounds.minY - PLAN_MARGIN_MM} ${width} ${height}`} style={{ width: `${width / scale}mm`, height: `${height / scale}mm` }}>
      {floorView.walls.map((wall) => {
        const thickness = thicknessOf(wall, unitTypes)
        const wallEnds = ends.get(wall.id)
        const startExtension = wallEnds ? (Math.max(...wallEnds.start) > 0 ? Math.max(...wallEnds.start) : Math.min(...wallEnds.start)) : 0
        const endExtension = wallEnds ? (Math.max(...wallEnds.end) > 0 ? Math.max(...wallEnds.end) : Math.min(...wallEnds.end)) : 0
        const angle = wallAngle(wall)
        const normal = { x: -Math.sin(angle), y: Math.cos(angle) }
        return (
          <g key={wall.id}>
            <polygon points={polygonPoints(wallOutline(wall, thickness, startExtension, endExtension))} fill={wall.kind === 'interior' ? '#bbb' : '#555'} stroke="#000" strokeWidth={0.15 * scale} />
            {floorView.openings.filter((opening) => opening.wall_id === wall.id).map((opening) => {
              const start = pointAlong(wall, opening.offset_mm), end = pointAlong(wall, opening.offset_mm + opening.width_mm)
              const half = thickness / 2 + 0.2 * scale
              const gap = [{ x: start.x + normal.x * half, y: start.y + normal.y * half }, { x: end.x + normal.x * half, y: end.y + normal.y * half },
                           { x: end.x - normal.x * half, y: end.y - normal.y * half }, { x: start.x - normal.x * half, y: start.y - normal.y * half }]
              const swingEnd = { x: start.x + normal.x * opening.width_mm, y: start.y + normal.y * opening.width_mm }
              return (
                <g key={opening.id}>
                  <polygon points={polygonPoints(gap)} fill="#fff" />
                  {opening.type === 'window' && <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="#000" strokeWidth={0.25 * scale} />}
                  {opening.type === 'door' && <>
                    <line x1={start.x} y1={start.y} x2={swingEnd.x} y2={swingEnd.y} stroke="#000" strokeWidth={0.2 * scale} />
                    <path d={`M ${swingEnd.x} ${swingEnd.y} A ${opening.width_mm} ${opening.width_mm} 0 0 ${normal.x * (end.y - start.y) - normal.y * (end.x - start.x) > 0 ? 0 : 1} ${end.x} ${end.y}`} fill="none" stroke="#000" strokeWidth={0.15 * scale} strokeDasharray={`${scale} ${scale}`} />
                  </>}
                </g>
              )
            })}
          </g>
        )
      })}
      {floorView.labels.map((label) => {
        const inside = roomInnerSize(floorView, label, (wall) => thicknessOf(wall, unitTypes))
        return (
          <g key={label.id}>
            <text x={label.x} y={label.y} fontSize={textSize * 1.15} fontWeight={700} textAnchor="middle" dominantBaseline="middle" style={{ textTransform: 'uppercase' }}>{label.text}</text>
            {inside && <text x={label.x} y={label.y + textSize * 1.4} fontSize={textSize * 0.9} textAnchor="middle" dominantBaseline="middle" fontFamily="IBM Plex Mono, monospace">{units.length(inside.width)} × {units.length(inside.depth)}</text>}
          </g>
        )
      })}
      {dimensions.map((item) => {
        const wall = floorView.walls.find((entry) => entry.id === item.wallId)!
        const half = thicknessOf(wall, unitTypes) / 2
        const at = (along: number, offset: number) => { const point = pointAlong(wall, along); return { x: point.x + item.outward.x * offset, y: point.y + item.outward.y * offset } }
        const near = half + 5 * scale, far = half + 10 * scale
        return (
          <g key={`dim-${item.wallId}`}>
            {item.ticks.length > 2 && item.ticks.slice(1).map((tick, index) => dimension(`${item.wallId}-${index}`, at(item.ticks[index], near), at(tick, near), units.length(tick - item.ticks[index]), item.outward, true))}
            {dimension(`${item.wallId}-all`, at(0, far), at(item.length, far), units.length(item.length), item.outward)}
          </g>
        )
      })}
    </svg>
  )
}

/** The print preview modal. */
export default function PrintPlanSheet({ open, onClose, design, designName, jobLabel, unitTypes, takeoff, snapshot }: PrintPlanSheetProps) {
  const units = useUnits()
  const { data: meta } = useMeta()
  const company = (key: string) => String(meta?.settings[`company.${key}`] ?? '')
  // one scale for every floor, from the whole design's extent, so pages compare directly
  const { bounds, scale } = useMemo(() => {
    const extent = designBounds(design) ?? { minX: 0, minY: 0, maxX: 10000, maxY: 8000 }
    const width = extent.maxX - extent.minX + PLAN_MARGIN_MM * 2, height = extent.maxY - extent.minY + PLAN_MARGIN_MM * 2
    const needed = Math.max(width / PRINT_WIDTH_MM, height / PRINT_HEIGHT_MM)
    return { bounds: extent, scale: STANDARD_SCALES.find((candidate) => candidate >= needed) ?? Math.ceil(needed / 100) * 100 }
  }, [design])
  const floors = design.floors.filter((floor) => design.walls.some((wall) => wall.floor_id === floor.id))

  /** Title block repeated on every page. */
  const titleBlock = (pageTitle: string, page: number) => (
    <div className="flex items-end justify-between gap-4 border-b-2 border-black pb-2">
      <div>
        <div className="text-lg font-bold">{company('name') || "Mason's Mate"}</div>
        <div className="text-[11px]">{[company('address'), company('phone'), company('email')].filter(Boolean).join(' · ')}</div>
      </div>
      <div className="text-right text-[11px] leading-tight">
        <div className="text-base font-bold">{designName}</div>
        {jobLabel && <div>{jobLabel}</div>}
        <div>{pageTitle} · Scale 1:{scale} (A4) · {fmtDate(todayIso())} · Sheet {page} of {floors.length + 1}</div>
      </div>
    </div>
  )

  return (
    <Modal open={open} onCancel={onClose} title="Print plan" width={900} destroyOnHidden
           footer={[<Button key="close" onClick={onClose}>Close</Button>, <Button key="print" type="primary" icon={<PrintIcon />} onClick={() => window.print()}>Print</Button>]}>
      <div id="plan-print" className="bg-white p-4 text-[12px] text-black">
        <style>{printCss}</style>
        {floors.map((floor, index) => (
          <div key={floor.id} className="sheet-page mb-8 flex flex-col gap-3">
            {titleBlock(floor.name, index + 1)}
            <div className="overflow-auto"><FloorSheet floorView={viewOfFloor(design, floor.id)} unitTypes={unitTypes} scale={scale} bounds={bounds} /></div>
            <div className="text-[10px]">Dimensions are to wall centre lines along exterior walls (segments between openings, then overall). Room sizes are clear inside sizes. Check figures, do not scale off the print.</div>
          </div>
        ))}
        <div className="sheet-page flex flex-col gap-3">
          {titleBlock('3D view and quantities', floors.length + 1)}
          {snapshot ? <img src={snapshot} alt="3D view of the design" className="max-h-[110mm] w-full object-contain" />
            : <div className="rounded border border-dashed border-neutral-400 p-4 text-center text-[11px]">Open the 3D or Split view before printing to include a 3D picture.</div>}
          {takeoff && (
            <table className="w-full border-collapse text-[11px]">
              <tbody>
                {takeoff.units_by_type.map((unitType) => (
                  <tr key={unitType.unit_code} className="border-b border-neutral-300"><td className="py-1">{unitType.unit_name}</td><td className="text-right">{fmtNumber(unitType.units_to_order)} to order ({fmtNumber(unitType.units_before_waste)} + waste)</td></tr>
                ))}
                {([
                  ['Mortar', `${units.volume(takeoff.totals.mortar_m3)} · ${fmtNumber(takeoff.totals.premix_bags)} pre-mix bags`],
                  ['Wall run / net face', `${units.length(takeoff.totals.wall_length_m * 1000)} · ${units.area(takeoff.totals.net_m2)}`],
                  ['Lintels', `${takeoff.totals.lintel_count} · ${units.length(takeoff.totals.lintel_m * 1000)}`],
                  ['Footing concrete', units.volume(takeoff.totals.footing_m3)],
                  ['Slabs', `${units.volume(takeoff.totals.slab_m3)} · ${units.area(takeoff.totals.floor_area_m2)}`],
                  ...(takeoff.roof && takeoff.roof.type !== 'none' ? [['Roof', `${takeoff.roof.type} · ${units.area(takeoff.roof.surface_area_m2 || takeoff.roof.plan_area_m2)}`]] : []),
                  ['Mason-days', fmtNumber(takeoff.totals.mason_days, 1)],
                ] as [string, string][]).map(([label, value]) => (
                  <tr key={label} className="border-b border-neutral-300"><td className="py-1">{label}</td><td className="text-right">{value}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Modal>
  )
}
