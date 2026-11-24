/**
 * To-scale wall elevation for the Brick & Block calculator: running-bond courses drawn with an SVG pattern
 * (one tile = two courses, so walls of any size stay cheap to draw), openings spread evenly along the wall,
 * and chalk-blue dimension lines for length and height.
 */
import { theme } from 'antd'
import { useId } from 'react'
import { useUnits } from '../../components/ui'
import { palette } from '../../utils/colors'

export interface ElevationOpening { width_mm: number; height_mm: number; quantity: number }

interface WallElevationProps {
  lengthMm: number
  heightMm: number
  unitLengthMm: number
  unitHeightMm: number
  jointMm: number
  faceColor: string
  openings: ElevationOpening[]
}

/** Elevation drawing of the wall with its bricks or blocks and openings. */
export default function WallElevation({ lengthMm, heightMm, unitLengthMm, unitHeightMm, jointMm, faceColor, openings }: WallElevationProps) {
  const { token } = theme.useToken()
  const units = useUnits()
  const patternId = useId().replace(/:/g, '')
  if (!(lengthMm > 0 && heightMm > 0)) return null

  const margin = Math.max(lengthMm, heightMm) * 0.07
  const fontSize = margin * 0.42
  const moduleLength = unitLengthMm + jointMm
  const courseHeight = unitHeightMm + jointMm
  const drawable = moduleLength > 0 && courseHeight > 0
  // courses are laid from the bottom, so shift the pattern to start on the base line
  const patternShift = drawable ? heightMm % (2 * courseHeight) : 0

  // one copy per opening, spread evenly along the wall; doors sit on the base, windows near the top
  const placed = openings.flatMap((opening) => Array.from({ length: Math.min(opening.quantity, 30) }, () => opening))
  const slot = lengthMm / Math.max(1, placed.length)
  const openingRects = placed.map((opening, index) => {
    const width = Math.min(opening.width_mm, slot * 0.9, lengthMm)
    const height = Math.min(opening.height_mm, heightMm)
    const bottom = height >= heightMm * 0.6 ? 0 : Math.max(0, heightMm * 0.85 - height)
    return { x: slot * index + (slot - width) / 2, y: heightMm - bottom - height, width, height }
  })

  return (
    <svg viewBox={`${-margin * 1.6} ${-margin * 0.3} ${lengthMm + margin * 1.9} ${heightMm + margin * 1.6}`}
         className="block max-h-64 w-full" role="img" aria-label={`Wall elevation ${units.length(lengthMm)} by ${units.length(heightMm)}`}>
      <defs>
        {drawable && (
          <pattern id={patternId} patternUnits="userSpaceOnUse" width={moduleLength} height={2 * courseHeight} patternTransform={`translate(0 ${patternShift})`}>
            <rect width={moduleLength} height={2 * courseHeight} fill={palette.mortar} />
            <rect x={jointMm / 2} y={jointMm / 2} width={unitLengthMm} height={unitHeightMm} fill={faceColor} />
            <rect x={jointMm / 2 - moduleLength / 2} y={courseHeight + jointMm / 2} width={unitLengthMm} height={unitHeightMm} fill={faceColor} opacity="0.88" />
            <rect x={jointMm / 2 + moduleLength / 2} y={courseHeight + jointMm / 2} width={unitLengthMm} height={unitHeightMm} fill={faceColor} opacity="0.88" />
          </pattern>
        )}
      </defs>
      <rect x="0" y="0" width={lengthMm} height={heightMm} fill={drawable ? `url(#${patternId})` : faceColor} />
      {openingRects.map((rect, index) => (
        <rect key={index} {...rect} fill={token.colorBgContainer} stroke={palette.chalk} strokeWidth={fontSize * 0.12} strokeDasharray={`${fontSize * 0.4} ${fontSize * 0.3}`} />
      ))}
      <g stroke={palette.chalk} strokeWidth={fontSize * 0.08} fill="none">
        <path d={`M0 ${heightMm + margin * 0.45} H${lengthMm} M0 ${heightMm + margin * 0.25} v${margin * 0.4} M${lengthMm} ${heightMm + margin * 0.25} v${margin * 0.4}`} />
        <path d={`M${-margin * 0.45} 0 V${heightMm} M${-margin * 0.65} 0 h${margin * 0.4} M${-margin * 0.65} ${heightMm} h${margin * 0.4}`} />
      </g>
      <g fill={palette.chalk} fontSize={fontSize} fontFamily="IBM Plex Mono, monospace" fontWeight={600}>
        <text x={lengthMm / 2} y={heightMm + margin * 1.1} textAnchor="middle">{units.length(lengthMm)}</text>
        <text transform={`translate(${-margin * 0.7} ${heightMm / 2}) rotate(-90)`} textAnchor="middle">{units.length(heightMm)}</text>
      </g>
    </svg>
  )
}
