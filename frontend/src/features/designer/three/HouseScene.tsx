/**
 * The 3D house: one InstancedMesh per brick/block type (every unit of every wall on every floor), mortar cores,
 * lintels, doors, glass, sills, a slab under each floor, the roof (gable / hip / shed / flat), ground and lights.
 * The build-progress value only changes how many (bottom-up sorted) units are drawn, so moving the slider is cheap;
 * the brick layout is rebuilt only when the design itself changes. Switches to solid walls for very large designs,
 * highlights and picks walls.
 */
import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { memo, useMemo } from 'react'
import * as THREE from 'three'
import type { Design, DesignRoof, UnitType } from '../../../api/types'
import InstancedBoxes, { type BoxTransform } from '../../../components/three/InstancedBoxes'
import { toWorldBox } from '../../../components/three/wallFrame'
import { palette } from '../../../utils/colors'
import { buildHouse, clipToHeight, countBelow, type RoofBase, type WallPart } from './buildHouse'
import { buildRoof, roofColor } from './roofGeometry'

/** Above this many units the walls are drawn solid unless the user forces brick detail. */
export const AUTO_SOLID_UNIT_LIMIT = 60_000
const MM_TO_M = 0.001

export interface HouseSceneProps {
  design: Design
  unitTypes: UnitType[]
  /** 0..1 share of the house height that is built (bottom-up across all floors). */
  progress: number
  solid: boolean
  dark: boolean
  slabThicknessMm: number
  selectedWallId: string | null
  onSelectWall: (wallId: string) => void
}

/** Parts of one kind turned into world boxes, limited to what is built below the cutoff. */
function partsToBoxes(parts: WallPart[], cutoff: number): BoxTransform[] {
  return parts.flatMap((part) => { const clipped = clipToHeight(part.box, cutoff, part.frame.baseY); return clipped ? [toWorldBox(part.frame, clipped)] : [] })
}

/** Triangle soup as a lit mesh. */
function TriangleMesh({ positions, color, roughness = 0.8 }: { positions: number[]; color: string; roughness?: number }) {
  const geometry = useMemo(() => {
    const triangles = new THREE.BufferGeometry()
    triangles.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    triangles.computeVertexNormals()
    return triangles
  }, [positions])
  if (!positions.length) return null
  return <mesh geometry={geometry} castShadow receiveShadow><meshStandardMaterial color={color} roughness={roughness} side={THREE.DoubleSide} /></mesh>
}

/** The roof over the top floor: covering, brick end walls, fascia, or a flat slab with parapet. */
const Roof = memo(function Roof({ roof, base }: { roof: DesignRoof; base: RoofBase }) {
  const geometry = useMemo(() => buildRoof(roof, base), [roof, base])
  return (
    <>
      <TriangleMesh positions={geometry.cover} color={roofColor(roof.covering_code, roof.type)} />
      <TriangleMesh positions={geometry.ends} color={base.wallColor} roughness={0.9} />
      <InstancedBoxes boxes={geometry.boards} color="#ece8df" variation={0} roughness={0.6} />
      <InstancedBoxes boxes={geometry.concrete} color="#b9b6ae" variation={0} roughness={0.95} />
      <InstancedBoxes boxes={geometry.parapets} color={base.wallColor} variation={0.04} />
    </>
  )
})

