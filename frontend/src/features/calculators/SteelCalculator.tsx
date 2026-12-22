/**
 * Steel (TMT) calculator: a small bar list (diameter, cut length, number of bars) -> weight per row by d² / 162, total
 * kg, 12 m bars to buy per diameter and binding wire. A quick weight-per-metre table is shown for reference.
 */
import { Button, Input, InputNumber, Select } from 'antd'
import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import type { SteelCalcOut, SteelRowIn } from '../../api/types'
import { AddIcon, DeleteIcon, Figure, FigureRow, IconButton, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { formatNumber } from '../../utils/units'
import { CalcNotes, CalcSheet, ResultActions, ResultsCard, TakeoffTable } from './CalcShared'
import { useCalc } from './useCalc'

const diameters = [6, 8, 10, 12, 16, 20, 25, 32]
/** A typical small-house bar list to start from. */
const starterRows: SteelRowIn[] = [
  { label: 'Column main bars', dia_mm: 12, length_mm: 3657.6, count: 32 },
  { label: 'Column rings', dia_mm: 8, length_mm: 914.4, count: 160 },
  { label: 'Roof slab bars', dia_mm: 10, length_mm: 4267.2, count: 120 },
]

/** Bar-list weight calculator. */
export default function SteelCalculator({ initialInputs }: { initialInputs?: { rows?: SteelRowIn[] } }) {
  const units = useUnits()
  const [rows, setRows] = useState<SteelRowIn[]>(initialInputs?.rows ?? starterRows)
  const valid = rows.filter((row) => row.dia_mm > 0 && row.length_mm > 0 && row.count > 0)
  const request = useMemo(() => ({ rows: valid }), [valid])
  const { data: result, isFetching, error } = useCalc<SteelCalcOut>('steel', request, valid.length > 0)

  /** Updates one field of one row. */
  const edit = (index: number, patch: Partial<SteelRowIn>) => setRows((all) => all.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))

  const inputs = (
    <SectionCard title="Bar list">
      <div className="flex flex-col gap-2">
        <div className="hidden grid-cols-[minmax(0,1.4fr)_90px_minmax(0,1fr)_80px_32px] gap-2 text-[12px] font-semibold opacity-60 sm:grid">
          <span>Member</span><span>Bar</span><span>Cut length</span><span>Nos</span><span />
        </div>
        <AnimatePresence initial={false}>
          {rows.map((row, index) => (
            <motion.div key={index} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                        className="grid grid-cols-[minmax(0,1.4fr)_90px_minmax(0,1fr)_80px_32px] items-center gap-2">
              <Input value={row.label} aria-label="Member" onChange={(event) => edit(index, { label: event.target.value })} />
              <Select value={row.dia_mm} aria-label="Bar diameter" onChange={(value) => edit(index, { dia_mm: value })} options={diameters.map((dia) => ({ value: dia, label: `${dia} mm` }))} />
              <LengthInput aria-label="Cut length" value={row.length_mm} onChange={(value) => edit(index, { length_mm: value ?? 0 })} />
              <InputNumber aria-label="Number of bars" min={1} value={row.count} onChange={(value) => edit(index, { count: Number(value ?? 1) })} />
              <IconButton tooltip="Remove row" icon={<DeleteIcon />} onClick={() => setRows((all) => all.filter((_, rowIndex) => rowIndex !== index))} />
            </motion.div>
          ))}
        </AnimatePresence>
        <div><Button size="small" icon={<AddIcon />} onClick={() => setRows((all) => [...all, { label: 'Bars', dia_mm: 10, length_mm: 3048, count: 10 }])}>Add row</Button></div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1 text-center text-xs sm:grid-cols-8">
        {diameters.map((dia) => (
          <div key={dia} className="rounded bg-black/[.04] px-1 py-1.5">
            <div className="font-semibold">{dia} mm</div>
            <div className="num opacity-60">{formatNumber(dia * dia / 162, 3)} kg/m</div>
          </div>
        ))}
      </div>
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Steel" loading={isFetching} error={error}
      actions={result && <ResultActions tool="steel" inputs={request} items={result.estimate_items} suggestedTitle="Steel bar list" />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Total steel" value={units.kg(result.total_kg)} note={`${formatNumber(result.total_kg / 1000, 2)} t`} />
            <Figure label="12 m bars" value={formatNumber(result.by_dia.reduce((sum, entry) => sum + entry.stock_bars, 0))} note="to buy" accent="chalk" />
            <Figure label="Binding wire" value={units.kg(result.binding_wire_kg)} accent="muted" />
          </FigureRow>
          <TakeoffTable rows={[
            { group: 'By member' },
            ...result.rows.map((row) => ({ label: `${row.label} · ${row.count} × ${units.length(row.length_mm)}`, value: units.kg(row.kg), note: `${row.dia_mm} mm` })),
            { group: 'To order' },
            ...result.by_dia.map((entry) => ({ label: `${entry.dia_mm} mm TMT`, value: units.kg(entry.kg), note: `${entry.stock_bars} bars of 12 m` })),
          ]} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
