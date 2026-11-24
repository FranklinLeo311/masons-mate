/**
 * Concrete calculator: slabs, strip footings, round piers and solid steps. Volume with waste, bags in three sizes or a
 * ready-mix order, and rebar for slabs and footings.
 */
import { Checkbox, InputNumber, Select } from 'antd'
import { useMemo, useState } from 'react'
import { useLookups, useSetting } from '../../api/hooks'
import type { ConcreteCalcIn, ConcreteCalcOut, ConcreteShape } from '../../api/types'
import { Figure, FigureRow, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { formatNumber, volumeToDisplay, volumeUnitLabel } from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable, type TakeoffTableRow } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

type ShapeDims = Omit<ConcreteCalcIn, 'shape' | 'waste_pct' | 'rebar'>

/** Starting dimensions per shape (mm): a 12 × 10 ft slab, 80 ft of footing, six 12 in piers, four steps. */
const defaultDims: Record<ConcreteShape, ShapeDims> = {
  slab: { length_mm: 3657.6, width_mm: 3048, thickness_mm: 101.6 },
  footing: { length_mm: 24384, width_mm: 406.4, depth_mm: 203.2 },
  column: { diameter_mm: 304.8, height_mm: 1219.2, count: 6 },
  stairs: { steps: 4, rise_mm: 177.8, run_mm: 279.4, width_mm: 1219.2 },
}

