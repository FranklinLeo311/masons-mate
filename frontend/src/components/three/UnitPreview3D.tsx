/**
 * Reusable orbitable 3D preview of one brick / block / paver size: a single unit in front of a small panel laid in
 * running bond (pavers lie flat as a patch). Updates live as the size, joint or colour changes.
 */
import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useMemo } from 'react'
import type { UnitCategory } from '../../api/types'
import { palette } from '../../utils/colors'
import { layoutMortar, layoutWallUnits, type UnitSize } from './brickLayout'
import InstancedBoxes from './InstancedBoxes'
import { toWorldBox, wallFrame } from './wallFrame'

interface UnitPreview3DProps {
  unit: UnitSize
  color: string
  category: UnitCategory
  /** Canvas height in px. */
  height?: number
}

/** Panel size per category: [units along, courses]. */
const PANEL_SIZE: Record<UnitCategory, [number, number]> = { brick: [4, 9], block: [3, 5], paver: [5, 7] }

/** True when every dimension is a usable positive number. */
const isUsable = (unit: UnitSize) => [unit.length_mm, unit.height_mm, unit.depth_mm].every((value) => Number.isFinite(value) && value > 0) && unit.joint_mm >= 0

/** Scene contents: the single unit, the panel and its mortar. */
function PreviewScene({ unit, color, category }: Omit<UnitPreview3DProps, 'height'>) {
  const [unitsAlong, courses] = PANEL_SIZE[category]
  const module = unit.length_mm + unit.joint_mm
  const panelLength = unitsAlong * module + module / 2
  const panelHeight = courses * (unit.height_mm + unit.joint_mm)
  const frame = useMemo(() => wallFrame(0, 0, 1, 0), [])

  const { unitBoxes, mortarBoxes, singleUnit } = useMemo(() => {
    const layout = { length_mm: panelLength, height_mm: panelHeight, unit, wythes: 1, bond: 'running' as const, openings: [] }
    const units = layoutWallUnits(layout).map((box) => toWorldBox(frame, box))
    const mortar = layoutMortar(layout).map((box) => toWorldBox(frame, box))
    const single = toWorldBox(frame, { x0: -unit.length_mm - 120, x1: -120, y0: 0, y1: unit.height_mm, z0: unit.depth_mm, z1: unit.depth_mm * 2 })
    return { unitBoxes: units, mortarBoxes: mortar, singleUnit: [single] }
  }, [frame, panelHeight, panelLength, unit])

  const flat = category === 'paver'
  const extent = Math.max(panelLength, panelHeight) / 1000
  return (
    <>
      <group rotation={flat ? [-Math.PI / 2, 0, 0] : [0, 0, 0]} position={flat ? [0, unit.depth_mm / 2000, 0] : [0, 0, 0]}>
        <InstancedBoxes boxes={unitBoxes} color={color} />
        <InstancedBoxes boxes={mortarBoxes} color={palette.mortar} variation={0} roughness={1} castShadow={false} />
      </group>
      {!flat && <InstancedBoxes boxes={singleUnit} color={color} variation={0} />}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[panelLength / 2000, -0.001, 0]} receiveShadow>
        <planeGeometry args={[extent * 4, extent * 4]} />
        <meshStandardMaterial color="#c9c6bf" roughness={1} />
      </mesh>
      <OrbitControls target={[panelLength / 2000, flat ? 0 : panelHeight / 2000, flat ? -panelHeight / 2000 : 0]} enablePan={false} makeDefault />
    </>
  )
}

/** Orbitable preview canvas; shows a hint instead while the size is incomplete. */
export default function UnitPreview3D({ unit, color, category, height = 280 }: UnitPreview3DProps) {
  if (!isUsable(unit)) {
    return <div className="flex items-center justify-center rounded-md border border-dashed border-neutral-400/50 text-sm opacity-60" style={{ height }}>Enter length, height and depth to see the unit</div>
  }
  const [unitsAlong, courses] = PANEL_SIZE[category]
  const panelLength = (unitsAlong + 0.5) * (unit.length_mm + unit.joint_mm) / 1000
  const panelHeight = courses * (unit.height_mm + unit.joint_mm) / 1000
  const extent = Math.max(panelLength, panelHeight)
  const cameraPosition: [number, number, number] = category === 'paver'
    ? [panelLength / 2 + extent * 0.3, extent * 1.1, extent * 0.9]
    : [panelLength / 2 - extent * 0.55, panelHeight * 0.75 + extent * 0.25, extent * 1.35]
  return (
    <div className="overflow-hidden rounded-md" style={{ height, background: 'linear-gradient(#dfe6ec, #f4f2ee)' }}>
      <Canvas shadows dpr={[1, 2]} camera={{ position: cameraPosition, fov: 40, near: 0.01, far: 100 }}>
        <hemisphereLight args={['#ffffff', '#b9b2a5', 0.9]} />
        <directionalLight position={[2, 4, 3]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />
        <PreviewScene unit={unit} color={color} category={category} />
      </Canvas>
    </div>
  )
}
