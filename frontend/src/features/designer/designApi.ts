/**
 * Data hooks of the home designer: design list / detail / templates, room presets, the job picker list, and the live take-off
 * (debounced POST /designs/takeoff that keeps the last result on screen while the next one runs).
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { getData, postData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { Design, DesignDetail, DesignRow, DesignTakeoff, DesignTemplate, Paged, ProjectRow, RoomPreset } from '../../api/types'

/** How long the plan must stay unchanged before the take-off is recalculated. */
const TAKEOFF_DEBOUNCE_MS = 400

/** Designs, optionally filtered by job and search text. */
export const useDesigns = (projectId?: string, search?: string) => useQuery({
  queryKey: [...queryKeys.designs, 'list', projectId ?? '', search ?? ''],
  queryFn: () => getData<DesignRow[]>('/designs', { project_id: projectId || undefined, search: search || undefined }),
})

/** One design with its plan. */
export const useDesign = (publicId: string | undefined) => useQuery({
  queryKey: queryKeys.design(publicId ?? ''), queryFn: () => getData<DesignDetail>(`/designs/${publicId}`), enabled: !!publicId,
})

/** Starter templates for "New design". */
export const useDesignTemplates = (enabled = true) => useQuery({
  queryKey: [...queryKeys.designs, 'templates'], queryFn: () => getData<DesignTemplate[]>('/design-templates'), enabled, staleTime: 300_000,
})

/** Ready-made rooms (bedroom, washroom...) for the Rooms tool. */
export const useRoomPresets = (enabled = true) => useQuery({
  queryKey: [...queryKeys.designs, 'room-presets'], queryFn: () => getData<RoomPreset[]>('/room-presets'), enabled, staleTime: 300_000,
})

/** Jobs for the job pickers (first 100, most recently updated). */
export const useProjectOptions = () => useQuery({
  queryKey: [...queryKeys.projects, 'options'],
  queryFn: () => getData<Paged<ProjectRow>>('/projects', { page_size: 100 }),
  select: (page) => page.items.map((project) => ({ value: project.public_id, label: project.client_name ? `${project.name} · ${project.client_name}` : project.name })),
  staleTime: 60_000,
})

/** Value that only changes once `value` has stayed the same for `delayMs`. */
function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => { const timer = setTimeout(() => setSettled(value), delayMs); return () => clearTimeout(timer) }, [value, delayMs])
  return settled
}

/** Live take-off of the design being edited. */
export function useDesignTakeoff(design: Design | undefined) {
  const settled = useDebounced(design, TAKEOFF_DEBOUNCE_MS)
  // serialised only when the settled design changes (it is part of the cache key)
  const body = useMemo(() => (settled ? JSON.stringify(settled) : ''), [settled])
  return useQuery({
    queryKey: [...queryKeys.designs, 'takeoff', body],
    queryFn: () => postData<DesignTakeoff>('/designs/takeoff', { design: settled }),
    enabled: !!settled && settled.walls.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}
