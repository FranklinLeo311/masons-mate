/**
 * Shared React Query hooks and query keys. Feature screens add their own hooks next to the screen;
 * anything two features need lives here.
 */
import { useQuery } from '@tanstack/react-query'
import { getData } from './client'
import type { Lookup, Meta, UnitType } from './types'

/** Query keys used for cache invalidation across screens. */
export const queryKeys = {
  meta: ['meta'] as const,
  dashboard: ['dashboard'] as const,
  projects: ['projects'] as const,
  project: (publicId: string) => ['projects', publicId] as const,
  designs: ['designs'] as const,
  design: (publicId: string) => ['designs', publicId] as const,
  estimates: ['estimates'] as const,
  estimate: (publicId: string) => ['estimates', publicId] as const,
  unitTypes: ['unit-types'] as const,
  materials: ['materials'] as const,
  settings: ['settings'] as const,
  lookups: ['lookups'] as const,
  users: ['users'] as const,
}

/** Boot data: settings, pick lists, bricks/blocks/pavers, mortar types, price book. Cached for 5 minutes.
 *  `enabled` false skips the request (e.g. before sign-in). */
export const useMeta = (enabled = true) =>
  useQuery({ queryKey: queryKeys.meta, queryFn: () => getData<Meta>('/meta'), staleTime: 300_000, enabled })

/** Active pick-list entries of one lookup type. */
export function useLookups(lookupType: string): Lookup[] {
  const { data: meta } = useMeta()
  return meta?.lookups[lookupType] ?? []
}

/** Active units of one category (or all), in catalog order. */
export function useUnitTypes(category?: UnitType['category']): UnitType[] {
  const { data: meta } = useMeta()
  return (meta?.unit_types ?? []).filter((unitType) => !category || unitType.category === category)
}

/** A typed setting value from /meta (falls back to `fallback` until loaded). */
export function useSetting<T extends string | number | boolean>(key: string, fallback: T): T {
  const { data: meta } = useMeta()
  return (meta?.settings[key] as T | undefined) ?? fallback
}
