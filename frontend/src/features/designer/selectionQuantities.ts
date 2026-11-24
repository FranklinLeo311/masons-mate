/**
 * Quantities and estimate lines for just the selected walls (e.g. price only the front elevation): sums the live
 * take-off rows of those walls and prices units, pre-mix mortar and mason-days from the catalog and price book in /meta.
 */
import type { DesignTakeoff, EstimateItem, Meta } from '../../api/types'

type WallRow = DesignTakeoff['walls'][number]

export interface SelectionSummary {
  wallCount: number
  units: number
  unitsByCode: { unitCode: string; unitName: string; units: number }[]
  netM2: number
  lengthMm: number
  mortarM3: number
  masonDays: number
}

/** Mason productivity (units per day) for a catalog unit code. */
function unitsPerDay(meta: Meta | undefined, unitCode: string, category: string): number {
  const unitType = meta?.unit_types.find((unit) => unit.code === unitCode)
  if (unitType?.units_per_day) return unitType.units_per_day
  const setting = Number(meta?.settings[category === 'block' ? 'labor.block_per_day' : 'labor.brick_per_day'])
  return setting > 0 ? setting : category === 'block' ? 150 : 500
}

/** Totals of the take-off rows of the selected walls. */
export function selectionSummary(rows: WallRow[], selectedWallIds: Set<string>, meta: Meta | undefined): SelectionSummary {
  const selected = rows.filter((row) => selectedWallIds.has(row.wall_id))
  const byCode = new Map<string, { unitName: string; units: number }>()
  for (const row of selected) {
    const entry = byCode.get(row.unit_code) ?? { unitName: row.unit_name, units: 0 }
    entry.units += row.units
    byCode.set(row.unit_code, entry)
  }
  return {
    wallCount: selected.length,
    units: selected.reduce((sum, row) => sum + row.units, 0),
    unitsByCode: [...byCode.entries()].map(([unitCode, entry]) => ({ unitCode, ...entry })),
    netM2: selected.reduce((sum, row) => sum + row.net_m2, 0),
    lengthMm: selected.reduce((sum, row) => sum + row.length_mm, 0),
    mortarM3: selected.reduce((sum, row) => sum + row.mortar_m3, 0),
    masonDays: selected.reduce((sum, row) => sum + row.units / unitsPerDay(meta, row.unit_code, row.category), 0),
  }
}

/** Estimate lines for the selected walls: units at catalog price, pre-mix mortar bags and mason-days. */
export function selectionEstimateItems(summary: SelectionSummary, meta: Meta | undefined, label: string): EstimateItem[] {
  const items: EstimateItem[] = summary.unitsByCode.map((entry) => {
    const unitType = meta?.unit_types.find((unit) => unit.code === entry.unitCode)
    return { item_code: entry.unitCode, description: `${entry.unitName} · ${label}`, quantity: entry.units, unit_code: 'ea', unit_price: unitType?.price_each ?? 0, source: 'design' }
  })
  const premix = meta?.materials.find((material) => material.code === 'premix_mortar')
  const density = Number(meta?.settings['density.mortar_kg_m3']) || 2000
  if (premix && summary.mortarM3 > 0) {
    const bagYield = (premix.bag_kg ?? 36.29) / density
    items.push({ item_code: premix.code, description: `${premix.name} · ${label}`, quantity: Math.ceil(summary.mortarM3 / bagYield - 1e-9), unit_code: premix.unit_code, unit_price: premix.price, source: 'design' })
  }
  const labor = meta?.materials.find((material) => material.code === 'mason_day')
  if (labor && summary.masonDays > 0) {
    items.push({ item_code: labor.code, description: `${labor.name} · ${label}`, quantity: Math.round(summary.masonDays * 10) / 10, unit_code: labor.unit_code, unit_price: labor.price, source: 'design' })
  }
  return items
}
