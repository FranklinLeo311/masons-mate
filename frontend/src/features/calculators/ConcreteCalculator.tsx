/**
 * Concrete & RCC calculator: slabs, strip footings, rectangular columns / beams / pads, round piers and solid steps.
 * Indian practice: pick the grade (M20 = 1 : 1.5 : 3), get cement bags, M-sand, jelly, water and TMT steel by kg, or a
 * ready-mix (RMC) order for big pours. US practice: bagged concrete in three sizes or ready-mix, rebar sticks.
 */
import { Checkbox, InputNumber, Select } from 'antd'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { useConcreteGrades, useLookups, usePractice, useSetting } from '../../api/hooks'
import type { ConcreteCalcIn, ConcreteCalcOut, ConcreteShape } from '../../api/types'
import { Figure, FigureRow, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { formatNumber, volumeToDisplay, volumeUnitLabel } from '../../utils/units'
import { CalcNotes, CalcSheet, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable, type TakeoffTableRow } from './CalcShared'
import { Field } from './Field'
import { useCalc } from './useCalc'

type ShapeDims = Omit<ConcreteCalcIn, 'shape' | 'waste_pct' | 'rebar' | 'grade'>

/** Starting dimensions per shape (mm): a 12 × 10 ft roof slab 5 in thick, 80 ft of footing, eight 9 × 12 in columns... */
const defaultDims: Record<ConcreteShape, ShapeDims> = {
  slab: { length_mm: 3657.6, width_mm: 3048, thickness_mm: 127 },
  footing: { length_mm: 24384, width_mm: 762, depth_mm: 304.8 },
  box: { length_mm: 3048, width_mm: 228.6, depth_mm: 304.8, count: 8 },
  column: { diameter_mm: 304.8, height_mm: 1219.2, count: 6 },
  stairs: { steps: 4, rise_mm: 177.8, run_mm: 279.4, width_mm: 1219.2 },
}
/** TMT bar diameters sold in India (mm). */
const barSizes = [8, 10, 12, 16, 20, 25]

/** Concrete take-off calculator. */
export default function ConcreteCalculator({ initialInputs }: { initialInputs?: Partial<ConcreteCalcIn> }) {
  const units = useUnits()
  const practice = usePractice()
  const india = practice === 'india'
  const shapes = useLookups('concrete_shape')
  const grades = useConcreteGrades()
  const defaultWaste = useSetting<number>('takeoff.concrete_waste_pct', 10)
  const defaultGrade = useSetting<string>('concrete.default_grade', 'M20')
  const initialShape = initialInputs?.shape ?? 'slab'
  const [shape, setShape] = useState<ConcreteShape>(initialShape)
  const [grade, setGrade] = useState<string | undefined>(initialInputs?.grade)
  const [dims, setDims] = useState<Record<ConcreteShape, ShapeDims>>(() => {
    if (!initialInputs?.shape) return defaultDims
    const { shape: _shape, waste_pct: _waste, rebar: _rebar, grade: _grade, ...saved } = initialInputs
    return { ...defaultDims, [initialShape]: { ...defaultDims[initialShape], ...saved } }
  })
  const [wastePct, setWastePct] = useState<number | null>(initialInputs?.waste_pct ?? null)
  const [rebar, setRebar] = useState({ enabled: true, spacing_mm: india ? 152.4 : 457.2, cover_mm: india ? 25 : 76.2, bars: india ? 4 : 2,
                                       bar_dia_mm: 10, ...initialInputs?.rebar })
  const shapeDims = dims[shape]
  const hasRebar = shape === 'slab' || shape === 'footing'
  const activeGrade = grade ?? defaultGrade

  /** Updates one dimension of the current shape. */
  const setDim = (field: keyof ShapeDims, value: number | null) => setDims((all) => ({ ...all, [shape]: { ...all[shape], [field]: value ?? 0 } }))

  const request = useMemo<ConcreteCalcIn>(() => ({
    shape, ...shapeDims, waste_pct: wastePct ?? defaultWaste, ...(india ? { grade: activeGrade } : {}),
    ...(hasRebar ? { rebar } : { rebar: { enabled: false } }),
  }), [shape, shapeDims, wastePct, defaultWaste, hasRebar, rebar, india, activeGrade])
  const { data: result, isFetching, error } = useCalc<ConcreteCalcOut>('concrete', request)

  const volumeLabel = volumeUnitLabel(units.system, units.profile)
  const readymix = result ? `${formatNumber(volumeToDisplay(result.readymix_m3, units.system, units.profile), units.profile.volume === 'cft' ? 0 : 2)} ${volumeLabel}` : ''
  const indiaRows: TakeoffTableRow[] = result && result.practice === 'india' ? [
    { group: `Site mix · ${result.grade?.code} (${result.proportion})` },
    { label: 'Cement (50 kg bags)', value: `${formatNumber(result.cement_bags)} bags`, note: `${formatNumber(result.cement_kg)} kg` },
    { label: 'M-sand', value: units.bulk(result.sand_m3) },
    { label: Number(result.grade?.strength_mpa) < 15 ? 'Jelly 40 mm' : 'Jelly 20 mm', value: units.bulk(result.aggregate_m3) },
    { label: 'Water', value: `${formatNumber(result.water_l)} litres`, note: `w/c ${result.grade?.water_cement}` },
    { group: 'Ready-mix (RMC)' },
    { label: 'Order quantity', value: readymix, note: result.use_truck ? 'recommended for this pour' : 'small pour: site mix is usual' },
    ...(result.rebar_m ? [
      { group: 'Steel (TMT)' },
      { label: `${result.bar_dia_mm} mm bars (with laps)`, value: units.kg(result.rebar_kg), note: units.length(result.rebar_m * 1000) },
      { label: '12 m bars to buy', value: `${formatNumber(result.rebar_pieces)} nos` },
      { label: 'Cover blocks', value: formatNumber(result.chairs * 2) },
    ] : []),
  ] : []
  const usRows: TakeoffTableRow[] = result && result.practice !== 'india' ? [
    { group: 'Bagged concrete' },
    ...result.bags.map((bag) => ({ label: `${bag.label} bags`, value: formatNumber(bag.count) })),
    { group: 'Ready-mix' },
    { label: 'Order quantity', value: readymix, note: result.use_truck ? 'recommended' : 'short-load fees likely' },
    ...(result.rebar_pieces ? [
      { group: 'Steel' },
      { label: 'Rebar length (with laps)', value: units.length(result.rebar_m * 1000) },
      { label: 'Bar stock', value: `${formatNumber(result.rebar_pieces)} pcs` },
      { label: 'Chairs', value: formatNumber(result.chairs) },
    ] : []),
  ] : []
  const rows: TakeoffTableRow[] = result ? [
    { group: 'Pour' },
    { label: 'Size', value: result.description },
    { label: 'Net volume', value: units.volume(result.net_m3) },
    { label: 'With waste', value: units.volume(result.total_m3), note: `+${request.waste_pct}%` },
    ...indiaRows, ...usRows,
  ] : []

  const inputs = (
    <>
      {india && grades.length > 0 && (
        <SectionCard title="Concrete grade">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {grades.map((entry) => {
              const selected = entry.code === activeGrade
              return (
                <motion.button key={entry.code} type="button" onClick={() => setGrade(entry.code)} aria-pressed={selected} whileTap={{ scale: 0.95 }}
                               className={`cursor-pointer rounded-md border p-2 text-left transition-colors ${selected ? 'border-brick bg-brick/10' : 'border-black/10 bg-transparent hover:border-brick/50'}`}>
                  <div className="display-title text-2xl leading-none">{entry.code}</div>
                  <div className="num text-[11px] opacity-60">1:{entry.sand_parts}:{entry.aggregate_parts}</div>
                </motion.button>
              )
            })}
          </div>
          <p className="mb-0 mt-2 text-xs opacity-70">{grades.find((entry) => entry.code === activeGrade)?.use_text}</p>
        </SectionCard>
      )}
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
          {shape === 'box' && <>
            <Field label="Length / height"><LengthInput value={shapeDims.length_mm} onChange={(value) => setDim('length_mm', value)} /></Field>
            <Field label="Width"><LengthInput scale="short" value={shapeDims.width_mm} onChange={(value) => setDim('width_mm', value)} /></Field>
            <Field label="Depth"><LengthInput scale="short" value={shapeDims.depth_mm} onChange={(value) => setDim('depth_mm', value)} /></Field>
            <Field label="How many"><InputNumber className="!w-full" min={1} value={shapeDims.count} onChange={(value) => setDim('count', Number(value ?? 1))} /></Field>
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
          {hasRebar && rebar.enabled && india && (
            <Field label="Bar size"><Select value={rebar.bar_dia_mm} onChange={(value) => setRebar({ ...rebar, bar_dia_mm: value })}
                                            options={barSizes.map((size) => ({ value: size, label: `${size} mm TMT` }))} /></Field>
          )}
          {hasRebar && rebar.enabled && shape === 'slab' && <>
            <Field label="Bar spacing"><LengthInput scale="short" value={rebar.spacing_mm} onChange={(value) => setRebar({ ...rebar, spacing_mm: value ?? 0 })} /></Field>
            <Field label="Edge cover"><LengthInput scale="short" value={rebar.cover_mm} onChange={(value) => setRebar({ ...rebar, cover_mm: value ?? 0 })} /></Field>
          </>}
          {hasRebar && rebar.enabled && shape === 'footing' && (
            <Field label="Continuous bars"><InputNumber className="!w-full" min={1} value={rebar.bars} onChange={(value) => setRebar({ ...rebar, bars: Number(value ?? 1) })} /></Field>
          )}
        </FieldGrid>
        {hasRebar && <Checkbox checked={rebar.enabled} onChange={(event) => setRebar({ ...rebar, enabled: event.target.checked })}>
          Include steel ({shape === 'slab' ? 'both ways' : 'continuous bars'}, 10% for laps)</Checkbox>}
      </SectionCard>
    </>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="concrete" inputs={request} items={result.estimate_items}
                                        suggestedTitle={`${india ? `${activeGrade} ` : ''}concrete ${shapes.find((entry) => entry.code === shape)?.name ?? shape}`} />}>
      {result && (
        <>
          <FigureRow>
            <Figure label="Concrete" value={units.volume(result.total_m3)} note="incl. waste" />
            {result.practice === 'india'
              ? (result.use_truck
                ? <Figure label="Order RMC" value={readymix} note={`${result.grade?.code} ready-mix`} accent="chalk" />
                : <Figure label="Cement" value={`${formatNumber(result.cement_bags)} bags`} note={`${result.grade?.code} site mix`} accent="chalk" />)
              : (result.use_truck
                ? <Figure label="Order ready-mix" value={readymix} note="rounded up" accent="chalk" />
                : <Figure label="Bags" value={formatNumber(result.bags[0]?.count)} note={`${result.bags[0]?.label ?? ''} bags`} accent="chalk" />)}
            {result.practice === 'india' && !!result.rebar_kg && <Figure label="Steel" value={units.kg(result.rebar_kg)} note={`${result.bar_dia_mm} mm TMT`} accent="muted" />}
            {result.practice !== 'india' && result.rebar_pieces > 0 && <Figure label="Rebar" value={formatNumber(result.rebar_pieces)} note="sticks" accent="muted" />}
          </FigureRow>
          <TakeoffTable rows={rows} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )
  return <CalcSheet inputs={inputs} results={results} />
}
