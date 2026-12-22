/**
 * Bricks, blocks and pavers: one table per category with a to-scale face swatch, size, price and productivity;
 * add your own size, edit, or copy a built-in unit as the starting point for a custom one.
 */
import { Button, Segmented, Tag } from 'antd'
import { useMemo, useState } from 'react'
import { useSetting } from '../../api/hooks'
import type { UnitCategory, UnitType } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { AddIcon, CopyIcon, DataTable, EditIcon, IconButton, SectionCard, useUnits } from '../../components/ui'
import { fmtMoney } from '../../utils/format'
import { useCatalogUnits } from './catalogApi'
import UnitFace from './UnitFace'
import UnitFormModal from './UnitFormModal'

const CATEGORY_TITLES: Record<UnitCategory, string> = { brick: 'Bricks', block: 'Blocks', paver: 'Pavers & slabs' }

/** Units tab of the catalog. */
export default function UnitsTab() {
  const units = useUnits()
  const { can } = useAuth()
  const canWrite = can('catalog:write')
  const currency = String(useSetting('estimate.currency', '$'))
  const { data: unitTypes, isLoading } = useCatalogUnits()
  const [filter, setFilter] = useState<'all' | UnitCategory>('all')
  const homeRegion = String(useSetting('region.catalog_region', 'India'))
  const [regionFilter, setRegionFilter] = useState<'home' | 'all'>('home')
  const inRegion = (unit: UnitType) => regionFilter === 'all' || homeRegion === 'All' || !unit.is_system || unit.region === homeRegion
  const [editing, setEditing] = useState<Partial<UnitType> | undefined>()
  const [formOpen, setFormOpen] = useState(false)

  /** Opens the form for a unit (or a new one). */
  const openForm = (unit?: Partial<UnitType>) => { setEditing(unit); setFormOpen(true) }

  const columns = useMemo(() => [
    { title: '', key: 'face', width: 64, render: (_: unknown, unit: UnitType) => <UnitFace lengthMm={unit.length_mm} heightMm={unit.height_mm} jointMm={unit.joint_mm} color={unit.color_hex} /> },
    { title: 'Name', dataIndex: 'name', render: (name: string, unit: UnitType) => (
      <div className="flex flex-wrap items-center gap-1">
        <span className={`font-semibold ${unit.is_active ? '' : 'line-through opacity-50'}`}>{name}</span>
        {unit.region && <Tag className="!m-0">{unit.region}</Tag>}
        {!unit.is_system && <Tag color="blue" className="!m-0">Custom</Tag>}
        {!unit.is_active && <Tag className="!m-0">Archived</Tag>}
      </div>
    ) },
    { title: 'Size (L × H × D)', key: 'size', width: 230, render: (_: unknown, unit: UnitType) => (
      <span className="num text-xs">{units.length(unit.length_mm, 'short')} × {units.length(unit.height_mm, 'short')} × {units.length(unit.depth_mm, 'short')}</span>
    ) },
    { title: 'Joint', dataIndex: 'joint_mm', width: 80, render: (mm: number) => <span className="num text-xs">{units.length(mm, 'short')}</span> },
    { title: 'Price', dataIndex: 'price_each', width: 90, align: 'right' as const, render: (price: number) => <span className="num">{fmtMoney(price, currency)}</span> },
    { title: 'Per day', dataIndex: 'units_per_day', width: 80, align: 'right' as const, render: (count: number | null) => <span className="num">{count ?? 'default'}</span> },
    ...(canWrite ? [{
      title: '', key: 'actions', width: 80, render: (_: unknown, unit: UnitType) => (
        <span className="flex gap-1">
          <IconButton tooltip="Edit" type="text" icon={<EditIcon />} onClick={() => openForm(unit)} />
          <IconButton tooltip="Copy as a custom unit" type="text" icon={<CopyIcon />}
                      onClick={() => openForm({ ...unit, id: undefined, code: undefined, is_system: false, name: `${unit.name} (custom)`, region: 'Custom' })} />
        </span>
      ),
    }] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [units.system, canWrite, currency])

  const categories = (filter === 'all' ? ['brick', 'block', 'paver'] : [filter]) as UnitCategory[]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={filter} onChange={(value) => setFilter(value as typeof filter)}
                   options={[{ value: 'all', label: 'All' }, { value: 'brick', label: 'Bricks' }, { value: 'block', label: 'Blocks' }, { value: 'paver', label: 'Pavers' }]} />
        {homeRegion !== 'All' && <Segmented value={regionFilter} onChange={(value) => setRegionFilter(value as typeof regionFilter)}
                                              options={[{ value: 'home', label: `${homeRegion} & mine` }, { value: 'all', label: 'All regions' }]} />}
        {canWrite && <Button type="primary" icon={<AddIcon />} className="ml-auto" onClick={() => openForm()}>Add your own size</Button>}
      </div>
      {categories.map((category) => (
        <SectionCard key={category} title={CATEGORY_TITLES[category]}>
          <DataTable<UnitType> rowKey="id" loading={isLoading} striped columns={columns}
                               dataSource={(unitTypes ?? []).filter((unit) => unit.category === category && inRegion(unit))}
                               onRowClick={canWrite ? (unit) => openForm(unit) : undefined} />
        </SectionCard>
      ))}
      {formOpen && <UnitFormModal open={formOpen} unit={editing} onClose={() => setFormOpen(false)} />}
    </div>
  )
}
