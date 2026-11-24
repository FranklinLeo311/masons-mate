/**
 * 3D panel of the designer: the house scene plus its overlay controls — build progress (walls rise course by course
 * across every floor, handy for walking a client through the job) and Brick detail / Solid (solid is automatic for
 * very large designs).
 * The build slider is a native range input: the Ant Design Slider re-aligned its value tooltip and re-focused its
 * handle through internal state on every step, and with the scene re-rendering in between that chain hit React's
 * "Maximum update depth exceeded" and froze the page. A native range has no internal state, popup or focus effects
 * and keeps keyboard (arrows, Home / End, Page Up / Down) and drag support.
 */
import { Segmented, theme } from 'antd'
import { memo, useDeferredValue, useMemo, useState } from 'react'
import type { Design, UnitType } from '../../../api/types'
import { FitIcon, IconButton } from '../../../components/ui'
import { useSetting } from '../../../api/hooks'
import { fmtNumber } from '../../../utils/format'
import { floorElevations } from '../designModel'
import HouseScene, { AUTO_SOLID_UNIT_LIMIT } from './HouseScene'

interface HouseViewerProps {
  design: Design
  unitTypes: UnitType[]
  /** Units in the latest take-off (decides the automatic solid mode). */
  unitCount: number
  selectedWallId: string | null
  onSelectWall: (wallId: string) => void
}

type DetailMode = 'auto' | 'brick' | 'solid'

/** 3D view with progress and detail controls. */
function HouseViewer({ design, unitTypes, unitCount, selectedWallId, onSelectWall }: HouseViewerProps) {
  const { token } = theme.useToken()
  const [progress, setProgress] = useState(100)
  const deferredProgress = useDeferredValue(progress)
  const [detail, setDetail] = useState<DetailMode>('auto')
  // bumping this remounts the canvas so the camera re-frames the whole house (e.g. after adding a floor)
  const [viewKey, setViewKey] = useState(0)
  const slabThickness = Number(useSetting<number>('design.slab_thickness_mm', 100))
  const dark = token.colorBgContainer !== '#ffffff'
  const solid = detail === 'solid' || (detail === 'auto' && unitCount > AUTO_SOLID_UNIT_LIMIT)

  // which floor the build has reached at the current progress
  const stage = useMemo(() => {
    const elevations = floorElevations(design)
    const top = design.floors.reduce((highest, floor) => Math.max(highest, (elevations.get(floor.id) ?? 0) + floor.height_mm), 0)
    const reached = (progress / 100) * top
    const floor = [...design.floors].reverse().find((item) => (elevations.get(item.id) ?? 0) <= reached) ?? design.floors[0]
    return progress >= 100 ? (design.roof.type === 'none' ? 'complete' : 'roof on') : floor?.name ?? ''
  }, [design, progress])

  if (!design.walls.length) {
    return <div className="flex h-full items-center justify-center text-sm opacity-60">Draw a wall on the plan to see it in 3D.</div>
  }
  return (
    <div className="relative h-full w-full" data-house-canvas>
      <HouseScene key={viewKey} design={design} unitTypes={unitTypes} progress={deferredProgress / 100} solid={solid} dark={dark} slabThicknessMm={slabThickness}
                  selectedWallId={selectedWallId} onSelectWall={onSelectWall} />
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center gap-3 rounded-lg px-3 py-2 shadow-md md:right-auto md:w-[560px]"
           style={{ background: token.colorBgElevated }}>
        <span className="text-xs font-semibold uppercase tracking-wide opacity-70">Build</span>
        <input type="range" className="build-progress min-w-[140px] flex-1" min={0} max={100} step={1} value={progress} aria-label="Build progress"
               style={{ accentColor: token.colorPrimary }} onChange={(event) => setProgress(Number(event.target.value))} />
        <span className="num w-[150px] whitespace-nowrap text-xs" aria-live="polite">{progress}% · {stage}</span>
        <Segmented size="small" value={detail} onChange={(value) => setDetail(value as DetailMode)}
                   options={[{ label: 'Auto', value: 'auto' }, { label: 'Bricks', value: 'brick' }, { label: 'Solid', value: 'solid' }]} />
      </div>
      <div className="absolute left-3 top-3">
        <IconButton tooltip="Reset view" size="middle" icon={<FitIcon />} onClick={() => setViewKey((key) => key + 1)} aria-label="Reset 3D view" />
      </div>
      <div className="pointer-events-none absolute right-3 top-3 rounded bg-black/55 px-2 py-1 text-xs text-white">
        {solid ? 'Solid walls' : `${fmtNumber(unitCount)} units`} · {design.floors.length} floor{design.floors.length > 1 ? 's' : ''} · drag to orbit · right-drag to pan · scroll to zoom
      </div>
    </div>
  )
}

export default memo(HouseViewer)
