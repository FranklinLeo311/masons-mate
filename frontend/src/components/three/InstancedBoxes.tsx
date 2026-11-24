/**
 * Renders many boxes of one material as a single InstancedMesh (one draw call for thousands of bricks), with a
 * deterministic per-box colour variation so a wall reads as real brick rather than a flat colour.
 * Matrices are written only when the boxes change; `visibleCount` (e.g. the build-progress slider) just changes how
 * many of them are drawn. The mesh is allocated in capacity steps so a changing box count does not remount it
 * (remounting made the 3D view blink while editing).
 */
import type { ThreeEvent } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'
import { hashUnit } from './brickLayout'

/** One box in world units (metres): centre, size and rotation about the vertical axis. */
export interface BoxTransform { position: [number, number, number]; size: [number, number, number]; rotationY: number }

interface InstancedBoxesProps {
  boxes: BoxTransform[]
  color: string
  /** How many boxes (from the start of the list) to draw; default all. Lists are sorted bottom-up for the build slider. */
  visibleCount?: number
  /** 0 = every box the same colour, 0.3 = strong variation. */
  variation?: number
  roughness?: number
  /** Index of the first box, so the variation pattern differs between groups. */
  seed?: number
  castShadow?: boolean
  receiveShadow?: boolean
  /** Called with the clicked box index. */
  onPick?: (index: number) => void
}

const scratchMatrix = new THREE.Matrix4()
const scratchQuaternion = new THREE.Quaternion()
const scratchEuler = new THREE.Euler()
const scratchPosition = new THREE.Vector3()
const scratchScale = new THREE.Vector3()
const scratchColor = new THREE.Color()
const unitBox = new THREE.BoxGeometry(1, 1, 1)

/** Instance capacity for `count` boxes: the next power of two (at least 64), so small changes reuse the mesh. */
const capacityFor = (count: number) => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, count))))

/** Instanced mesh of unit boxes scaled and placed per entry. */
export default function InstancedBoxes({ boxes, color, visibleCount, variation = 0.14, roughness = 0.88, seed = 0, castShadow = true, receiveShadow = true, onPick }: InstancedBoxesProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const capacity = capacityFor(boxes.length)
  const shown = Math.max(0, Math.min(boxes.length, visibleCount ?? boxes.length))

  // Writes every instance's matrix and colour when the boxes, colour or mesh change (not on visibleCount).
  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    const base = new THREE.Color(color)
    const hadColors = !!mesh.instanceColor
    boxes.forEach((box, index) => {
      scratchEuler.set(0, box.rotationY, 0)
      scratchQuaternion.setFromEuler(scratchEuler)
      scratchPosition.set(...box.position)
      scratchScale.set(...box.size)
      scratchMatrix.compose(scratchPosition, scratchQuaternion, scratchScale)
      mesh.setMatrixAt(index, scratchMatrix)
      const shade = 1 + (hashUnit(index + seed) - 0.5) * 2 * variation
      scratchColor.copy(base).multiplyScalar(shade)
      mesh.setColorAt(index, scratchColor)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    // the shader must be rebuilt the first time per-instance colours appear
    if (!hadColors) (mesh.material as THREE.Material).needsUpdate = true
    mesh.computeBoundingSphere()
  }, [boxes, color, variation, seed, capacity])

  // Only the drawn count changes with the build slider.
  useLayoutEffect(() => { if (meshRef.current) meshRef.current.count = shown }, [shown, boxes, capacity])

  if (!boxes.length) return null
  /** Reports the clicked instance. */
  const handleClick = onPick ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); if (event.instanceId != null) onPick(event.instanceId) } : undefined
  return (
    <instancedMesh key={capacity} ref={meshRef} args={[unitBox, undefined, capacity]} castShadow={castShadow} receiveShadow={receiveShadow} onClick={handleClick}>
      <meshStandardMaterial roughness={roughness} metalness={0} />
    </instancedMesh>
  )
}
