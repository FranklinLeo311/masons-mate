/**
 * Right-hand properties of the designer: edits the selected wall (length, height, unit, wythes, bond, kind; split at
 * the middle or at a distance), opening (type, size, sill, position) or label; several selected walls are edited
 * together (brick, height, wythes, bond, type); with nothing selected, the design-wide defaults (unit, height, bond, grid,
 * brick-module snapping, auto-join, ground slab), the floors (add on top, rename, height, slab, remove the top one) and the roof
 * (type, pitch, overhang, covering, ridge direction, flat-roof slab).
 */
import { Button, Input, InputNumber, Popconfirm, Segmented, Select, Switch } from 'antd'
import { useState, type ReactNode } from 'react'
import { useLookups, useMeta, useUnitTypes } from '../../api/hooks'
import type { BondPattern, Design, DesignFloor, DesignOpening, DesignRoof, DesignWall, OpeningType, RoofType, UnitType, WallKind } from '../../api/types'
import { AddIcon, DeleteIcon, LengthInput, SecondaryText, useUnits } from '../../components/ui'
import { addFloorOnTop, removeTopFloor, ROOF_TYPE_FALLBACK, splitWall, type DesignerSettings, type SelectionItem } from './designModel'
import { clampOpenings, setWallLength, thicknessOf, unitFor, wallLength, type Point } from './geometry'

interface PropertiesPanelProps {
  design: Design
  selected: SelectionItem[]
  commit: (change: (design: Design) => Design, mergeKey?: string) => void
  onSelect: (items: SelectionItem[]) => void
  /** Shows a short message (e.g. why a split was refused). */
  onMessage: (text: string) => void
  readOnly: boolean
  activeFloorId: string
  onActiveFloorChange: (floorId: string) => void
}

/** Grid sizes offered (mm): metric steps and the 4 in / 8 in brick module. */
const GRID_OPTIONS_MM = [50, 100, 101.6, 150, 203.2, 300, 304.8, 500]

/** One labelled field row. */
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold opacity-70">{label}</span>
      {children}
      {hint && <SecondaryText small>{hint}</SecondaryText>}
    </label>
  )
}

/** Unit picker with a colour swatch per brick/block. */
function UnitSelect({ value, onChange, unitTypes, disabled }: { value: string; onChange: (code: string) => void; unitTypes: UnitType[]; disabled?: boolean }) {
  return (
    <Select value={value} onChange={onChange} disabled={disabled} showSearch optionFilterProp="title"
            options={unitTypes.map((unitType) => ({
              value: unitType.code, title: unitType.name,
              label: <span className="flex items-center gap-2"><span className="inline-block h-3 w-5 rounded-sm" style={{ background: unitType.color_hex }} />{unitType.name}</span>,
            }))} />
  )
}