/** Concrete take-off calculator. */
export default function ConcreteCalculator({ initialInputs }: { initialInputs?: Partial<ConcreteCalcIn> }) {
  const units = useUnits()
  const shapes = useLookups('concrete_shape')
  const defaultWaste = useSetting<number>('takeoff.concrete_waste_pct', 10)
  const initialShape = initialInputs?.shape ?? 'slab'
  const [shape, setShape] = useState<ConcreteShape>(initialShape)
  const [dims, setDims] = useState<Record<ConcreteShape, ShapeDims>>(() => {
    if (!initialInputs?.shape) return defaultDims
    const { shape: _shape, waste_pct: _waste, rebar: _rebar, ...saved } = initialInputs
    return { ...defaultDims, [initialShape]: { ...defaultDims[initialShape], ...saved } }
  })
  const [wastePct, setWastePct] = useState<number | null>(initialInputs?.waste_pct ?? null)
  const [rebar, setRebar] = useState({ enabled: true, spacing_mm: 457.2, cover_mm: 76.2, bars: 2, ...initialInputs?.rebar })
  const shapeDims = dims[shape]
  const hasRebar = shape === 'slab' || shape === 'footing'

  /** Updates one dimension of the current shape. */
  const setDim = (field: keyof ShapeDims, value: number | null) => setDims((all) => ({ ...all, [shape]: { ...all[shape], [field]: value ?? 0 } }))

  const request = useMemo<ConcreteCalcIn>(() => ({
    shape, ...shapeDims, waste_pct: wastePct ?? defaultWaste, ...(hasRebar ? { rebar } : { rebar: { enabled: false } }),
  }), [shape, shapeDims, wastePct, defaultWaste, hasRebar, rebar])
  const { data: result, isFetching, error } = useCalc<ConcreteCalcOut>('concrete', request)

  const volumeLabel = volumeUnitLabel(units.system)
  const rows: TakeoffTableRow[] = result ? [
    { group: 'Pour' },
    { label: 'Size', value: result.description },
    { label: 'Net volume', value: units.volume(result.net_m3) },
    { label: 'With waste', value: units.volume(result.total_m3), note: `+${request.waste_pct}%` },
    { group: 'Bagged concrete' },
    ...result.bags.map((bag) => ({ label: `${bag.label} bags`, value: formatNumber(bag.count) })),
    { group: 'Ready-mix' },
    { label: 'Order quantity', value: `${formatNumber(volumeToDisplay(result.readymix_m3, units.system), 2)} ${volumeLabel}`, note: result.use_truck ? 'recommended' : 'short-load fees likely' },
    ...(result.rebar_pieces ? [
      { group: 'Steel' },
      { label: 'Rebar length (with laps)', value: units.length(result.rebar_m * 1000) },
      { label: 'Bar stock', value: `${formatNumber(result.rebar_pieces)} pcs` },
      { label: 'Chairs', value: formatNumber(result.chairs) },
    ] : []),
  ] : []

  const inputs = (
    <SectionCard title="Pour">
      <Field label="What are you pouring?">
        <Select value={shape} onChange={setShape}
                options={(shapes.length ? shapes : Object.keys(defaultDims).map((code) => ({ code, name: code }))).map((entry) => ({ value: entry.code, label: entry.name }))} />
      </Field>
      <FieldGrid>
        {shape === 'slab' && <>
          <Field label="Length"><LengthInput value={shapeDims.length_mm} onChange={(value) => setDim('length_mm', value)} /></Field>
          <Field label="Width"><LengthInput value={shapeDims.width_mm} onChange={(value) => setDim('width_mm', value)} /></Field>
          <Field label="Thickness"><LengthInput scale="short" value={shapeDims.thickness_mm} onChange={(value) => setDim('thickness_mm', value)} /></Field>
        </>}
        {shape === 'footing' && <>
          <Field label="Total length"><LengthInput value={shapeDims.length_mm} onChange={(value) => setDim('length_mm', value)} /></Field>
          <Field label="Width"><LengthInput scale="short" value={shapeDims.width_mm} onChange={(value) => setDim('width_mm', value)} /></Field>
          <Field label="Depth"><LengthInput scale="short" value={shapeDims.depth_mm} onChange={(value) => setDim('depth_mm', value)} /></Field>
        </>}
        {shape === 'column' && <>
          <Field label="Diameter"><LengthInput scale="short" value={shapeDims.diameter_mm} onChange={(value) => setDim('diameter_mm', value)} /></Field>
          <Field label="Depth / height"><LengthInput value={shapeDims.height_mm} onChange={(value) => setDim('height_mm', value)} /></Field>
          <Field label="How many"><InputNumber className="!w-full" min={1} value={shapeDims.count} onChange={(value) => setDim('count', Number(value ?? 1))} /></Field>
        </>}
        {shape === 'stairs' && <>
          <Field label="Number of steps"><InputNumber className="!w-full" min={1} value={shapeDims.steps} onChange={(value) => setDim('steps', Number(value ?? 1))} /></Field>
          <Field label="Rise"><LengthInput scale="short" value={shapeDims.rise_mm} onChange={(value) => setDim('rise_mm', value)} /></Field>
          <Field label="Tread (run)"><LengthInput scale="short" value={shapeDims.run_mm} onChange={(value) => setDim('run_mm', value)} /></Field>
          <Field label="Width"><LengthInput value={shapeDims.width_mm} onChange={(value) => setDim('width_mm', value)} /></Field>
        </>}
      </FieldGrid>
      <FieldGroupTitle>Allowance &amp; steel</FieldGroupTitle>
      <FieldGrid>
        <Field label="Waste / over-dig %"><InputNumber className="!w-full" min={0} max={50} value={wastePct} placeholder={String(defaultWaste)} onChange={(value) => setWastePct(value == null ? null : Number(value))} /></Field>
        {hasRebar && rebar.enabled && shape === 'slab' && <>
          <Field label="Rebar spacing"><LengthInput scale="short" value={rebar.spacing_mm} onChange={(value) => setRebar({ ...rebar, spacing_mm: value ?? 0 })} /></Field>
          <Field label="Edge cover"><LengthInput scale="short" value={rebar.cover_mm} onChange={(value) => setRebar({ ...rebar, cover_mm: value ?? 0 })} /></Field>
        </>}
        {hasRebar && rebar.enabled && shape === 'footing' && (
          <Field label="Continuous bars"><InputNumber className="!w-full" min={1} value={rebar.bars} onChange={(value) => setRebar({ ...rebar, bars: Number(value ?? 1) })} /></Field>
        )}
      </FieldGrid>
      {hasRebar && <Checkbox checked={rebar.enabled} onChange={(event) => setRebar({ ...rebar, enabled: event.target.checked })}>
        Include rebar ({shape === 'slab' ? 'both ways' : 'continuous bars'}, 10% for laps)</Checkbox>}
    </SectionCard>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="concrete" inputs={request} items={result.estimate_items} suggestedTitle={`Concrete ${shape}`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Concrete" value={units.volume(result.total_m3)} note="incl. waste" />
            {result.use_truck
              ? <Figure label="Order ready-mix" value={`${formatNumber(volumeToDisplay(result.readymix_m3, units.system), 2)} ${volumeLabel}`} note="rounded up" accent="chalk" />
              : <Figure label="Bags" value={formatNumber(result.bags[0]?.count)} note={`${result.bags[0]?.label ?? ''} bags`} accent="chalk" />}
            {result.rebar_pieces > 0 && <Figure label="Rebar" value={formatNumber(result.rebar_pieces)} note="sticks" accent="muted" />}
          </FigureRow>
          <TakeoffTable rows={rows} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
