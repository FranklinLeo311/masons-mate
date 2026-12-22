/**
 * Tiles & Flooring: a room (length x width) or a typed area, the tile size and box, skirting along the walls and the
 * cement-sand bed under floor tiles. Tiles and boxes include the waste % from Settings > Finishing.
 */
import { InputNumber, Segmented, Select } from 'antd'
import { useMemo, useState } from 'react'
import type { TilesCalcOut } from '../../api/types'
import { Figure, FigureRow, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { areaFromDisplay, areaToDisplay, areaUnitLabel, formatNumber } from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

/** Common tile sizes with tiles per box. */
const tileSizes = [
  { value: '2x2', label: '2 × 2 ft (600 × 600) vitrified · 4 / box', length_mm: 609.6, width_mm: 609.6, per_box: 4 },
  { value: '2x4', label: '2 × 4 ft (600 × 1200) slab · 2 / box', length_mm: 1219.2, width_mm: 609.6, per_box: 2 },
  { value: '800', label: '800 × 800 mm · 3 / box', length_mm: 800, width_mm: 800, per_box: 3 },
  { value: '1x1', label: '1 × 1 ft (300 × 300) · 10 / box', length_mm: 304.8, width_mm: 304.8, per_box: 10 },
  { value: '1x1.5', label: '1 × 1.5 ft (300 × 450) wall · 6 / box', length_mm: 457.2, width_mm: 304.8, per_box: 6 },
  { value: '1x2', label: '1 × 2 ft (300 × 600) wall · 5 / box', length_mm: 609.6, width_mm: 304.8, per_box: 5 },
]

interface TilesInputs { kind?: 'floor' | 'wall'; length_mm?: number; width_mm?: number; area_m2?: number; tile_length_mm?: number; tile_width_mm?: number; tiles_per_box?: number; skirting_mm?: number; door_gaps_mm?: number }

/** Tiling take-off. */
export default function TilesCalculator({ initialInputs }: { initialInputs?: TilesInputs }) {
  const units = useUnits()
  const [kind, setKind] = useState<'floor' | 'wall'>(initialInputs?.kind ?? 'floor')
  const [byArea, setByArea] = useState(!!initialInputs?.area_m2)
  const [lengthMm, setLengthMm] = useState<number | null>(initialInputs?.length_mm ?? 3657.6)
  const [widthMm, setWidthMm] = useState<number | null>(initialInputs?.width_mm ?? 3048)
  const [areaM2, setAreaM2] = useState(initialInputs?.area_m2 ?? 1000 * 0.09290304)
  const [sizeCode, setSizeCode] = useState(tileSizes.find((size) => size.length_mm === initialInputs?.tile_length_mm && size.width_mm === initialInputs?.tile_width_mm)?.value ?? '2x2')
  const [skirtingMm, setSkirtingMm] = useState<number | null>(initialInputs?.skirting_mm ?? 101.6)
  const [doorGapsMm, setDoorGapsMm] = useState<number | null>(initialInputs?.door_gaps_mm ?? 914.4)
  const size = tileSizes.find((entry) => entry.value === sizeCode) ?? tileSizes[0]

  const request = useMemo(() => ({
    kind, tile_length_mm: size.length_mm, tile_width_mm: size.width_mm, tiles_per_box: size.per_box,
    ...(byArea ? { area_m2: areaM2 } : { length_mm: lengthMm ?? 0, width_mm: widthMm ?? 0, skirting_mm: kind === 'floor' ? skirtingMm ?? 0 : 0, door_gaps_mm: doorGapsMm ?? 0 }),
  }), [kind, size, byArea, areaM2, lengthMm, widthMm, skirtingMm, doorGapsMm])
  const { data: result, isFetching, error } = useCalc<TilesCalcOut>('tiles', request, byArea ? areaM2 > 0 : !!lengthMm && !!widthMm)

  const inputs = (
    <SectionCard title="Tiling">
      <FieldGrid>
        <Field label="Where"><Segmented block value={kind} onChange={(value) => setKind(value as 'floor' | 'wall')} options={[{ value: 'floor', label: 'Floor' }, { value: 'wall', label: 'Wall (dado)' }]} /></Field>
        <Field label="Measure by"><Segmented block value={byArea ? 'area' : 'room'} onChange={(value) => setByArea(value === 'area')} options={[{ value: 'room', label: 'Room' }, { value: 'area', label: 'Area' }]} /></Field>
      </FieldGrid>
      <FieldGrid>
        {byArea ? (
          <Field label={`Area (${areaUnitLabel(units.system)})`}>
            <InputNumber className="!w-full" min={0} value={Number(areaToDisplay(areaM2, units.system).toFixed(1))} onChange={(value) => setAreaM2(areaFromDisplay(Number(value ?? 0), units.system))} />
          </Field>
        ) : <>
          <Field label={kind === 'floor' ? 'Room length' : 'Wall length'}><LengthInput value={lengthMm} onChange={setLengthMm} /></Field>
          <Field label={kind === 'floor' ? 'Room width' : 'Tiling height'}><LengthInput value={widthMm} onChange={setWidthMm} /></Field>
        </>}
      </FieldGrid>
      <FieldGroupTitle>Tile</FieldGroupTitle>
      <Field label="Size"><Select value={sizeCode} onChange={setSizeCode} options={tileSizes.map(({ value, label }) => ({ value, label }))} /></Field>
      {kind === 'floor' && !byArea && (
        <FieldGrid>
          <Field label="Skirting height" hint="0 for none"><LengthInput scale="short" value={skirtingMm} onChange={setSkirtingMm} /></Field>
          <Field label="Door openings (width)"><LengthInput value={doorGapsMm} onChange={setDoorGapsMm} /></Field>
        </FieldGrid>
      )}
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="tiles" inputs={request} items={result.estimate_items} suggestedTitle={`${kind === 'floor' ? 'Floor' : 'Wall'} tiles ${size.label.split(' ·')[0]}`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Tiles" value={formatNumber(result.tiles)} note={`incl. ${result.waste_pct}% waste`} />
            <Figure label="Boxes" value={formatNumber(result.boxes)} note={`${units.area(result.box_m2)} per box`} accent="chalk" />
            <Figure label="Tiled area" value={units.area(result.tiled_m2)} accent="muted" />
          </FigureRow>
          <TakeoffTable rows={[
            { group: 'Areas' },
            { label: kind === 'floor' ? 'Floor' : 'Wall', value: units.area(result.floor_m2) },
            ...(result.skirting_m2 ? [{ label: 'Skirting', value: units.area(result.skirting_m2) }] : []),
            ...(result.bed_mm ? [
              { group: `Mortar bed ${result.bed_mm} mm (1:4)` },
              { label: 'Cement', value: `${formatNumber(result.bed_cement_bags)} bags` },
              { label: 'M-sand', value: units.bulk(result.bed_sand_m3) },
            ] : []),
          ]} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