/** Everything inside the canvas. */
function HouseContents({ design, unitTypes, progress, solid, slabThicknessMm, selectedWallId, onSelectWall, dark }: HouseSceneProps) {
  // the expensive part: rebuilt only when the design, catalog or slab thickness change
  const house = useMemo(() => buildHouse(design, unitTypes, slabThicknessMm), [design, unitTypes, slabThicknessMm])
  const cutoff = Math.max(0.001, progress) * house.maxHeight + 0.5

  const solidGroups = useMemo(() => {
    if (!solid) return []
    const groups = new Map<string, { color: string; boxes: BoxTransform[]; wallIds: string[] }>()
    for (const build of house.walls) {
      const group = groups.get(build.unitCode) ?? { color: build.color, boxes: [], wallIds: [] }
      for (const band of build.mortar) {
        const clipped = clipToHeight({ ...band, z0: -build.thickness / 2, z1: build.thickness / 2 }, cutoff, build.baseMm)
        if (clipped) { group.boxes.push(toWorldBox(build.frame, clipped)); group.wallIds.push(build.wall.id) }
      }
      groups.set(build.unitCode, group)
    }
    return [...groups.entries()]
  }, [house, cutoff, solid])

  const mortarBoxes = useMemo(() => (solid ? [] : house.walls.flatMap((build) => build.mortar.flatMap((band) => {
    const clipped = clipToHeight(band, cutoff, build.baseMm); return clipped ? [toWorldBox(build.frame, clipped)] : []
  }))), [house, cutoff, solid])
  const lintelBoxes = useMemo(() => partsToBoxes(house.lintels, cutoff), [house, cutoff])
  const doorBoxes = useMemo(() => partsToBoxes(house.doors, cutoff), [house, cutoff])
  const glassBoxes = useMemo(() => partsToBoxes(house.glass, cutoff), [house, cutoff])
  const sillBoxes = useMemo(() => partsToBoxes(house.sills, cutoff), [house, cutoff])

  const selectedBuild = house.walls.find((build) => build.wall.id === selectedWallId)
  const highlight = selectedBuild ? toWorldBox(selectedBuild.frame, { x0: selectedBuild.startX - 20, x1: selectedBuild.endX + 20, y0: -10, y1: selectedBuild.wall.height_mm + 20, z0: -selectedBuild.thickness / 2 - 25, z1: selectedBuild.thickness / 2 + 25 }) : null

  const { bounds } = house
  const centerX = ((bounds.minX + bounds.maxX) / 2) * MM_TO_M, centerZ = ((bounds.minY + bounds.maxY) / 2) * MM_TO_M
  const extent = Math.max(4, (bounds.maxX - bounds.minX) * MM_TO_M, (bounds.maxY - bounds.minY) * MM_TO_M, house.maxHeight * MM_TO_M)
  const groundY = -slabThicknessMm * MM_TO_M - 0.002
  // stable target: a new array every render would make OrbitControls snap back after the user pans
  const target = useMemo<[number, number, number]>(() => [centerX, house.maxHeight * MM_TO_M * 0.35, centerZ], [centerX, centerZ, house.maxHeight])

  return (
    <>
      <color attach="background" args={[dark ? '#161b21' : '#dbe5ec']} />
      <fog attach="fog" args={[dark ? '#161b21' : '#dbe5ec', extent * 3, extent * 8]} />
      <hemisphereLight args={[dark ? '#9fb0c4' : '#ffffff', dark ? '#2a2420' : '#b5ab98', dark ? 0.55 : 0.85]} />
      <directionalLight position={[centerX + extent * 0.8, extent * 1.4, centerZ + extent * 0.6]} intensity={dark ? 1.1 : 1.8} castShadow
                        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}
                        shadow-camera-left={-extent} shadow-camera-right={extent} shadow-camera-top={extent} shadow-camera-bottom={-extent}
                        shadow-camera-near={0.5} shadow-camera-far={extent * 5}>
        <object3D attach="target" position={[centerX, 0, centerZ]} />
      </directionalLight>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[centerX, groundY, centerZ]} receiveShadow>
        <planeGeometry args={[extent * 12, extent * 12]} />
        <meshStandardMaterial color={dark ? '#2a302b' : '#c8cfbd'} roughness={1} />
      </mesh>
      {house.slabs.filter((slab) => slab.bottomMm < cutoff).map((slab) => (
        <mesh key={`${slab.bottomMm}-${slab.minX}`} position={[((slab.minX + slab.maxX) / 2) * MM_TO_M, ((slab.bottomMm + slab.topMm) / 2) * MM_TO_M, ((slab.minY + slab.maxY) / 2) * MM_TO_M]} receiveShadow castShadow>
          <boxGeometry args={[(slab.maxX - slab.minX) * MM_TO_M, (slab.topMm - slab.bottomMm) * MM_TO_M, (slab.maxY - slab.minY) * MM_TO_M]} />
          <meshStandardMaterial color="#b7b5ae" roughness={0.95} />
        </mesh>
      ))}
      {solid
        ? solidGroups.map(([unitCode, group], groupIndex) => (
          <InstancedBoxes key={`${unitCode}-solid`} boxes={group.boxes} color={group.color} seed={groupIndex * 7919} variation={0.02}
                          onPick={(index) => onSelectWall(group.wallIds[index])} />
        ))
        : house.unitGroups.map((group, groupIndex) => (
          <InstancedBoxes key={`${group.unitCode}-bricks`} boxes={group.boxes} visibleCount={countBelow(group.bottoms, cutoff)} color={group.color}
                          seed={groupIndex * 7919} variation={0.14} onPick={(index) => onSelectWall(group.wallIds[index])} />
        ))}
      <InstancedBoxes boxes={mortarBoxes} color={palette.mortar} variation={0} roughness={1} castShadow={false} />
      <InstancedBoxes boxes={lintelBoxes} color="#5d6266" variation={0} roughness={0.6} />
      <InstancedBoxes boxes={sillBoxes} color="#cfc9bb" variation={0} />
      <InstancedBoxes boxes={doorBoxes} color="#7a5230" variation={0.05} roughness={0.7} />
      {glassBoxes.map((box, index) => (
        <mesh key={index} position={box.position} rotation={[0, box.rotationY, 0]} scale={box.size}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#9ec9e8" transparent opacity={0.4} roughness={0.05} metalness={0.2} />
        </mesh>
      ))}
      {highlight && (
        <mesh position={highlight.position} rotation={[0, highlight.rotationY, 0]} scale={highlight.size} raycast={() => null}>
          <boxGeometry args={[1, 1, 1]} />
          <meshBasicMaterial color={palette.chalk} transparent opacity={0.16} depthWrite={false} />
        </mesh>
      )}
      {house.roofBase && progress >= 0.999 && <Roof roof={design.roof} base={house.roofBase} />}
      <OrbitControls target={target} maxPolarAngle={Math.PI / 2 - 0.03} makeDefault />
    </>
  )
}