/** Properties of the current selection, or the design settings. */
export default function PropertiesPanel({ design, selected, commit, onSelect, onMessage, readOnly, activeFloorId, onActiveFloorChange }: PropertiesPanelProps) {
  const selection = selected.length === 1 ? selected[0] : null
  const [splitAt, setSplitAt] = useState<number | null>(null)
  const units = useUnits()
  const unitTypes = useUnitTypes().filter((unitType) => unitType.category !== 'paver')
  const bondOptions = useLookups('bond_pattern').map((lookup) => ({ value: lookup.code, label: lookup.name }))
  const kindOptions = useLookups('wall_kind').map((lookup) => ({ value: lookup.code, label: lookup.name }))
  const openingOptions = useLookups('opening_type').map((lookup) => ({ value: lookup.code, label: lookup.name }))
  const roofTypeLookups = useLookups('roof_type')
  const roofTypeOptions = roofTypeLookups.length ? roofTypeLookups.map((lookup) => ({ value: lookup.code, label: lookup.name })) : ROOF_TYPE_FALLBACK
  const coveringCodes = useLookups('roof_covering').map((lookup) => lookup.code)
  const materials = useMeta().data?.materials ?? []
  const coveringOptions = materials.filter((material) => (coveringCodes.length ? coveringCodes.includes(material.code) : material.category === 'roofing'))
    .map((material) => ({ value: material.code, label: material.name }))

  /** Changes fields of one wall. */
  const updateWall = (id: string, changes: Partial<DesignWall>, mergeKey?: string) =>
    commit((current) => clampOpenings({ ...current, walls: current.walls.map((wall) => (wall.id === id ? { ...wall, ...changes } : wall)) }), mergeKey)
  /** Changes fields of one opening. */
  const updateOpening = (id: string, changes: Partial<DesignOpening>, mergeKey?: string) =>
    commit((current) => clampOpenings({ ...current, openings: current.openings.map((opening) => (opening.id === id ? { ...opening, ...changes } : opening)) }), mergeKey)
  /** Removes the selected item (a wall takes its openings with it). */
  const removeSelected = () => {
    if (!selection) return
    commit((current) => ({
      ...current,
      walls: selection.kind === 'wall' ? current.walls.filter((wall) => wall.id !== selection.id) : current.walls,
      openings: current.openings.filter((opening) => opening.id !== selection.id && !(selection.kind === 'wall' && opening.wall_id === selection.id)),
      labels: selection.kind === 'label' ? current.labels.filter((label) => label.id !== selection.id) : current.labels,
    }))
    onSelect([])
  }
  const deleteButton = (what: string) => (
    <Popconfirm title={`Delete this ${what}?`} okText="Delete" onConfirm={removeSelected} disabled={readOnly}>
      <Button danger icon={<DeleteIcon />} disabled={readOnly}>Delete {what}</Button>
    </Popconfirm>
  )

  /** Splits a wall at a distance from its start, or explains why it cannot. */
  const split = (wallId: string, alongMm: number) => {
    const result = splitWall(design, wallId, alongMm)
    if (result.error) { onMessage(result.error); return }
    commit(() => result.design)
    setSplitAt(null)
  }

  // several walls / labels: edit the walls' build together
  if (selected.length > 1) {
    const wallIds = new Set(selected.filter((item) => item.kind === 'wall').map((item) => item.id))
    const walls = design.walls.filter((wall) => wallIds.has(wall.id))
    /** The common value of a wall field, or undefined when the walls differ. */
    const common = <K extends keyof DesignWall>(key: K): DesignWall[K] | undefined => (walls.every((wall) => wall[key] === walls[0]?.[key]) ? walls[0]?.[key] : undefined)
    /** Changes a field on every selected wall (one undo step). */
    const updateAll = (changes: Partial<DesignWall>, mergeKey?: string) =>
      commit((current) => clampOpenings({ ...current, walls: current.walls.map((wall) => (wallIds.has(wall.id) ? { ...wall, ...changes } : wall)) }), mergeKey)
    return (
      <div className="flex flex-col gap-3">
        <div className="display-title text-lg">{walls.length} walls selected</div>
        <SecondaryText small>Changes apply to every selected wall. Use the toolbar over the plan to move, rotate, flip, duplicate, join or extract them.</SecondaryText>
        {walls.length > 0 && <>
          <Field label="Brick / block"><UnitSelect value={common('unit_code') ?? ''} unitTypes={unitTypes} disabled={readOnly} onChange={(code) => updateAll({ unit_code: code })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Height"><LengthInput value={common('height_mm') ?? null} placeholder="mixed" disabled={readOnly} onChange={(mm) => mm && mm > 50 && updateAll({ height_mm: mm }, 'group-height')} /></Field>
            <Field label="Wythes"><InputNumber min={1} max={3} value={common('wythes') ?? null} placeholder="mixed" disabled={readOnly} className="!w-full" onChange={(value) => value && updateAll({ wythes: value })} /></Field>
          </div>
          <Field label="Bond"><Select value={common('bond')} placeholder="mixed" disabled={readOnly} options={bondOptions} onChange={(bond: BondPattern) => updateAll({ bond })} /></Field>
          <Field label="Wall type"><Select value={common('kind')} placeholder="mixed" disabled={readOnly} options={kindOptions} onChange={(kind: WallKind) => updateAll({ kind })} /></Field>
          <SecondaryText small>Total length {units.length(walls.reduce((sum, wall) => sum + wallLength(wall), 0))}.</SecondaryText>
        </>}
      </div>
    )
  }

  if (selection?.kind === 'wall') {
    const wall = design.walls.find((item) => item.id === selection.id)
    if (!wall) return null
    const unit = unitFor(unitTypes, wall.unit_code)
    const start: Point = { x: wall.x1, y: wall.y1 }
    return (
      <div className="flex flex-col gap-3">
        <div className="display-title text-lg">Wall {wall.id.toUpperCase()} <span className="text-sm font-normal normal-case opacity-60">· {design.floors.find((floor) => floor.id === wall.floor_id)?.name}</span></div>
        <Field label="Length" hint={`Starts at ${units.length(start.x)}, ${units.length(start.y)} · the end point moves`}>
          <LengthInput value={wallLength(wall)} disabled={readOnly} onChange={(mm) => mm && mm > 50 && commit((current) => setWallLength(current, wall.id, mm), `length-${wall.id}`)} />
        </Field>
        <Field label="Height"><LengthInput value={wall.height_mm} disabled={readOnly} onChange={(mm) => mm && mm > 50 && updateWall(wall.id, { height_mm: mm }, `height-${wall.id}`)} /></Field>
        <Field label="Brick / block"><UnitSelect value={wall.unit_code} unitTypes={unitTypes} disabled={readOnly} onChange={(code) => updateWall(wall.id, { unit_code: code })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Wythes"><InputNumber min={1} max={3} value={wall.wythes} disabled={readOnly} className="!w-full" onChange={(value) => value && updateWall(wall.id, { wythes: value })} /></Field>
          <Field label="Thickness"><div className="num pt-1">{units.length(thicknessOf(wall, unitTypes), 'short')}</div></Field>
        </div>
        <Field label="Bond"><Select value={wall.bond} disabled={readOnly} options={bondOptions} onChange={(bond: BondPattern) => updateWall(wall.id, { bond })} /></Field>
        <Field label="Wall type"><Select value={wall.kind} disabled={readOnly} options={kindOptions} onChange={(kind: WallKind) => updateWall(wall.id, { kind })} /></Field>
        <SecondaryText small>Unit {units.length(unit.length_mm, 'short')} × {units.length(unit.height_mm, 'short')} with {units.length(unit.joint_mm, 'short')} joints.</SecondaryText>
        <div className="flex flex-col gap-2 rounded-md border border-neutral-400/30 p-2">
          <span className="text-xs font-semibold opacity-70">Split this wall</span>
          <div className="flex gap-2">
            <Button size="small" disabled={readOnly} onClick={() => split(wall.id, wallLength(wall) / 2)}>At the middle</Button>
            <LengthInput size="small" value={splitAt} placeholder="distance from start" disabled={readOnly} onChange={setSplitAt} aria-label="Split distance from the wall start" />
            <Button size="small" disabled={readOnly || !splitAt} onClick={() => splitAt && split(wall.id, splitAt)}>Split</Button>
          </div>
          <SecondaryText small>Or use the Split tool (S) and click the wall. Doors and windows stay with their piece.</SecondaryText>
        </div>
        {deleteButton('wall')}
      </div>
    )
  }

  if (selection?.kind === 'opening') {
    const opening = design.openings.find((item) => item.id === selection.id)
    const wall = opening && design.walls.find((item) => item.id === opening.wall_id)
    if (!opening || !wall) return null
    return (
      <div className="flex flex-col gap-3">
        <div className="display-title text-lg">Opening on wall {wall.id.toUpperCase()}</div>
        <Field label="Type"><Select value={opening.type} disabled={readOnly} options={openingOptions} onChange={(type: OpeningType) => updateOpening(opening.id, { type })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Width"><LengthInput value={opening.width_mm} disabled={readOnly} onChange={(mm) => mm && mm > 50 && updateOpening(opening.id, { width_mm: mm }, `width-${opening.id}`)} /></Field>
          <Field label="Height"><LengthInput value={opening.height_mm} disabled={readOnly} onChange={(mm) => mm && mm > 50 && updateOpening(opening.id, { height_mm: mm }, `height-${opening.id}`)} /></Field>
          <Field label="Sill height"><LengthInput value={opening.sill_mm} disabled={readOnly} onChange={(mm) => mm != null && updateOpening(opening.id, { sill_mm: mm }, `sill-${opening.id}`)} /></Field>
          <Field label="From wall start"><LengthInput value={opening.offset_mm} disabled={readOnly} onChange={(mm) => mm != null && updateOpening(opening.id, { offset_mm: mm }, `offset-${opening.id}`)} /></Field>
        </div>
        <SecondaryText small>Head at {units.length(opening.sill_mm + opening.height_mm)}. Wall {wall.id.toUpperCase()} is {units.length(wallLength(wall))} long.</SecondaryText>
        {deleteButton('opening')}
      </div>
    )
  }

  if (selection?.kind === 'label') {
    const label = design.labels.find((item) => item.id === selection.id)
    if (!label) return null
    return (
      <div className="flex flex-col gap-3">
        <div className="display-title text-lg">Room label</div>
        <Field label="Text"><Input value={label.text} disabled={readOnly} autoFocus
          onChange={(event) => commit((current) => ({ ...current, labels: current.labels.map((item) => (item.id === label.id ? { ...item, text: event.target.value } : item)) }), `label-${label.id}`)} /></Field>
        {deleteButton('label')}
      </div>
    )
  }

  const settings = design.settings
  const roof = design.roof
  /** Changes a design-wide setting. */
  const updateSettings = (changes: Partial<Design['settings']>, mergeKey?: string) => commit((current) => ({ ...current, settings: { ...current.settings, ...changes } }), mergeKey)
  /** Changes the roof. */
  const updateRoof = (changes: Partial<DesignRoof>, mergeKey?: string) => commit((current) => ({ ...current, roof: { ...current.roof, ...changes } }), mergeKey)
  /** Changes one floor; a new wall height also applies to that floor's walls that had the old height. */
  const updateFloor = (floorId: string, changes: Partial<DesignFloor>, mergeKey?: string) => commit((current) => {
    const before = current.floors.find((floor) => floor.id === floorId)
    const walls = changes.height_mm && before
      ? current.walls.map((wall) => (wall.floor_id === floorId && Math.abs(wall.height_mm - before.height_mm) < 1 ? { ...wall, height_mm: changes.height_mm! } : wall))
      : current.walls
    return { ...current, walls, floors: current.floors.map((floor) => (floor.id === floorId ? { ...floor, ...changes } : floor)) }
  }, mergeKey)
  /** Adds a floor on top and switches the plan to it. */
  const addFloor = () => {
    const { floorId } = addFloorOnTop(design)
    commit((current) => addFloorOnTop(current).design)
    onActiveFloorChange(floorId)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="display-title text-lg">Design settings</div>
      <SecondaryText small>New walls use these. Select a wall, opening or label on the plan to edit it.</SecondaryText>
      <Field label="Default brick / block"><UnitSelect value={settings.default_unit_code} unitTypes={unitTypes} disabled={readOnly} onChange={(code) => updateSettings({ default_unit_code: code })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Wall height"><LengthInput value={settings.default_height_mm} disabled={readOnly} onChange={(mm) => mm && mm > 50 && updateSettings({ default_height_mm: mm }, 'default-height')} /></Field>
        <Field label="Wythes"><InputNumber min={1} max={3} value={settings.default_wythes} disabled={readOnly} className="!w-full" onChange={(value) => value && updateSettings({ default_wythes: value })} /></Field>
      </div>
      <Field label="Bond"><Select value={settings.default_bond} disabled={readOnly} options={bondOptions} onChange={(bond: BondPattern) => updateSettings({ default_bond: bond })} /></Field>
      <Button disabled={readOnly || !design.walls.length}
              onClick={() => commit((current) => ({ ...current, walls: current.walls.map((wall) => (wall.kind === 'interior' ? wall : { ...wall, unit_code: settings.default_unit_code, height_mm: settings.default_height_mm, bond: settings.default_bond, wythes: settings.default_wythes })) }))}>
        Apply to all non-interior walls
      </Button>
      <Field label="Grid">
        <Select value={settings.grid_mm} disabled={readOnly} onChange={(grid: number) => updateSettings({ grid_mm: grid })}
                options={GRID_OPTIONS_MM.map((grid) => ({ value: grid, label: units.length(grid, 'short') }))} />
      </Field>
      <div className="flex items-center justify-between gap-2"><span className="text-sm">Snap lengths to brick module</span>
        <Switch checked={settings.snap_to_module} disabled={readOnly} onChange={(checked) => updateSettings({ snap_to_module: checked })} /></div>
      <div className="flex items-center justify-between gap-2"><span className="text-sm">Auto-join straight continuations</span>
        <Switch checked={!!(settings as DesignerSettings).auto_join} disabled={readOnly} onChange={(checked) => updateSettings({ auto_join: checked } as Partial<Design['settings']>)} /></div>
      <div className="flex items-center justify-between gap-2"><span className="text-sm">Ground floor slab</span>
        <Switch checked={settings.show_slab} disabled={readOnly} onChange={(checked) => updateSettings({ show_slab: checked })} /></div>

      <div className="display-title mt-3 text-lg">Floors</div>
      <SecondaryText small>Bottom to top. Each floor stands on the slab of the floor below; click a floor to edit its plan.</SecondaryText>
      {design.floors.map((floor, index) => (
        <FloorRow key={floor.id} floor={floor} active={floor.id === activeFloorId} readOnly={readOnly} onActivate={() => onActiveFloorChange(floor.id)}
                  isTop={index === design.floors.length - 1} isOnly={design.floors.length === 1}
                  onChange={(changes, mergeKey) => updateFloor(floor.id, changes, mergeKey)}
                  onRemove={() => { commit((current) => removeTopFloor(current)); onActiveFloorChange(design.floors[Math.max(0, index - 1)].id) }} />
      ))}
      <Button icon={<AddIcon />} disabled={readOnly} onClick={addFloor}>Add floor on top</Button>
      <SecondaryText small>A new floor copies the exterior walls of the floor below (no openings), ready for its own doors and windows.</SecondaryText>

      <div className="display-title mt-3 text-lg">Roof</div>
      <Field label="Type">
        <Select value={roof.type} disabled={readOnly} options={roofTypeOptions} onChange={(type: RoofType) => updateRoof({ type })} />
      </Field>
      {roof.type !== 'none' && <>
        <div className="grid grid-cols-2 gap-3">
          {roof.type !== 'flat' && (
            <Field label="Pitch"><InputNumber min={3} max={60} value={roof.pitch_deg} disabled={readOnly} className="!w-full" suffix="°"
                                              onChange={(value) => value != null && updateRoof({ pitch_deg: value }, 'roof-pitch')} /></Field>
          )}
          <Field label="Overhang"><LengthInput scale="short" value={roof.overhang_mm} disabled={readOnly} onChange={(mm) => mm != null && updateRoof({ overhang_mm: mm }, 'roof-overhang')} /></Field>
          {roof.type === 'flat' && (
            <Field label="Slab thickness"><LengthInput scale="short" value={roof.slab_mm} disabled={readOnly} onChange={(mm) => mm && mm > 20 && updateRoof({ slab_mm: mm }, 'roof-slab')} /></Field>
          )}
        </div>
        {roof.type !== 'flat' && <>
          <Field label="Covering" hint={coveringOptions.length ? undefined : 'Add roofing materials to the price book to choose one.'}>
            <Select value={roof.covering_code} disabled={readOnly} options={coveringOptions} onChange={(code: string) => updateRoof({ covering_code: code })} />
          </Field>
          <Field label="Ridge direction">
            <Segmented block value={roof.ridge_axis} disabled={readOnly} onChange={(axis) => updateRoof({ ridge_axis: axis as DesignRoof['ridge_axis'] })}
                       options={[{ value: 'auto', label: 'Long side' }, { value: 'x', label: 'Across' }, { value: 'y', label: 'Front to back' }]} />
          </Field>
        </>}
        <SecondaryText small>The roof covers the top floor's exterior walls. It shows in 3D when the build slider is at 100%.</SecondaryText>
      </>}
    </div>
  )
}

/** One floor in the Floors list: name, wall height, slab, select / remove. */
function FloorRow({ floor, active, isTop, isOnly, readOnly, onActivate, onChange, onRemove }: {
  floor: DesignFloor; active: boolean; isTop: boolean; isOnly: boolean; readOnly: boolean
  onActivate: () => void; onChange: (changes: Partial<DesignFloor>, mergeKey?: string) => void; onRemove: () => void
}) {
  return (
    <div className={`flex flex-col gap-2 rounded-md border p-2 ${active ? 'border-brick' : 'border-neutral-400/30'}`}>
      <div className="flex items-center gap-2">
        <Button size="small" type={active ? 'primary' : 'default'} onClick={onActivate}>{active ? 'Editing' : 'Edit'}</Button>
        <Input size="small" value={floor.name} disabled={readOnly} onChange={(event) => onChange({ name: event.target.value }, `floor-name-${floor.id}`)} aria-label="Floor name" />
        {isTop && !isOnly && (
          <Popconfirm title={`Remove ${floor.name} and everything on it?`} okText="Remove" onConfirm={onRemove} disabled={readOnly}>
            <Button size="small" danger icon={<DeleteIcon />} disabled={readOnly} aria-label={`Remove ${floor.name}`} />
          </Popconfirm>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Wall height"><LengthInput size="small" value={floor.height_mm} disabled={readOnly} onChange={(mm) => mm && mm > 300 && onChange({ height_mm: mm }, `floor-height-${floor.id}`)} /></Field>
        <Field label="Slab above"><LengthInput size="small" scale="short" value={floor.slab_mm} disabled={readOnly} onChange={(mm) => mm != null && onChange({ slab_mm: mm }, `floor-slab-${floor.id}`)} /></Field>
      </div>
    </div>
  )
}
