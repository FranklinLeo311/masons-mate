/**
 * Small to-scale SVG of a unit's face inside its mortar joint (catalog list swatch).
 */
import { palette } from '../../utils/colors'

/** Face swatch; the longest side is drawn `size` px long. */
export default function UnitFace({ lengthMm, heightMm, jointMm, color, size = 44 }: { lengthMm: number; heightMm: number; jointMm: number; color: string; size?: number }) {
  const outerLength = lengthMm + jointMm, outerHeight = heightMm + jointMm
  const scale = size / Math.max(outerLength, outerHeight, 1)
  return (
    <svg width={Math.max(8, outerLength * scale)} height={Math.max(6, outerHeight * scale)} aria-hidden="true" className="block">
      <rect width="100%" height="100%" fill={palette.mortar} rx="1" />
      <rect x={(jointMm / 2) * scale} y={(jointMm / 2) * scale} width={lengthMm * scale} height={heightMm * scale} fill={color} rx="1" />
    </svg>
  )
}
