/**
 * Brick & Block wall calculator: wall size, unit (catalog preset or custom size), openings and allowances in;
 * units, mortar three ways, ties / joint reinforcement, grout and mason-days out, with a to-scale elevation.
 */
import { Button, Input, InputNumber, Select } from 'antd'
import { useMemo, useState } from 'react'
import { mortarLabel, useMeta, useMortarTypes, usePractice, useSetting, useUnitTypes } from '../../api/hooks'
import type { UnitCategory, WallCalcIn, WallCalcOut, WallOpeningIn } from '../../api/types'
import { AddIcon, DeleteIcon, Figure, FigureRow, IconButton, LengthInput, SectionCard, useUnits } from '../../components/ui'
import { formatNumber } from '../../utils/units'
import { CalcNotes, CalcSheet, CUSTOM_UNIT, FieldGrid, FieldGroupTitle, ResultActions, ResultsCard, TakeoffTable, UnitPresetSelect, type TakeoffTableRow } from './CalcShared'
import { useCalc } from './useCalc'
import WallElevation from './WallElevation'
import { Field } from './Field'

interface UnitSize { length_mm: number; height_mm: number; depth_mm: number; joint_mm: number; category: UnitCategory; core_void_pct: number }

/** Grout spacing choices (mm on centre; 0 = none, 200 = every cell). */
const groutOptions = [
  { value: 0, label: 'None' }, { value: 200, label: 'Every cell' }, { value: 400, label: '16 in / 400 mm o.c.' },
  { value: 600, label: '24 in / 600 mm o.c.' }, { value: 800, label: '32 in / 800 mm o.c.' }, { value: 1200, label: '48 in / 1200 mm o.c.' },
]

/** Example openings for a fresh calculator: two 4 x 4 ft windows and a 3 x 7 ft door. */
const exampleOpenings: WallOpeningIn[] = [
  { name: 'Window', width_mm: 1219.2, height_mm: 1219.2, quantity: 2 },
  { name: 'Door', width_mm: 914.4, height_mm: 2133.6, quantity: 1 },
]

