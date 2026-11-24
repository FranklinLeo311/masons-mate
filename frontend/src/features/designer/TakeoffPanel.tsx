/**
 * Live take-off of the design: headline figures (units by type, mortar, mason-days), a per-floor summary, the roof
 * (area, ridge, hips, eaves, covering — or the concrete of a flat roof), lintels / footing / slab totals, the coursing
 * and module warnings and the per-wall table grouped by floor; clicking a wall row selects that wall (and its floor).
 * With walls selected, a Selection card sums just those walls (units, face, mortar, mason-days) and can add only them
 * to an estimate — e.g. to price the front elevation on its own.
 */
import { Alert, Button, Spin, Tag } from 'antd'
import { memo } from 'react'
import { useMeta } from '../../api/hooks'
import type { DesignTakeoff, EstimateItem } from '../../api/types'
import { AddToEstimateIcon, DataTable, EmptyState, Figure, FigureRow, SecondaryText, useUnits } from '../../components/ui'
import { fmtNumber } from '../../utils/format'
import { selectionEstimateItems, selectionSummary } from './selectionQuantities'

interface TakeoffPanelProps {
  takeoff: DesignTakeoff | undefined
  loading: boolean
  error: unknown
  selectedWallId: string | null
  onSelectWall: (wallId: string) => void
  /** Walls currently selected on the plan (for the Selection card). */
  selectedWallIds: string[]
  /** Opens "Add to estimate" with just these lines. */
  onAddToEstimate: (items: EstimateItem[]) => void
}

type WallRow = DesignTakeoff['walls'][number]

/** Label/value pairs in two columns. */
function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
      {rows.map(([label, value]) => [<span key={`${label}-l`} className="opacity-70">{label}</span>, <span key={`${label}-v`} className="num text-right">{value}</span>])}
    </div>
  )
}

