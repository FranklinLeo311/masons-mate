/**
 * Plaster calculator: a wall (length x height, one or both faces) or a typed area, less openings; internal 12 mm,
 * external 20 mm or ceiling 6 mm (thicknesses and mixes from Settings > Plaster). Cement bags, P-sand and labour.
 */
import { InputNumber, Segmented, Select } from 'antd'
import { useMemo, useState } from 'react'
import { mortarLabel, useMortarTypes, useSetting } from '../../api/hooks'
import type { PlasterCalcOut } from '../../api/types'
import { Figure, FigureRow, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { areaFromDisplay, areaToDisplay, areaUnitLabel, formatNumber } from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

type Surface = 'internal' | 'external' | 'ceiling'
const DEFAULT_MIX: Record<Surface, string> = { internal: '1:6', external: '1:4', ceiling: '1:3' }

interface PlasterInputs {
  surface?: Surface; area_m2?: number; length_mm?: number; height_mm?: number; sides?: number; deductions_m2?: number
  thickness_mm?: number | null; mortar_type?: string | null
}

/** Plastering take-off. */
export default function PlasterCalculator({ initialInputs }: { initialInputs?: PlasterInputs }) {
  const units = useUnits()
  const mortarTypes = useMortarTypes()
  const [surface, setSurface] = useState<Surface>(initialInputs?.surface ?? 'internal')
  const [byArea, setByArea] = useState(!!initialInputs?.area_m2)
  const [areaM2, setAreaM2] = useState(initialInputs?.area_m2 ?? 100 * 0.09290304 * 10)
  const [lengthMm, setLengthMm] = useState<number | null>(initialInputs?.length_mm ?? 12192)
  const [heightMm, setHeightMm] = useState<number | null>(initialInputs?.height_mm ?? 3048)
  const [sides, setSides] = useState(initialInputs?.sides ?? 2)
  const [deductionsM2, setDeductionsM2] = useState(initialInputs?.deductions_m2 ?? 4 * 0.09290304 * 16)
  const [thicknessMm, setThicknessMm] = useState<number | null>(initialInputs?.thickness_mm ?? null)
  const [mix, setMix] = useState<string | null>(initialInputs?.mortar_type ?? null)
  const settingThickness = useSetting<number>(`plaster.${surface}_mm`, { internal: 12, external: 20, ceiling: 6 }[surface])

  const request = useMemo(() => ({
    surface, sides, deductions_m2: deductionsM2, mortar_type: mix ?? DEFAULT_MIX[surface],
    ...(byArea ? { area_m2: areaM2 } : { length_mm: lengthMm ?? 0, height_mm: heightMm ?? 0 }),
    ...(thicknessMm ? { thickness_mm: thicknessMm } : {}),
  }), [surface, sides, deductionsM2, mix, byArea, areaM2, lengthMm, heightMm, thicknessMm])
  const { data: result, isFetching, error } = useCalc<PlasterCalcOut>('plaster', request, byArea ? areaM2 > 0 : !!lengthMm && !!heightMm)

  const inputs = (
    <SectionCard title="Plastering">
      <Field label="Surface">
        <Segmented block value={surface} onChange={(value) => { setSurface(value as Surface); setMix(null); setThicknessMm(null) }}
                   options={[{ value: 'internal', label: 'Inside walls' }, { value: 'external', label: 'Outside walls' }, { value: 'ceiling', label: 'Ceiling' }]} />
      </Field>
      <Field label="Measure by">
        <Segmented value={byArea ? 'area' : 'wall'} onChange={(value) => setByArea(value === 'area')}
                   options={[{ value: 'wall', label: 'Wall size' }, { value: 'area', label: 'Total area' }]} />
      </Field>
      <FieldGrid>
        {byArea ? (
          <Field label={`Area (${areaUnitLabel(units.system)})`}>
            <InputNumber className="!w-full" min={0} value={Number(areaToDisplay(areaM2, units.system).toFixed(1))} onChange={(value) => setAreaM2(areaFromDisplay(Number(value ?? 0), units.system))} />
          </Field>
        ) : <>
          <Field label="Wall length (running)"><LengthInput value={lengthMm} onChange={setLengthMm} /></Field>
          <Field label={surface === 'ceiling' ? 'Width' : 'Height'}><LengthInput value={heightMm} onChange={setHeightMm} /></Field>
          {surface !== 'ceiling' && <Field label="Faces"><Select value={sides} onChange={setSides} options={[{ value: 1, label: 'One face' }, { value: 2, label: 'Both faces' }]} /></Field>}
        </>}
        <Field label={`Less doors & windows (${areaUnitLabel(units.system)})`}>
          <InputNumber className="!w-full" min={0} value={Number(areaToDisplay(deductionsM2, units.system).toFixed(1))} onChange={(value) => setDeductionsM2(areaFromDisplay(Number(value ?? 0), units.system))} />
        </Field>
      </FieldGrid>
      <FieldGroupTitle>Mix &amp; thickness</FieldGroupTitle>
      <FieldGrid>
        <Field label="Mix"><Select value={mix ?? DEFAULT_MIX[surface]} onChange={setMix} options={mortarTypes.map((mortar) => ({ value: mortar.code, label: mortarLabel(mortar.code) }))} /></Field>
        <Field label="Thickness" hint={`Usual: ${settingThickness} mm`}>
          <InputNumber className="!w-full" min={3} max={50} suffix="mm" value={thicknessMm ?? settingThickness} onChange={(value) => setThicknessMm(value == null ? null : Number(value))} />
        </Field>
      </FieldGrid>
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="plaster" inputs={request} items={result.estimate_items} suggestedTitle={`${surface[0].toUpperCase()}${surface.slice(1)} plaster ${result.thickness_mm} mm`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Area" value={units.area(result.area_m2)} note={`${result.thickness_mm} mm · ${result.mortar_type}`} />
            <Figure label="Cement" value={`${formatNumber(result.cement_bags)} bags`} note="50 kg" accent="chalk" />
            <Figure label="Sand (P-sand)" value={units.volume(result.sand_m3)} note={units.bulk(result.sand_m3).split('·')[1]?.trim()} accent="muted" />
          </FigureRow>
          <TakeoffTable rows={[
            { group: 'Mortar' },
            { label: 'Wet volume (with waste)', value: units.volume(result.wet_m3) },
            { label: 'Dry volume', value: units.volume(result.dry_m3) },
            { label: 'Cement', value: `${formatNumber(result.cement_bags)} bags`, note: units.volume(result.cement_m3) },
            { label: 'P-sand (plastering sand)', value: units.bulk(result.sand_m3) },
          ]} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
