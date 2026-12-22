/**
 * Paint calculator: a room (four walls + optional ceiling) or a typed area, less doors and windows. Litres of emulsion
 * for the coats, primer and wall putty (coverages from Settings > Finishing).
 */
import { Checkbox, InputNumber, Segmented } from 'antd'
import { useMemo, useState } from 'react'
import type { PaintCalcOut } from '../../api/types'
import { Figure, FigureRow, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { areaFromDisplay, areaToDisplay, areaUnitLabel, formatNumber } from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

interface PaintInputs { length_mm?: number; width_mm?: number; height_mm?: number; include_ceiling?: boolean; area_m2?: number; deductions_m2?: number; coats?: number; primer?: boolean; putty?: boolean }

/** Painting take-off. */
export default function PaintCalculator({ initialInputs }: { initialInputs?: PaintInputs }) {
  const units = useUnits()
  const [byArea, setByArea] = useState(!!initialInputs?.area_m2)
  const [lengthMm, setLengthMm] = useState<number | null>(initialInputs?.length_mm ?? 3657.6)
  const [widthMm, setWidthMm] = useState<number | null>(initialInputs?.width_mm ?? 3048)
  const [heightMm, setHeightMm] = useState<number | null>(initialInputs?.height_mm ?? 3048)
  const [ceiling, setCeiling] = useState(initialInputs?.include_ceiling ?? true)
  const [areaM2, setAreaM2] = useState(initialInputs?.area_m2 ?? 2000 * 0.09290304)
  const [deductionsM2, setDeductionsM2] = useState(initialInputs?.deductions_m2 ?? 40 * 0.09290304)
  const [coats, setCoats] = useState(initialInputs?.coats ?? 2)
  const [primer, setPrimer] = useState(initialInputs?.primer ?? true)
  const [putty, setPutty] = useState(initialInputs?.putty ?? true)

  const request = useMemo(() => ({
    coats, primer, putty, deductions_m2: deductionsM2,
    ...(byArea ? { area_m2: areaM2 } : { length_mm: lengthMm ?? 0, width_mm: widthMm ?? 0, height_mm: heightMm ?? 0, include_ceiling: ceiling }),
  }), [coats, primer, putty, deductionsM2, byArea, areaM2, lengthMm, widthMm, heightMm, ceiling])
  const { data: result, isFetching, error } = useCalc<PaintCalcOut>('paint', request, byArea ? areaM2 > 0 : !!lengthMm && !!widthMm && !!heightMm)

  const inputs = (
    <SectionCard title="Painting">
      <Field label="Measure by"><Segmented value={byArea ? 'area' : 'room'} onChange={(value) => setByArea(value === 'area')} options={[{ value: 'room', label: 'Room' }, { value: 'area', label: 'Total area' }]} /></Field>
      <FieldGrid>
        {byArea ? (
          <Field label={`Area to paint (${areaUnitLabel(units.system)})`}>
            <InputNumber className="!w-full" min={0} value={Number(areaToDisplay(areaM2, units.system).toFixed(1))} onChange={(value) => setAreaM2(areaFromDisplay(Number(value ?? 0), units.system))} />
          </Field>
        ) : <>
          <Field label="Room length"><LengthInput value={lengthMm} onChange={setLengthMm} /></Field>
          <Field label="Room width"><LengthInput value={widthMm} onChange={setWidthMm} /></Field>
          <Field label="Wall height"><LengthInput value={heightMm} onChange={setHeightMm} /></Field>
        </>}
        <Field label={`Less doors & windows (${areaUnitLabel(units.system)})`}>
          <InputNumber className="!w-full" min={0} value={Number(areaToDisplay(deductionsM2, units.system).toFixed(1))} onChange={(value) => setDeductionsM2(areaFromDisplay(Number(value ?? 0), units.system))} />
        </Field>
      </FieldGrid>
      <FieldGroupTitle>System</FieldGroupTitle>
      <FieldGrid>
        <Field label="Finish coats"><Segmented block value={coats} onChange={(value) => setCoats(Number(value))} options={[1, 2, 3].map((count) => ({ value: count, label: String(count) }))} /></Field>
      </FieldGrid>
      <div className="flex flex-wrap gap-4">
        {!byArea && <Checkbox checked={ceiling} onChange={(event) => setCeiling(event.target.checked)}>Paint the ceiling</Checkbox>}
        <Checkbox checked={primer} onChange={(event) => setPrimer(event.target.checked)}>Primer coat</Checkbox>
        <Checkbox checked={putty} onChange={(event) => setPutty(event.target.checked)}>Wall putty (2 coats)</Checkbox>
      </div>
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="paint" inputs={request} items={result.estimate_items} suggestedTitle={`Painting ${units.area(result.area_m2)}`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Paint" value={`${formatNumber(result.paint_l, 1)} L`} note={`${result.coats} coats`} />
            {result.primer_l > 0 && <Figure label="Primer" value={`${formatNumber(result.primer_l, 1)} L`} accent="chalk" />}
            {result.putty_kg > 0 && <Figure label="Putty" value={`${formatNumber(result.putty_kg)} kg`} accent="muted" />}
          </FigureRow>
          <TakeoffTable rows={[{ group: 'Area' }, { label: 'Area to paint', value: units.area(result.area_m2) }]} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