/** Take-off summary and per-wall breakdown. */
function TakeoffPanel({ takeoff, loading, error, selectedWallId, onSelectWall, selectedWallIds, onAddToEstimate }: TakeoffPanelProps) {
  const units = useUnits()
  const { data: meta } = useMeta()
  if (error && !takeoff) return <Alert type="error" showIcon title="Could not calculate the take-off. Check the API is running." />
  if (!takeoff) return loading ? <Spin className="m-6" /> : <EmptyState description="Draw walls to get a take-off." />
  const { totals } = takeoff
  const floors = takeoff.floors ?? []
  const roof = takeoff.roof ?? null
  const coveringName = roof ? meta?.materials.find((material) => material.code === roof.covering_code)?.name ?? roof.covering_code : ''
  const floorNames = [...new Set(takeoff.walls.map((wall) => wall.floor_name).filter(Boolean))]
  const grouped = floorNames.length > 1
  const floorOrder = (floorId: string) => floors.findIndex((floor) => floor.floor_id === floorId)
  const wallRows = grouped ? [...takeoff.walls].sort((first, second) => floorOrder(first.floor_id) - floorOrder(second.floor_id)) : takeoff.walls

  return (
    <div className="flex flex-col gap-4">
      {/* fixed-height status line, so the panel does not jump while the take-off refreshes */}
      <SecondaryText small className="h-4">{loading ? 'Updating…' : ' '}</SecondaryText>
      {selectedWallIds.length > 0 && (() => {
        const summary = selectionSummary(takeoff.walls, new Set(selectedWallIds), meta)
        if (!summary.wallCount) return null
        return (
          <div className="flex flex-col gap-2 rounded-md border-2 border-chalk/60 p-3">
            <div className="figure-label">Selection · {summary.wallCount} wall{summary.wallCount === 1 ? '' : 's'}</div>
            <Facts rows={[
              ...summary.unitsByCode.map((entry): [string, string] => [entry.unitName, `${fmtNumber(entry.units)} to order`]),
              ['Wall run', units.length(summary.lengthMm)], ['Net face', units.area(summary.netM2)],
              ['Mortar', units.volume(summary.mortarM3)], ['Mason-days', fmtNumber(summary.masonDays, 1)],
            ]} />
            <Button size="small" icon={<AddToEstimateIcon />} onClick={() => onAddToEstimate(selectionEstimateItems(summary, meta, `${summary.wallCount} selected walls`))}>
              Add selection to estimate
            </Button>
          </div>
        )
      })()}
      <FigureRow>
        {takeoff.units_by_type.map((unitType) => (
          <Figure key={unitType.unit_code} label={unitType.unit_name} value={fmtNumber(unitType.units_to_order)}
                  note={`${fmtNumber(unitType.units_before_waste)} + waste`} />
        ))}
        <Figure label="Mortar" value={units.volume(totals.mortar_m3)} note={`${fmtNumber(totals.premix_bags)} pre-mix bags`} accent="chalk" />
        <Figure label="Mason-days" value={fmtNumber(totals.mason_days, 1)} note={`${fmtNumber(totals.corner_count)} corners`} accent="muted" />
      </FigureRow>

      {floors.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="figure-label">Floors</div>
          <DataTable rowKey="floor_id" dataSource={floors} size="small"
            columns={[
              { title: 'Floor', dataIndex: 'name', width: 110, render: (name: string) => <span className="font-semibold">{name}</span> },
              { title: 'Level', dataIndex: 'elevation_mm', width: 80, render: (mm: number) => <span className="num">{units.length(mm)}</span> },
              { title: 'Units', dataIndex: 'units', width: 70, align: 'right', render: (count: number) => <span className="num">{fmtNumber(count)}</span> },
              { title: 'Slab', dataIndex: 'slab_m3', width: 80, align: 'right', render: (m3: number) => <span className="num">{m3 ? units.volume(m3) : '—'}</span> },
            ]} />
        </div>
      )}

      {roof && roof.type !== 'none' && (
        <div className="flex flex-col gap-1 rounded-md border border-neutral-400/30 p-3">
          <div className="figure-label">Roof · {roof.type === 'flat' ? 'flat concrete' : `${roof.type}, ${fmtNumber(roof.pitch_deg)}° pitch`}</div>
          {roof.type === 'flat'
            ? <Facts rows={[['Roof area', units.area(roof.plan_area_m2)], ['Slab concrete', units.volume(roof.flat_slab_m3)]]} />
            : <Facts rows={[
                ['Covering', coveringName], ['Roof surface', units.area(roof.surface_area_m2)], ['Plan area', units.area(roof.plan_area_m2)],
                ['Ridge', units.length(roof.ridge_m * 1000)], ['Hips', roof.hip_m ? units.length(roof.hip_m * 1000) : '—'],
                ['Eaves', units.length(roof.eaves_m * 1000)], ['Rakes', roof.rake_m ? units.length(roof.rake_m * 1000) : '—'],
              ]} />}
        </div>
      )}

      <Facts rows={[
        ['Wall run', units.length(totals.wall_length_m * 1000)],
        ['Net wall face', units.area(totals.net_m2)],
        ['Lintels', `${totals.lintel_count} · ${units.length(totals.lintel_m * 1000)}`],
        ['Veneer ties', fmtNumber(totals.ties)],
        ['Joint reinforcement', `${fmtNumber(totals.joint_reinf_pieces)} pcs`],
        ['Footing concrete', units.volume(totals.footing_m3)],
        ['Slabs', `${units.volume(totals.slab_m3)} · ${units.area(totals.floor_area_m2)}`],
      ]} />
      {takeoff.warnings.length > 0 && (
        <Alert type="warning" showIcon title={`${takeoff.warnings.length} things to check`}
               description={<ul className="m-0 pl-4">{takeoff.warnings.slice(0, 12).map((warning) => <li key={warning}>{warning}</li>)}</ul>} />
      )}
      <DataTable<WallRow> rowKey="wall_id" dataSource={wallRows} striped onRowClick={(row) => onSelectWall(row.wall_id)}
        rowClassName={(row) => (row.wall_id === selectedWallId ? '!bg-[var(--ant-color-primary-bg)]' : '')}
        columns={[
          { title: 'Wall', dataIndex: 'label', width: 70, render: (label: string, row) => <span className="font-semibold">{label || row.wall_id.toUpperCase()}</span> },
          ...(grouped ? [{ title: 'Floor', dataIndex: 'floor_name', width: 90 }] : []),
          { title: 'Length', dataIndex: 'length_mm', width: 90, render: (mm: number) => <span className="num">{units.length(mm)}</span> },
          { title: 'Units', dataIndex: 'units', width: 70, align: 'right' as const, render: (count: number) => <span className="num">{fmtNumber(count)}</span> },
          { title: 'Check', key: 'check', width: 120, render: (_: unknown, row: WallRow) => (row.warnings.length
            ? <Tag color="gold" className="!m-0" title={row.warnings.join('\n')}>{row.warnings.length} to check</Tag>
            : <Tag color="green" className="!m-0">On module</Tag>) },
        ]} />
    </div>
  )
}

export default memo(TakeoffPanel)
