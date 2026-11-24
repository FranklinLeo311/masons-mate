/**
 * Data hooks and writes of the Bricks & Prices screen: units (bricks, blocks, pavers, including inactive ones) and the
 * price book. Every write refreshes the catalog lists and /meta, which the calculators and designer read.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { getData, postData, putData } from '../../api/client'
import { queryKeys } from '../../api/hooks'
import type { Material, UnitType } from '../../api/types'

/** Body of POST/PUT /unit-types. */
export type UnitTypeIn = Omit<UnitType, 'id' | 'is_system' | 'code'> & { code?: string | null }
/** Body of POST/PUT /materials. */
export type MaterialIn = Omit<Material, 'id'>

/** All units including archived ones. */
export const useCatalogUnits = () => useQuery({ queryKey: [...queryKeys.unitTypes, 'all'], queryFn: () => getData<UnitType[]>('/unit-types', { include_inactive: true }) })

/** The whole price book including inactive items. */
export const useCatalogMaterials = () => useQuery({ queryKey: [...queryKeys.materials, 'all'], queryFn: () => getData<Material[]>('/materials', { include_inactive: true }) })

/** Returns save functions for units and materials that refresh every dependent query. */
export function useCatalogWrites() {
  const queryClient = useQueryClient()
  /** Refreshes catalog lists and the boot data. */
  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.unitTypes })
    queryClient.invalidateQueries({ queryKey: queryKeys.materials })
    queryClient.invalidateQueries({ queryKey: queryKeys.meta })
  }, [queryClient])
  /** Creates (no id) or updates a unit. */
  const saveUnit = useCallback(async (body: UnitTypeIn, id?: number) => {
    const saved = id ? await putData<UnitType>(`/unit-types/${id}`, body) : await postData<UnitType>('/unit-types', body)
    refresh()
    return saved
  }, [refresh])
  /** Creates (no id) or updates a price-book item. */
  const saveMaterial = useCallback(async (body: MaterialIn, id?: number) => {
    const saved = id ? await putData<Material>(`/materials/${id}`, body) : await postData<Material>('/materials', body)
    refresh()
    return saved
  }, [refresh])
  return { saveUnit, saveMaterial }
}

/** Material row without its id (the PUT body). */
export const materialBody = ({ id: _id, ...rest }: Material): MaterialIn => rest
