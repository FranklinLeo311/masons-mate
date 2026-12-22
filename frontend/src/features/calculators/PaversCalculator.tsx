/**
 * Pavers & patio calculator: area (rectangle, circle or known area), paver size and laying pattern, base and bedding;
 * pavers with pattern waste, compacted base, bedding sand, fabric, edging and joint-sand bags out.
 */
import { InputNumber, Select } from 'antd'
import { useMemo, useState } from 'react'
import { useLookups, usePractice, useUnitTypes } from '../../api/hooks'
import type { PaversCalcIn, PaversCalcOut } from '../../api/types'
import { Figure, FigureRow, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { areaFromDisplay, areaToDisplay, areaUnitLabel, formatNumber } from '../../utils/units'
import { CalcNotes, CalcSheet, CUSTOM_UNIT, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable, UnitPresetSelect } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

/** Traffic levels and the compacted base depth each needs (mm). */
const trafficOptions = [
  { value: 101.6, label: 'Patio / walkway' }, { value: 152.4, label: 'Heavy foot / hot tub pad' }, { value: 203.2, label: 'Driveway' },
]

/** Paver take-off calculator. */
export default function PaversCalculator({ initialInputs }: { initialInputs?: Partial<PaversCalcIn> }) {
  const units = useUnits()
  const paverTypes = useUnitTypes('paver')
  const patterns = useLookups('paver_pattern')
  const india = usePractice() === 'india'
  const [shape, setShape] = useState<PaversCalcIn['shape']>(initialInputs?.shape ?? 'rect')
  const [lengthMm, setLengthMm] = useState<number | null>(initialInputs?.length_mm ?? 4876.8)
  const [widthMm, setWidthMm] = useState<number | null>(initialInputs?.width_mm ?? 3657.6)
  const [diameterMm, setDiameterMm] = useState<number | null>(initialInputs?.diameter_mm ?? 4267.2)
  const [areaM2, setAreaM2] = useState(initialInputs?.area_m2 ?? 27.87)
  const [perimeterMm, setPerimeterMm] = useState<number | null>(initialInputs?.perimeter_mm ?? 21336)
  const [unitCode, setUnitCode] = useState(initialInputs?.unit_code ?? (initialInputs?.paver_length_mm ? CUSTOM_UNIT : india && paverTypes.some((paver) => paver.code === 'tn-paver-zig') ? 'tn-paver-zig' : 'paver-holland'))
  const [customSize, setCustomSize] = useState({ paver_length_mm: initialInputs?.paver_length_mm ?? 198, paver_width_mm: initialInputs?.paver_width_mm ?? 98 })
  const [patternCode, setPatternCode] = useState(initialInputs?.pattern_code ?? (india ? 'running' : 'herring45'))
  const [baseMm, setBaseMm] = useState<number | null>(initialInputs?.base_mm ?? 101.6)
  const [sandMm, setSandMm] = useState<number | null>(initialInputs?.sand_mm ?? (india ? 50 : 25.4))

  const preset = unitCode === CUSTOM_UNIT ? undefined : paverTypes.find((paver) => paver.code === unitCode)
  const size = preset ? { paver_length_mm: preset.length_mm, paver_width_mm: preset.height_mm } : customSize

  /** Typing a paver size switches to "Custom size". */
  const editSize = (field: keyof typeof customSize, value: number | null) => {
    if (value == null) return
    setCustomSize({ ...size, [field]: value }); setUnitCode(CUSTOM_UNIT)
  }

  const request = useMemo<PaversCalcIn>(() => ({
    shape,
    ...(shape === 'rect' ? { length_mm: lengthMm ?? 0, width_mm: widthMm ?? 0 } : {}),
    ...(shape === 'circle' ? { diameter_mm: diameterMm ?? 0 } : {}),
    ...(shape === 'area' ? { area_m2: areaM2, perimeter_mm: perimeterMm ?? 0 } : {}),
    unit_code: unitCode === CUSTOM_UNIT ? null : unitCode, ...size, pattern_code: patternCode, base_mm: baseMm ?? 0, sand_mm: sandMm ?? 0,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [shape, lengthMm, widthMm, diameterMm, areaM2, perimeterMm, unitCode, size.paver_length_mm, size.paver_width_mm, patternCode, baseMm, sandMm])
  const { data: result, isFetching, error } = useCalc<PaversCalcOut>('pavers', request, size.paver_length_mm > 0 && size.paver_width_mm > 0)

  const inputs = (
    <SectionCard title="Area">
      <FieldGrid>
        <Field label="Shape">
          <Select value={shape} onChange={setShape} options={[{ value: 'rect', label: 'Rectangle' }, { value: 'circle', label: 'Circle' }, { value: 'area', label: 'Known area' }]} />
        </Field>
        {shape === 'rect' && <>
          <Field label="Length"><LengthInput value={lengthMm} onChange={setLengthMm} /></Field>
          <Field label="Width"><LengthInput value={widthMm} onChange={setWidthMm} /></Field>
        </>}
        {shape === 'circle' && <Field label="Diameter"><LengthInput value={diameterMm} onChange={setDiameterMm} /></Field>}
        {shape === 'area' && <>
          <Field label={`Area (${areaUnitLabel(units.system)})`}>
            <InputNumber className="!w-full" min={0} value={Number(areaToDisplay(areaM2, units.system).toFixed(1))} onChange={(value) => setAreaM2(areaFromDisplay(Number(value ?? 0), units.system))} />
          </Field>
          <Field label="Perimeter"><LengthInput value={perimeterMm} onChange={setPerimeterMm} /></Field>
        </>}
      </FieldGrid>
      <FieldGroupTitle>Paver</FieldGroupTitle>
      <Field label="Size"><UnitPresetSelect categories={['paver']} value={unitCode} onChange={(code) => { if (code === CUSTOM_UNIT) setCustomSize(size); setUnitCode(code) }} /></Field>
      <FieldGrid>
        <Field label="Length"><LengthInput scale="short" value={size.paver_length_mm} onChange={(value) => editSize('paver_length_mm', value)} /></Field>
        <Field label="Width"><LengthInput scale="short" value={size.paver_width_mm} onChange={(value) => editSize('paver_width_mm', value)} /></Field>
        <Field label="Laying pattern">
          <Select value={patternCode} onChange={setPatternCode}
                  options={patterns.map((pattern) => ({ value: pattern.code, label: `${pattern.name} · ${pattern.value_number ?? 0}%` }))} />
        </Field>
      </FieldGrid>
      <FieldGroupTitle>Base</FieldGroupTitle>
      <FieldGrid>
        <Field label="Traffic"><Select placeholder="Pick to set the base" value={trafficOptions.find((option) => Math.abs(option.value - (baseMm ?? 0)) < 1)?.value} onChange={setBaseMm} options={trafficOptions} /></Field>
        <Field label="Base depth"><LengthInput scale="short" value={baseMm} onChange={setBaseMm} /></Field>
        <Field label="Bedding sand"><LengthInput scale="short" value={sandMm} onChange={setSandMm} /></Field>
      </FieldGrid>
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="pavers" inputs={request} items={result.estimate_items} suggestedTitle={`Patio ${units.area(result.area_m2)}`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Pavers" value={formatNumber(result.pavers)} note={`${formatNumber(result.waste_pct)}% pattern waste`} />
            <Figure label="Base" value={units.tonnes(result.base_t)} note={units.volume(result.base_m3)} accent="chalk" />
            <Figure label="Area" value={units.area(result.area_m2)} note={`Edge ${units.length(result.perimeter_m * 1000)}`} accent="muted" />
          </FigureRow>
          <TakeoffTable rows={[
            { group: 'Surface' },
            { label: 'Paved area', value: units.area(result.area_m2) },
            { label: 'Pavers incl. waste', value: formatNumber(result.pavers), note: units.area(result.area_with_waste_m2) },
            { group: 'Base & bedding' },
            { label: 'Crushed aggregate base', value: units.tonnes(result.base_t), note: `${units.length(baseMm, 'short')} compacted · ${units.volume(result.base_m3)}` },
            { label: 'Bedding sand', value: units.tonnes(result.sand_t), note: `${units.length(sandMm, 'short')} screeded · ${units.volume(result.sand_m3)}` },
            { label: 'Geotextile fabric', value: units.area(result.fabric_m2), note: '+10% overlaps' },
            { group: 'Finishing' },
            { label: 'Edge restraint', value: units.length(result.edge_m * 1000) },
            { label: 'Polymeric joint sand', value: `${formatNumber(result.polysand_bags)} bags` },
            { label: 'Mason-days', value: formatNumber(result.mason_days, 1) },
          ]} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
