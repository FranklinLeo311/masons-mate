/**
 * Room library of the designer: ready-made rooms (bedroom, washroom, kitchen…) from GET /room-presets, grouped by
 * category with a small plan icon and size. Picking one switches the plan to the Room tool; R or the rotate button
 * turns it 90° before it is placed.
 */
import { Alert, Button, Spin } from 'antd'
import { memo } from 'react'
import type { RoomPreset, RoomSide } from '../../api/types'
import { RedoIcon, SecondaryText, useUnits } from '../../components/ui'
import { palette } from '../../utils/colors'
import { roomEdges } from './designModel'
import { useRoomPresets } from './designApi'

interface RoomsPanelProps {
  selectedCode: string | null
  quarterTurns: number
  readOnly: boolean
  onPick: (preset: RoomPreset) => void
  onRotate: () => void
}

/** Tiny plan of a room: outline, door (dark) and windows (blue). */
export function RoomIcon({ preset, size = 44 }: { preset: RoomPreset; size?: number }) {
  const scale = (size - 6) / Math.max(preset.width_mm, preset.depth_mm)
  const width = preset.width_mm * scale, depth = preset.depth_mm * scale
  const edges = roomEdges({ x: 3, y: 3 }, width, depth)
  /** Segment of a room side between two offsets (mm) in icon pixels. */
  const segment = (side: RoomSide, offset: number, length: number) => {
    const [start, end] = edges[side]
    const total = Math.hypot(end.x - start.x, end.y - start.y) || 1
    const at = (distanceMm: number) => ({ x: start.x + ((end.x - start.x) * distanceMm * scale) / total, y: start.y + ((end.y - start.y) * distanceMm * scale) / total })
    return [at(offset), at(offset + length)]
  }
  return (
    <svg width={size} height={size} aria-hidden="true" className="shrink-0">
      <rect x={3} y={3} width={width} height={depth} fill="none" stroke={palette.primary} strokeWidth={2.5} />
      {preset.windows.map((window, index) => { const [from, to] = segment(window.side, window.offset_mm, window.width_mm); return <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={palette.chalk} strokeWidth={3.5} /> })}
      {preset.door && (() => { const [from, to] = segment(preset.door.side, preset.door.offset_mm, preset.door.width_mm); return <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#f4f2ee" strokeWidth={4} /> })()}
    </svg>
  )
}

/** The room library list. */
function RoomsPanel({ selectedCode, quarterTurns, readOnly, onPick, onRotate }: RoomsPanelProps) {
  const units = useUnits()
  const { data: presets, isLoading, error } = useRoomPresets()
  if (isLoading) return <Spin className="m-6" />
  if (error || !presets) return <Alert type="warning" showIcon title="The room library is not available yet." description="Check that the API is running and the room presets are set up." />
  const categories = [...new Set(presets.map((preset) => preset.category))]
  return (
    <div className="flex flex-col gap-3">
      <SecondaryText small>Pick a room, then click on the plan to place its top-left corner. Its walls, door, windows and name are added to the floor you are editing; walls that already exist are reused.</SecondaryText>
      {selectedCode && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--ant-color-primary-bg)] px-2 py-1 text-sm">
          <span>Placing <b>{presets.find((preset) => preset.code === selectedCode)?.name}</b>{quarterTurns ? ` · turned ${quarterTurns * 90}°` : ''}</span>
          <Button size="small" icon={<RedoIcon />} onClick={onRotate}>Rotate (R)</Button>
        </div>
      )}
      {categories.map((category) => (
        <div key={category} className="flex flex-col gap-1">
          <div className="figure-label">{category}</div>
          {presets.filter((preset) => preset.category === category).map((preset) => (
            <button key={preset.code} type="button" disabled={readOnly} onClick={() => onPick(preset)}
                    className={`flex cursor-pointer items-center gap-3 rounded-md border bg-transparent px-2 py-1.5 text-left transition-colors ${preset.code === selectedCode ? 'border-brick' : 'border-neutral-400/30 hover:border-neutral-400'}`}>
              <RoomIcon preset={preset} />
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{preset.name}</span>
                <span className="num text-xs opacity-70">{units.length(preset.width_mm)} × {units.length(preset.depth_mm)} · {preset.windows.length} window{preset.windows.length === 1 ? '' : 's'}{preset.door ? ' · door' : ''}</span>
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

export default memo(RoomsPanel)
