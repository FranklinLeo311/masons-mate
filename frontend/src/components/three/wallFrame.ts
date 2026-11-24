/**
 * Placing wall-local boxes (mm, x along the wall, y up, z across) into the 3D world (metres).
 * Plan coordinates (x, y) map to world (x, z); a wall at plan angle θ is rotated by −θ about the vertical axis.
 * `baseY` lifts a wall to its floor's elevation (multi-storey designs).
 */
import type { BoxTransform } from './InstancedBoxes'

const MM_TO_M = 0.001

/** Where a wall sits in the world: its start point (plan mm), plan direction angle (radians) and base elevation (mm). */
export interface WallFrame { startX: number; startY: number; angle: number; baseY: number }

/** Builds the frame of a wall from its plan end points and the elevation of its floor. */
export const wallFrame = (x1: number, y1: number, x2: number, y2: number, baseY = 0): WallFrame => ({ startX: x1, startY: y1, angle: Math.atan2(y2 - y1, x2 - x1), baseY })

/** A wall-local box (mm) as a world transform (m), optionally shrunk by `inset` mm on every side. */
export function toWorldBox(frame: WallFrame, box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }, inset = 0): BoxTransform {
  const centerAlong = (box.x0 + box.x1) / 2, centerUp = (box.y0 + box.y1) / 2, centerAcross = (box.z0 + box.z1) / 2
  const cos = Math.cos(frame.angle), sin = Math.sin(frame.angle)
  return {
    position: [
      (frame.startX + centerAlong * cos - centerAcross * sin) * MM_TO_M,
      ((frame.baseY ?? 0) + centerUp) * MM_TO_M,
      (frame.startY + centerAlong * sin + centerAcross * cos) * MM_TO_M,
    ],
    size: [Math.max(0.0005, (box.x1 - box.x0 - inset * 2) * MM_TO_M), Math.max(0.0005, (box.y1 - box.y0 - inset * 2) * MM_TO_M), Math.max(0.0005, (box.z1 - box.z0 - inset * 2) * MM_TO_M)],
    rotationY: -frame.angle,
  }
}