/** Canvas with a camera placed (once) to see the whole design. */
function HouseScene(props: HouseSceneProps) {
  // camera placement only matters on first render, later edits must not move the user's view
  const camera = useMemo(() => {
    const walls = props.design.walls
    const bounds = walls.length ? walls.reduce((box, wall) => ({
      minX: Math.min(box.minX, wall.x1, wall.x2), minY: Math.min(box.minY, wall.y1, wall.y2), maxX: Math.max(box.maxX, wall.x1, wall.x2), maxY: Math.max(box.maxY, wall.y1, wall.y2),
    }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }) : { minX: 0, minY: 0, maxX: 6000, maxY: 4000 }
    const totalHeight = props.design.floors.reduce((sum, floor) => sum + floor.height_mm + floor.slab_mm, 0) * MM_TO_M
    const centerX = ((bounds.minX + bounds.maxX) / 2) * MM_TO_M, centerZ = ((bounds.minY + bounds.maxY) / 2) * MM_TO_M
    const extent = Math.max(4, (bounds.maxX - bounds.minX) * MM_TO_M, (bounds.maxY - bounds.minY) * MM_TO_M, totalHeight)
    return { position: [centerX + extent * 0.75, extent * 0.7 + totalHeight * 0.4, centerZ + extent * 1.05] as [number, number, number], fov: 45, near: 0.05, far: extent * 20 }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    // preserveDrawingBuffer lets the print sheet take a snapshot of the canvas
    <Canvas shadows dpr={[1, 2]} camera={camera} gl={{ preserveDrawingBuffer: true }}>
      <HouseContents {...props} />
    </Canvas>
  )
}

export default memo(HouseScene)
