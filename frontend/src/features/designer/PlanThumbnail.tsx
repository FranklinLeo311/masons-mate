/**
 * Small static SVG of a design's ground-floor walls and openings (template cards, design lists).
 * Accepts saved v1 or v2 designs (normalised here); a multi-storey design shows how many floors it has.
 */
import { useMemo } from 'react'
import type { Design } from '../../api/types'
import { palette } from '../../utils/colors'
import { normalizeDesign, viewOfFloor } from './designModel'
import { designBounds, pointAlong } from './geometry'

/** Plan drawing scaled to fit `size` × `size * 0.7` px. */
export default function PlanThumbnail({ design: saved, size = 180 }: { design: Design; size?: number }) {
  const full = useMemo(() => normalizeDesign(saved), [saved])
  const design = useMemo(() => viewOfFloor(full, full.floors[0].id), [full])
  const bounds = designBounds(design)
  const height = Math.round(size * 0.7)
  if (!bounds || !design.walls.length) {
    return <div className="flex items-center justify-center rounded border border-dashed border-neutral-400/50 text-xs opacity-60" style={{ width: size, height }}>Empty plan</div>
  }
  const margin = 600
  const width = Math.max(1, bounds.maxX - bounds.minX) + margin * 2
  const depth = Math.max(1, bounds.maxY - bounds.minY) + margin * 2
  const strokeWidth = Math.max(width, depth) / 45
  return (
    <div className="relative" style={{ width: size, height }}>
      <svg width={size} height={height} viewBox={`${bounds.minX - margin} ${bounds.minY - margin} ${width} ${depth}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {design.walls.map((wall) => (
          <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2} stroke={wall.kind === 'interior' ? '#8a8f8c' : palette.primary}
                strokeWidth={wall.kind === 'interior' ? strokeWidth * 0.6 : strokeWidth} strokeLinecap="square" />
        ))}
        {design.openings.map((opening) => {
          const wall = design.walls.find((item) => item.id === opening.wall_id)
          if (!wall) return null
          const start = pointAlong(wall, opening.offset_mm), end = pointAlong(wall, opening.offset_mm + opening.width_mm)
          return <line key={opening.id} x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke={opening.type === 'window' ? palette.chalk : '#f4f2ee'} strokeWidth={strokeWidth * 0.7} />
        })}
      </svg>
      {full.floors.length > 1 && <span className="absolute right-1 top-1 rounded bg-black/55 px-1 text-[10px] text-white">{full.floors.length} floors</span>}
    </div>
  )
}