/** Wall take-off calculator. */
export default function WallCalculator({ initialInputs }: { initialInputs?: Partial<WallCalcIn> }) {
  const units = useUnits()
  const { data: meta } = useMeta()
  const unitTypes = useUnitTypes()
  const practice = usePractice()
  const india = practice === 'india'
  const mortarTypes = useMortarTypes()
  const defaultMortarType = useSetting<string>('takeoff.mortar_type', india ? '1:6' : 'S')
  const defaultUnit = useSetting<string>('takeoff.default_unit', india ? 'tn-chamber' : 'modular')
  const [lengthMm, setLengthMm] = useState<number | null>(initialInputs?.length_mm ?? 6096)
  const [heightMm, setHeightMm] = useState<number | null>(initialInputs?.height_mm ?? 3048)
  const [wythes, setWythes] = useState(initialInputs?.wythes ?? (india ? 2 : 1))
  const [unitCodeState, setUnitCode] = useState<string | undefined>(initialInputs?.unit_code ?? (initialInputs?.unit ? CUSTOM_UNIT : undefined))
  // until the user picks one: the default brick from Settings (once the catalog has loaded)
  const unitCode = unitCodeState ?? (unitTypes.some((unitType) => unitType.code === defaultUnit) ? defaultUnit : unitTypes[0]?.code ?? CUSTOM_UNIT)
  const [customUnit, setCustomUnit] = useState<UnitSize>(initialInputs?.unit ?? { length_mm: 228.6, height_mm: 76.2, depth_mm: 101.6, joint_mm: 10, category: 'brick', core_void_pct: 0 })
  const [openings, setOpenings] = useState<WallOpeningIn[]>(initialInputs?.openings ?? exampleOpenings)
  const [unitWastePct, setUnitWastePct] = useState<number | null>(initialInputs?.unit_waste_pct ?? null)
  const [mortarWastePct, setMortarWastePct] = useState<number | null>(initialInputs?.mortar_waste_pct ?? null)
  const [mortarType, setMortarType] = useState<string | undefined>(initialInputs?.mortar_type)
  const [groutSpacing, setGroutSpacing] = useState(initialInputs?.grout_spacing_mm ?? (india ? 0 : 1200))
  const [unitsPerDay, setUnitsPerDay] = useState<number | null>(initialInputs?.units_per_day ?? null)

  const preset = unitCode === CUSTOM_UNIT ? undefined : unitTypes.find((unitType) => unitType.code === unitCode)
  const unitSize: UnitSize = preset
    ? { length_mm: preset.length_mm, height_mm: preset.height_mm, depth_mm: preset.depth_mm, joint_mm: preset.joint_mm, category: preset.category, core_void_pct: preset.core_void_pct }
    : customUnit

  /** Typing a size switches the preset to "Custom size", starting from the preset's dimensions. */
  const editUnit = (field: keyof UnitSize, value: number | null) => {
    if (value == null) return
    const next = { ...unitSize, [field]: value }
    if (field === 'height_mm') next.category = value >= 127 ? 'block' : 'brick'
    setCustomUnit(next); setUnitCode(CUSTOM_UNIT)
  }

  const request = useMemo<WallCalcIn>(() => ({
    length_mm: lengthMm ?? 0, height_mm: heightMm ?? 0, wythes,
    ...(unitCode === CUSTOM_UNIT ? { unit: customUnit } : { unit_code: unitCode }),
    openings: openings.filter((opening) => opening.width_mm > 0 && opening.height_mm > 0 && opening.quantity > 0),
    ...(unitWastePct != null ? { unit_waste_pct: unitWastePct } : {}),
    ...(mortarWastePct != null ? { mortar_waste_pct: mortarWastePct } : {}),
    mortar_type: mortarType ?? defaultMortarType,
    grout_spacing_mm: groutSpacing,
    ...(unitsPerDay ? { units_per_day: unitsPerDay } : {}),
  }), [lengthMm, heightMm, wythes, unitCode, customUnit, openings, unitWastePct, mortarWastePct, mortarType, defaultMortarType, groutSpacing, unitsPerDay])

  const { data: result, isFetching, error } = useCalc<WallCalcOut>('wall', request, !!lengthMm && !!heightMm)
  const isBlock = (result?.category ?? unitSize.category) === 'block'

  /** Updates one field of one opening row. */
  const editOpening = (index: number, patch: Partial<WallOpeningIn>) =>
    setOpenings((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))

  const thickness = (count: number) => count * unitSize.depth_mm + (count - 1) * unitSize.joint_mm
  const mortarRows: TakeoffTableRow[] = !result ? [] : result.practice === 'india' ? [
    { group: `Mortar · ${mortarLabel(request.mortar_type ?? '')}` },
    { label: 'Wet mortar', value: units.volume(result.mortar_m3), note: result.collar_m3 ? `incl. ${units.volume(result.collar_m3)} collar joint` : '' },
    { label: 'Cement (50 kg bags)', value: `${formatNumber(result.cement_bags)} bags`, note: 'dry volume x 1.33' },
    { label: 'Sand (M-sand)', value: units.bulk(result.sand_m3) },
    { group: 'Labour' },
    { label: 'Mason-days', value: formatNumber(result.mason_days, 1) },
    { label: 'Helper (chithal) days', value: formatNumber(result.helper_days, 1) },
  ] : [
    { group: `Mortar · Type ${request.mortar_type}` },
    { label: 'Mortar volume', value: units.volume(result.mortar_m3) },
    { label: 'Option 1 · pre-mix bags', value: formatNumber(result.premix_bags) },
    { label: 'Option 2 · masonry cement + sand', value: `${formatNumber(result.masonry_cement_bags)} bags`, note: `${units.tonnes(result.sand_t)} sand` },
    { label: 'Option 3 · portland + lime + sand', value: `${formatNumber(result.portland_bags)} + ${formatNumber(result.lime_bags)} bags`, note: `${units.tonnes(result.sand_t)} sand` },
  ]
  const rows: TakeoffTableRow[] = result ? [
    { group: 'Areas' },
    { label: 'Gross wall', value: units.area(result.gross_m2), note: `${units.length(lengthMm)} × ${units.length(heightMm)}` },
    { label: 'Openings', value: `− ${units.area(result.openings_m2)}`, note: `${openings.reduce((sum, opening) => sum + opening.quantity, 0)} openings` },
    { label: 'Net wall face', value: units.area(result.net_m2), note: wythes > 1 ? `${wythes} wythes` : '' },
    { label: 'Courses to top', value: formatNumber(result.courses, 1), note: `course = ${units.length(result.course_height_mm, 'short')}` },
    { group: isBlock ? 'Blocks' : 'Bricks' },
    { label: 'Before waste', value: formatNumber(result.units_before_waste), note: `${formatNumber(units.system === 'imperial' ? result.units_per_m2 * 0.09290304 : result.units_per_m2, 2)} per ${units.system === 'imperial' ? 'sq ft' : 'm²'}` },
    { label: 'To order', value: formatNumber(result.units_to_order), note: unitWastePct != null ? `+${unitWastePct}%` : 'incl. waste' },
    ...mortarRows,
    ...(result.ties ? [{ group: 'Anchorage' }, { label: 'Veneer ties', value: formatNumber(result.ties), note: 'single-wythe veneer' }] : []),
    ...(result.joint_reinf_runs ? [{ group: 'Reinforcement' }, { label: 'Joint reinforcement', value: `${formatNumber(result.joint_reinf_pieces)} pcs`, note: `${result.joint_reinf_runs} runs · ${units.length(result.joint_reinf_m * 1000)}` }] : []),
    ...(result.grout_m3 ? [{ group: 'Grout' }, { label: 'Core fill', value: units.volume(result.grout_m3), note: groutOptions.find((option) => option.value === groutSpacing)?.label }] : []),
  ] : []

  const inputs = (
    <>
      <SectionCard title="Wall">
        <FieldGrid>
          <Field label="Length"><LengthInput value={lengthMm} onChange={setLengthMm} /></Field>
          <Field label="Height"><LengthInput value={heightMm} onChange={setHeightMm} /></Field>
          <Field label={india ? 'Wall thickness' : 'Wythes (layers thick)'}>
            <Select value={wythes} onChange={setWythes} options={[1, 2, 3].map((count) => ({
              value: count, label: india ? `${units.length(thickness(count), 'short')} wall · ${['half brick', 'one brick', 'one and a half brick'][count - 1]}`
                : `${count} · ${['single', 'double', 'triple'][count - 1]}` }))} />
          </Field>
        </FieldGrid>
        <FieldGroupTitle>Unit</FieldGroupTitle>
        <Field label="Brick or block">
          <UnitPresetSelect categories={['brick', 'block']} value={unitCode} onChange={(code) => {
            if (code === CUSTOM_UNIT) setCustomUnit(unitSize)
            setUnitCode(code)
            const picked = unitTypes.find((unitType) => unitType.code === code)
            if (!india && picked && picked.category === 'block' && (mortarType ?? defaultMortarType) === 'N') setMortarType('S')
          }} />
        </Field>
        <FieldGrid>
          <Field label="Length"><LengthInput scale="short" value={unitSize.length_mm} onChange={(value) => editUnit('length_mm', value)} /></Field>
          <Field label="Height"><LengthInput scale="short" value={unitSize.height_mm} onChange={(value) => editUnit('height_mm', value)} /></Field>
          <Field label="Bed depth"><LengthInput scale="short" value={unitSize.depth_mm} onChange={(value) => editUnit('depth_mm', value)} /></Field>
          <Field label="Mortar joint"><LengthInput scale="short" value={unitSize.joint_mm} onChange={(value) => editUnit('joint_mm', value)} /></Field>
        </FieldGrid>
        <FieldGroupTitle>Openings (doors, windows, vents)</FieldGroupTitle>
        <div className="flex flex-col gap-2">
          {openings.map((opening, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_70px_32px] items-center gap-2">
              <Input value={opening.name} aria-label="Opening name" onChange={(event) => editOpening(index, { name: event.target.value })} />
              <LengthInput aria-label="Opening width" value={opening.width_mm} onChange={(value) => editOpening(index, { width_mm: value ?? 0 })} />
              <LengthInput aria-label="Opening height" value={opening.height_mm} onChange={(value) => editOpening(index, { height_mm: value ?? 0 })} />
              <InputNumber aria-label="Quantity" min={0} value={opening.quantity} onChange={(value) => editOpening(index, { quantity: Number(value ?? 0) })} />
              <IconButton tooltip="Remove opening" icon={<DeleteIcon />} onClick={() => setOpenings((rows) => rows.filter((_, rowIndex) => rowIndex !== index))} />
            </div>
          ))}
          {!openings.length && <div className="text-xs opacity-60">No openings. Solid wall.</div>}
          <div><Button size="small" icon={<AddIcon />} onClick={() => setOpenings((rows) => [...rows, { name: 'Window', width_mm: 914.4, height_mm: 1219.2, quantity: 1 }])}>Add opening</Button></div>
        </div>
      </SectionCard>
      <SectionCard title="Allowances">
        <FieldGrid>
          <Field label="Unit waste %"><InputNumber className="!w-full" min={0} max={50} value={unitWastePct} placeholder={String(meta?.settings['takeoff.unit_waste_pct'] ?? 5)} onChange={(value) => setUnitWastePct(value == null ? null : Number(value))} /></Field>
          <Field label="Mortar waste %"><InputNumber className="!w-full" min={0} max={100} value={mortarWastePct} placeholder={String(meta?.settings['takeoff.mortar_waste_pct'] ?? 25)} onChange={(value) => setMortarWastePct(value == null ? null : Number(value))} /></Field>
          <Field label="Mortar mix">
            <Select value={mortarType ?? defaultMortarType} onChange={setMortarType} options={mortarTypes.map((mortar) => ({ value: mortar.code, label: mortarLabel(mortar.code) }))} />
          </Field>
          {(!india || unitSize.core_void_pct > 0) && <Field label="Grout cells (block)"><Select value={groutSpacing} onChange={setGroutSpacing} options={groutOptions} /></Field>}
          <Field label="Units / mason / day"><InputNumber className="!w-full" min={1} value={unitsPerDay} placeholder={String(preset?.units_per_day ?? meta?.settings[isBlock ? 'labor.block_per_day' : 'labor.brick_per_day'] ?? '')} onChange={(value) => setUnitsPerDay(value == null ? null : Number(value))} /></Field>
        </FieldGrid>
        <div className="text-xs opacity-60">Lengths in feet take feet and inches: <span className="num">20' 6"</span>, <span className="num">10'</span>, <span className="num">30"</span>. Inches take fractions like <span className="num">4 1/2</span>.</div>
      </SectionCard>
    </>
  )

  const results = (
    <ResultsCard title="Take-off" loading={isFetching} error={error}
      actions={result && <ResultActions tool="wall" inputs={request} items={result.estimate_items}
                                        suggestedTitle={`Wall ${units.length(lengthMm)} × ${units.length(heightMm)}`} />}>
      <WallElevation lengthMm={lengthMm ?? 0} heightMm={heightMm ?? 0} unitLengthMm={unitSize.length_mm} unitHeightMm={unitSize.height_mm}
                     jointMm={unitSize.joint_mm} faceColor={preset?.color_hex ?? (unitSize.category === 'block' ? '#9A9E9B' : '#A9472E')} openings={openings} />
      {result && (
        <>
          <FigureRow>
            <Figure label={isBlock ? 'Blocks' : 'Bricks'} value={formatNumber(result.units_to_order)} note="to order, incl. waste" />
            {result.practice === 'india'
              ? <Figure label="Cement" value={`${formatNumber(result.cement_bags)} bags`} note={`sand ${units.bulk(result.sand_m3)}`} accent="chalk" />
              : <Figure label="Mortar" value={units.volume(result.mortar_m3)} note={`${formatNumber(result.premix_bags)} pre-mix bags`} accent="chalk" />}
            <Figure label="Mason-days" value={formatNumber(result.mason_days, 1)} note={result.helper_days ? `+ ${formatNumber(result.helper_days, 1)} helper-days` : undefined} accent="muted" />
          </FigureRow>
          <TakeoffTable rows={rows} />
          <CalcNotes notes={result.notes} />
        </>
      )}
    </ResultsCard>
  )

  return <CalcSheet inputs={inputs} results={results} />
}
