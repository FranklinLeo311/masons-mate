/**
 * Home designer workspace: toolbar (floor switcher, tools, undo/redo, zoom, dimensions, Plan | 3D | Plan + 3D | Elevation,
 * more menu, print, add to estimate, save), the plan editor of the active floor with a floating selection toolbar,
 * the 3D brick-by-brick view of the whole house or the elevation of one wall, and a right panel with properties (incl.
 * floors and roof), the room library and the live take-off (with a Selection card).
 * Editing like a professional CAD tool: multi-select (Shift+click, box, double-click connected, Ctrl+A), move / rotate /
 * flip / duplicate / copy-paste (also onto another floor or into another design) / delete a selection, split and join
 * walls, extract a selection into its own design, insert another design, duplicate the design for variants.
 * Keyboard shortcuts are listed in the "?" popover. Saved v1 designs are upgraded to v2 on load; saves send v2.
 * Performance: the 3D view gets a deferred copy of the design and only the single selected wall as a highlight, so
 * selection changes never rebuild bricks; the plan and panels are memoised behind stable callbacks.
 */
import { useQueryClient } from '@tanstack/react-query'
import { App, Button, Drawer, Dropdown, Grid, Input, Popover, Segmented, Select, Tabs, Tag, Tooltip } from 'antd'
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { postData, putData } from '../../api/client'
import { queryKeys, useUnitTypes } from '../../api/hooks'
import type { Design, DesignDetail, EstimateItem, RoomPreset } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import AddToEstimateModal from '../../components/AddToEstimateModal'
import {
  AddToEstimateIcon, BackIcon, ErrorAlert, FitIcon, IconButton, LabelToolIcon, LoadingState, PanelToggle, PlanIcon, PrintIcon, RedoIcon, SaveIcon,
  SelectToolIcon, SettingsIcon, UndoIcon, View3dIcon, WallToolIcon, ZoomInIcon, ZoomOutIcon,
} from '../../components/ui'
import { isTextEntryTarget } from '../../utils/keyboard'
import { readStored, writeStored } from '../../utils/storage'
import { useApiAction } from '../../utils/notify'
import { useDesign, useDesignTakeoff, useProjectOptions } from './designApi'
import {
  addFloorOnTop, clipOf, groupOf, isEmptyGroup, joinWalls, mirrorGroup, normalizeDesign, pasteClip, removeGroup, rotateGroup90, rotatePreset,
  type DesignClip, type GroupIds, type SelectionItem,
} from './designModel'
import ElevationView from './ElevationView'
import ExtractDesignModal from './ExtractDesignModal'
import GroupToolbar, { type GroupAction } from './GroupToolbar'
import {
  AddFloorIcon, DimensionsIcon, DoorToolIcon, DuplicateIcon, ElevationIcon, ExtractIcon, GateToolIcon, InsertDesignIcon, MeasureToolIcon, MoreIcon,
  RoomToolIcon, ShortcutsIcon, SplitToolIcon, SplitViewIcon, WindowToolIcon,
} from './icons'
import InsertDesignModal from './InsertDesignModal'
import PlanEditor, { type DesignerTool, type ViewCommand } from './PlanEditor'
import PrintPlanSheet from './PrintPlanSheet'
import PropertiesPanel from './PropertiesPanel'
import RoomsPanel from './RoomsPanel'
import TakeoffPanel from './TakeoffPanel'
import { useDesignHistory } from './useDesignHistory'

const HouseViewer = lazy(() => import('./three/HouseViewer'))

type ViewMode = 'plan' | '3d' | 'split' | 'elevation'

const TOOL_KEYS: Record<string, DesignerTool> = { v: 'select', w: 'wall', s: 'split', m: 'measure', d: 'door', n: 'window', g: 'gate', t: 'label' }
/** How far a duplicate lands from its original (mm). */
const DUPLICATE_OFFSET_MM = 609.6
const DIMENSIONS_KEY = 'mm.designer.dimensions'

/** Clipboard shared by every open design (copy in one design, paste into another). */
let clipboard: DesignClip | null = null

/** Shortcut list for the "?" popover. */
const SHORTCUTS: [string, string][] = [
  ['V / W / S / M', 'Select · Wall · Split · Measure'], ['D / N / G / T', 'Door · Window · Gate · Label'],
  ['Shift+click', 'Add to / remove from the selection'], ['Drag empty space', 'Box-select'], ['Double-click a wall', 'Select connected walls'],
  ['Ctrl+A', 'Select everything on this floor'], ['Drag a wall', 'Move it sideways (corners follow)'], ['Drag a selection', 'Move it (grid-snapped)'],
  ['R', 'Rotate selection / room / inserted design 90°'], ['F / Shift+F', 'Flip left-right / top-bottom'], ['J', 'Join selected walls'],
  ['Ctrl+D', 'Duplicate'], ['Ctrl+C / Ctrl+V', 'Copy / paste (onto the floor you are editing)'], ['Del', 'Delete selection'],
  ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+S', 'Save'], ['Esc', 'Back to Select / clear selection'],
  ['Middle- or right-drag, Space+drag', 'Pan'], ['Wheel', 'Zoom'], ['Shift (drawing)', 'Any angle'],
]

/** True when the key event comes from a text field (shortcuts are ignored there; radio / toolbar focus is not typing). */
const isTyping = (event: KeyboardEvent) => isTextEntryTarget(event.target)

/** Serialised save state, used to tell whether there are unsaved changes. */
const snapshotOf = (design: Design, name: string, projectId: string | null) => JSON.stringify({ design, name, projectId })

/** Loads the design and renders the workspace once it is here. */
export default function DesignerPage() {
  const { designId } = useParams()
  const { data, isLoading, error } = useDesign(designId)
  if (isLoading) return <LoadingState fill />
  if (error || !data) return <div className="page"><ErrorAlert title="This design could not be loaded." /></div>
  return <DesignerWorkspace key={data.public_id} detail={data} />
}

/** The editing workspace for one loaded design. */
function DesignerWorkspace({ detail }: { detail: DesignDetail }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const runAction = useApiAction()
  const { message, modal } = App.useApp()
  const { can } = useAuth()
  const readOnly = !can('designs:write')
  const screens = Grid.useBreakpoint()
  const isCompact = !screens.lg
  const unitTypes = useUnitTypes()
  const { data: projectOptions } = useProjectOptions()
  const initialDesign = useMemo(() => normalizeDesign(detail.design), [detail.design])
  const history = useDesignHistory(initialDesign)
  const { design, commit, preview, finishPreview, undo, redo } = history
  // the 3D view follows the design at lower priority, so drawing / typing never waits for the brick rebuild
  const deferredDesign = useDeferredValue(design)
  const designRef = useRef(design)
  designRef.current = design

  const [name, setName] = useState(detail.name)
  const [projectId, setProjectId] = useState<string | null>(detail.project_id)
  const [savedSnapshot, setSavedSnapshot] = useState(() => snapshotOf(initialDesign, detail.name, detail.project_id))
  const [saving, setSaving] = useState(false)
  const [tool, setTool] = useState<DesignerTool>('select')
  const [selected, setSelected] = useState<SelectionItem[]>([])
  const [viewMode, setViewMode] = useState<ViewMode>(() => (window.innerWidth < 992 ? 'plan' : 'split'))
  const [viewCommand, setViewCommand] = useState<ViewCommand | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelTab, setPanelTab] = useState('properties')
  const [estimateItems, setEstimateItems] = useState<EstimateItem[] | null>(null)
  const [activeFloorId, setActiveFloorId] = useState(initialDesign.floors[0].id)
  const [roomPreset, setRoomPreset] = useState<RoomPreset | null>(null)
  const [quarterTurns, setQuarterTurns] = useState(0)
  const [insertSource, setInsertSource] = useState<{ design: Design; name: string } | null>(null)
  const [insertTurns, setInsertTurns] = useState(0)
  const [insertPickerOpen, setInsertPickerOpen] = useState(false)
  const [extractOpen, setExtractOpen] = useState(false)
  const [printSnapshot, setPrintSnapshot] = useState<string | null | undefined>(undefined)
  const [showDimensions, setShowDimensions] = useState(() => readStored(DIMENSIONS_KEY) !== 'off')

  // keep the active floor valid (undo can remove a floor)
  const floorId = design.floors.some((floor) => floor.id === activeFloorId) ? activeFloorId : design.floors[0].id
  const rotatedRoom = useMemo(() => (roomPreset ? rotatePreset(roomPreset, quarterTurns) : null), [roomPreset, quarterTurns])
  // drop selected items that no longer exist (after undo / delete)
  const liveSelected = useMemo(() => selected.filter((item) => (item.kind === 'wall' ? design.walls : item.kind === 'label' ? design.labels : design.openings).some((entry) => entry.id === item.id)), [selected, design])
  const group = useMemo(() => groupOf(liveSelected), [liveSelected])
  const selectedWallIds = group.wallIds
  const singleWallId = liveSelected.length === 1 && liveSelected[0].kind === 'wall' ? liveSelected[0].id : null
  const canJoin = useMemo(() => selectedWallIds.length > 1 && !joinWalls(design, selectedWallIds).error, [design, selectedWallIds])

  const takeoffQuery = useDesignTakeoff(design)
  const takeoff = design.walls.length ? takeoffQuery.data : undefined
  const dirty = snapshotOf(design, name, projectId) !== savedSnapshot
  const warningWallIds = useMemo(() => new Set((takeoff?.walls ?? []).filter((wall) => wall.warnings.length).map((wall) => wall.wall_id)), [takeoff])
  const unitCount = (takeoff?.units_by_type ?? []).reduce((sum, unitType) => sum + unitType.units_before_waste, 0)
  const elevationRow = takeoff?.walls.find((row) => row.wall_id === singleWallId)
  const jobLabel = projectOptions?.find((option) => option.value === projectId)?.label ?? null

  /** Saves name, job and plan (always as a v2 design). */
  const save = useCallback(async () => {
    if (readOnly) return
    setSaving(true)
    const saved = await runAction(() => putData<DesignDetail>(`/designs/${detail.public_id}`, { name: name.trim() || 'Untitled design', project_id: projectId, design }), 'Design saved')
    setSaving(false)
    if (!saved) return
    setSavedSnapshot(snapshotOf(design, name, projectId))
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
    if (projectId) queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) })
  }, [readOnly, runAction, detail.public_id, name, projectId, design, queryClient])

  /** Replaces the selection; showing a single item's properties. */
  const select = useCallback((items: SelectionItem[]) => { setSelected(items); if (items.length) setPanelTab((tab) => (tab === 'rooms' ? 'properties' : tab)) }, [])
  /** Selects a wall from 3D or the take-off table, switching the plan to that wall's floor. */
  const selectWall = useCallback((wallId: string) => {
    const wall = designRef.current.walls.find((item) => item.id === wallId)
    if (wall) setActiveFloorId(wall.floor_id)
    setSelected([{ kind: 'wall', id: wallId }])
  }, [])
  /** Back to the Select tool (after a label is placed). */
  const toSelectTool = useCallback(() => setTool('select'), [])
  /** Switches the floor being edited (clears the selection, which belongs to the old floor). */
  const changeFloor = useCallback((nextFloorId: string) => { setActiveFloorId(nextFloorId); setSelected([]) }, [])
  /** Picks a room from the library and arms the Room tool. */
  const pickRoom = useCallback((preset: RoomPreset) => { setRoomPreset(preset); setQuarterTurns(0); setTool('room') }, [])
  /** Turns the room being placed by 90°. */
  const rotateRoom = useCallback(() => setQuarterTurns((turns) => (turns + 1) % 4), [])
  /** Shows a short warning message. */
  const showMessage = useCallback((text: string) => { message.warning(text) }, [message])
  /** After an inserted design is placed: back to Select with the new walls selected. */
  const onInserted = useCallback((placed: GroupIds) => {
    setInsertSource(null); setTool('select')
    setSelected([...placed.wallIds.map((id) => ({ kind: 'wall' as const, id })), ...placed.labelIds.map((id) => ({ kind: 'label' as const, id }))])
  }, [])
  /** Opens "Add to estimate" with the given lines (the whole take-off when null). */
  const openEstimate = useCallback((items: EstimateItem[] | null) => setEstimateItems(items ?? []), [])
  /** Adds a floor on top (copying the exterior walls) and edits it. */
  const addFloor = useCallback(() => {
    const { floorId: newFloorId } = addFloorOnTop(designRef.current)
    commit((current) => addFloorOnTop(current).design)
    changeFloor(newFloorId)
  }, [commit, changeFloor])

  /** Selection of a pasted / duplicated group. */
  const selectGroup = (pasted: GroupIds) => setSelected([...pasted.wallIds.map((id) => ({ kind: 'wall' as const, id })), ...pasted.labelIds.map((id) => ({ kind: 'label' as const, id }))])

  /** Runs one selection action (toolbar or shortcut); each is one undo step. */
  const runGroupAction = (action: GroupAction) => {
    if (action === 'copy') {
      if (isEmptyGroup(group)) return
      clipboard = clipOf(design, group)
      message.success(`Copied ${clipboard.walls.length} walls — paste with Ctrl+V on any floor or design`)
      return
    }
    if (readOnly) return
    if (action === 'extract') { if (selectedWallIds.length) setExtractOpen(true); return }
    if (action === 'delete') {
      const openingIds = new Set(liveSelected.filter((item) => item.kind === 'opening').map((item) => item.id))
      commit((current) => { const removed = removeGroup(current, group); return { ...removed, openings: removed.openings.filter((opening) => !openingIds.has(opening.id)) } })
      setSelected([])
      return
    }
    if (isEmptyGroup(group)) return
    if (action === 'rotate') commit((current) => rotateGroup90(current, group))
    if (action === 'flipHorizontal') commit((current) => mirrorGroup(current, group, 'horizontal'))
    if (action === 'flipVertical') commit((current) => mirrorGroup(current, group, 'vertical'))
    if (action === 'join') {
      const result = joinWalls(design, selectedWallIds)
      if (result.error) { message.warning(result.error); return }
      commit(() => result.design)
      setSelected([{ kind: 'wall', id: selectedWallIds[0] }])
    }
    if (action === 'duplicate') {
      const pasted = pasteClip(design, clipOf(design, group), floorId, DUPLICATE_OFFSET_MM, DUPLICATE_OFFSET_MM)
      commit(() => pasted.design)
      selectGroup(pasted.group)
    }
  }

  /** Pastes the clipboard onto the active floor (in place on another floor, offset on the same one). */
  const paste = () => {
    if (!clipboard || readOnly) return
    const sameFloor = clipboard.walls.some((wall) => wall.floor_id === floorId && design.walls.some((existing) => existing.x1 === wall.x1 && existing.y1 === wall.y1 && existing.floor_id === floorId))
    const offset = sameFloor ? DUPLICATE_OFFSET_MM : 0
    const pasted = pasteClip(design, clipboard, floorId, offset, offset)
    commit(() => pasted.design)
    selectGroup(pasted.group)
    message.success(`Pasted ${clipboard.walls.length} walls onto ${design.floors.find((floor) => floor.id === floorId)?.name}`)
  }

  /** Makes a copy of the whole design (Option A / Option B) and offers to open it. */
  const duplicateDesign = async () => {
    const copy = await runAction(() => postData<DesignDetail>(`/designs/${detail.public_id}/duplicate`, {}), (created) => `${created.name} created`)
    if (!copy) return
    queryClient.invalidateQueries({ queryKey: queryKeys.designs })
    modal.confirm({ title: `${copy.name} created`, content: dirty ? 'The copy is of the last saved version; save this design first to include your latest changes.' : 'Edit the copy to compare options.',
                    okText: 'Open the copy', cancelText: 'Stay here', onOk: () => navigate(`/designs/${copy.public_id}`) })
  }

  /** Opens the print sheet, taking a snapshot of the 3D view when it is on screen. */
  const openPrint = () => {
    const canvas = document.querySelector('[data-house-canvas] canvas') as HTMLCanvasElement | null
    let snapshot: string | null = null
    try { snapshot = canvas ? canvas.toDataURL('image/png') : null } catch { snapshot = null }
    setPrintSnapshot(snapshot)
  }

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // Keyboard shortcuts (see SHORTCUTS).
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  keyHandlerRef.current = (event: KeyboardEvent) => {
    const control = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (control && key === 's') { event.preventDefault(); save(); return }
    if (isTyping(event)) return
    if (control && key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); return }
    if (control && (key === 'y' || (key === 'z' && event.shiftKey))) { event.preventDefault(); redo(); return }
    if (control && key === 'a') {
      event.preventDefault()
      setTool('select')
      setSelected([...design.walls.filter((wall) => wall.floor_id === floorId).map((wall) => ({ kind: 'wall' as const, id: wall.id })),
                   ...design.labels.filter((label) => label.floor_id === floorId).map((label) => ({ kind: 'label' as const, id: label.id }))])
      return
    }
    if (control && key === 'c') { runGroupAction('copy'); return }
    if (control && key === 'v') { event.preventDefault(); paste(); return }
    if (control && key === 'd') { event.preventDefault(); runGroupAction('duplicate'); return }
    if (control || event.altKey) return
    if ((event.key === 'Delete' || event.key === 'Backspace') && liveSelected.length && !readOnly) { event.preventDefault(); runGroupAction('delete'); return }
    if (event.key === 'Escape') {
      if (tool !== 'select') { setTool('select'); setRoomPreset(null); setInsertSource(null) } else setSelected([])
      return
    }
    if (key === 'r') {
      if (tool === 'room') rotateRoom()
      else if (tool === 'insert') setInsertTurns((turns) => (turns + 1) % 4)
      else runGroupAction('rotate')
      return
    }
    if (key === 'f' && !isEmptyGroup(group)) { runGroupAction(event.shiftKey ? 'flipVertical' : 'flipHorizontal'); return }
    if (key === 'j') { runGroupAction('join'); return }
    const shortcut = TOOL_KEYS[key]
    if (shortcut && !readOnly) setTool(shortcut)
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  /** Sends a zoom / fit command to the plan. */
  const command = (type: ViewCommand['type']) => setViewCommand({ type, nonce: Date.now() })

  /** Tool picked on the toolbar; the Room tool opens the room library. */
  const onToolChange = (next: DesignerTool) => {
    setTool(next)
    if (next === 'room') { setPanelOpen(true); setPanelTab('rooms') }
  }
  /** Toggles the dimension strings (a viewing preference, not part of the design). */
  const toggleDimensions = () => setShowDimensions((current) => { writeStored(DIMENSIONS_KEY, current ? 'off' : 'on'); return !current })

  const toolOptions = [
    { value: 'select', icon: <SelectToolIcon />, label: 'Select' },
    { value: 'wall', icon: <WallToolIcon />, label: 'Wall' },
    { value: 'split', icon: <SplitToolIcon />, label: 'Split' },
    { value: 'room', icon: <RoomToolIcon />, label: 'Room' },
    { value: 'door', icon: <DoorToolIcon />, label: 'Door' },
    { value: 'window', icon: <WindowToolIcon />, label: 'Window' },
    { value: 'gate', icon: <GateToolIcon />, label: 'Gate' },
    { value: 'label', icon: <LabelToolIcon />, label: 'Label' },
    { value: 'measure', icon: <MeasureToolIcon />, label: 'Measure' },
  ].map((option) => ({ ...option, label: isCompact ? undefined : option.label, disabled: readOnly && option.value !== 'select' && option.value !== 'measure' }))

  const plan = (
    <div className="relative h-full w-full">
      <PlanEditor design={design} unitTypes={unitTypes} tool={tool} selected={liveSelected} onSelect={select} warningWallIds={warningWallIds}
                  commit={commit} preview={preview} finishPreview={finishPreview} viewCommand={viewCommand} onToolDone={toSelectTool}
                  activeFloorId={floorId} roomPreset={tool === 'room' ? rotatedRoom : null}
                  insertSource={tool === 'insert' ? insertSource?.design ?? null : null} insertTurns={insertTurns} onInserted={onInserted}
                  showDimensions={showDimensions} onMessage={showMessage} />
      {tool === 'select' && (liveSelected.length > 1 || selectedWallIds.length === 1) && (
        <div className="pointer-events-none absolute left-1/2 top-11 z-10 -translate-x-1/2">
          <GroupToolbar count={liveSelected.length} canJoin={canJoin} readOnly={readOnly} onAction={runGroupAction} />
        </div>
      )}
    </div>
  )
  const threeD = (
    <Suspense fallback={<LoadingState fill />}>
      <HouseViewer design={deferredDesign} unitTypes={unitTypes} unitCount={unitCount} selectedWallId={singleWallId} onSelectWall={selectWall} />
    </Suspense>
  )
  const elevation = <ElevationView design={design} wallId={singleWallId} unitTypes={unitTypes} row={elevationRow} />
  const panel = (
    <Tabs activeKey={panelTab} onChange={setPanelTab} className="px-3" items={[
      { key: 'properties', label: 'Properties', children: <div className="pb-6"><PropertiesPanel design={design} selected={liveSelected} commit={commit} onSelect={select} onMessage={showMessage}
                                                                                                  readOnly={readOnly} activeFloorId={floorId} onActiveFloorChange={changeFloor} /></div> },
      { key: 'rooms', label: 'Rooms', children: <div className="pb-6"><RoomsPanel selectedCode={tool === 'room' ? roomPreset?.code ?? null : null} quarterTurns={quarterTurns} readOnly={readOnly} onPick={pickRoom} onRotate={rotateRoom} /></div> },
      { key: 'takeoff', label: <span>Take-off{warningWallIds.size ? <Tag color="gold" className="!ml-1 !mr-0">{warningWallIds.size}</Tag> : null}</span>,
        children: <div className="pb-6"><TakeoffPanel takeoff={takeoff} loading={takeoffQuery.isFetching} error={takeoffQuery.error} selectedWallId={singleWallId} onSelectWall={selectWall}
                                                      selectedWallIds={selectedWallIds} onAddToEstimate={openEstimate} /></div> },
    ]} />
  )
  const moreMenu = {
    items: [
      { key: 'insert', icon: <InsertDesignIcon />, label: 'Insert design…', disabled: readOnly },
      { key: 'extract', icon: <ExtractIcon />, label: 'Extract selection to new design…', disabled: readOnly || !selectedWallIds.length },
      { key: 'duplicate', icon: <DuplicateIcon />, label: 'Duplicate design (Option B)', disabled: readOnly },
      { type: 'divider' as const },
      { key: 'paste', label: clipboard ? `Paste ${clipboard.walls.length} copied walls here (Ctrl+V)` : 'Paste (nothing copied yet)', disabled: readOnly || !clipboard },
    ],
    onClick: ({ key }: { key: string }) => {
      if (key === 'insert') setInsertPickerOpen(true)
      if (key === 'extract') setExtractOpen(true)
      if (key === 'duplicate') duplicateDesign()
      if (key === 'paste') paste()
    },
  }
  const shortcuts = (
    <div className="grid max-w-[460px] grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
      {SHORTCUTS.map(([keys, action]) => [<span key={`${keys}-k`} className="num font-semibold">{keys}</span>, <span key={`${keys}-a`}>{action}</span>])}
    </div>
  )

  return (
    <div className="flex flex-col" style={{ height: 'calc(100vh - 56px)' }}>
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-400/25 px-3 py-2">
        <IconButton tooltip="All designs" size="middle" type="text" icon={<BackIcon />} onClick={() => navigate('/designs')} />
        <Input variant="borderless" value={name} disabled={readOnly} onChange={(event) => setName(event.target.value)} className="!w-[220px] !px-1 !text-base !font-semibold" aria-label="Design name" />
        {dirty ? <Tag color="gold" className="!m-0">Unsaved</Tag> : <Tag className="!m-0">Saved</Tag>}
        <Select allowClear showSearch optionFilterProp="label" size="small" placeholder="Link to a job" className="min-w-[180px]" value={projectId ?? undefined}
                disabled={readOnly} onChange={(value) => setProjectId(value ?? null)} options={projectOptions ?? []} />
        <div className="flex items-center gap-1" aria-label="Floors">
          <Segmented size="small" value={floorId} onChange={(value) => changeFloor(String(value))}
                     options={[...design.floors].reverse().map((floor) => ({ value: floor.id, label: floor.name }))} />
          <IconButton tooltip="Add a floor on top" size="small" icon={<AddFloorIcon />} disabled={readOnly} onClick={addFloor} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented value={tool} onChange={(value) => onToolChange(value as DesignerTool)} options={toolOptions} />
          <IconButton tooltip="Undo (Ctrl+Z)" size="middle" icon={<UndoIcon />} disabled={!history.canUndo} onClick={undo} />
          <IconButton tooltip="Redo (Ctrl+Y)" size="middle" icon={<RedoIcon />} disabled={!history.canRedo} onClick={redo} />
          {viewMode !== '3d' && <>
            <IconButton tooltip="Zoom in" size="middle" icon={<ZoomInIcon />} onClick={() => command('in')} />
            <IconButton tooltip="Zoom out" size="middle" icon={<ZoomOutIcon />} onClick={() => command('out')} />
            <IconButton tooltip="Fit plan" size="middle" icon={<FitIcon />} onClick={() => command('fit')} />
            <IconButton tooltip={showDimensions ? 'Hide dimensions' : 'Show dimensions'} size="middle" type={showDimensions ? 'primary' : 'default'} icon={<DimensionsIcon />} onClick={toggleDimensions} aria-pressed={showDimensions} />
          </>}
          <Segmented value={viewMode} onChange={(value) => setViewMode(value as ViewMode)} options={[
            { value: 'plan', icon: <PlanIcon />, label: isCompact ? undefined : 'Plan' },
            { value: '3d', icon: <View3dIcon />, label: isCompact ? undefined : '3D' },
            ...(isCompact ? [] : [{ value: 'split', icon: <SplitViewIcon />, label: 'Plan + 3D' }]),
            { value: 'elevation', icon: <ElevationIcon />, label: isCompact ? undefined : 'Elevation' },
          ]} />
          <Dropdown menu={moreMenu} trigger={['click']}><Button icon={<MoreIcon />} aria-label="More design actions">{isCompact ? null : 'More'}</Button></Dropdown>
          <Popover content={shortcuts} title="Keyboard shortcuts" trigger="click" placement="bottomRight"><IconButton tooltip="Keyboard shortcuts" size="middle" icon={<ShortcutsIcon />} /></Popover>
          <Button icon={<PrintIcon />} onClick={openPrint} disabled={!design.walls.length}>{isCompact ? null : 'Print plan'}</Button>
          <Tooltip title={takeoff ? '' : 'Draw walls first'}>
            <Button icon={<AddToEstimateIcon />} disabled={!takeoff?.estimate_items.length || !can('estimates:write')} onClick={() => openEstimate(null)}>
              {isCompact ? null : 'Add to estimate'}</Button>
          </Tooltip>
          <Button type="primary" icon={<SaveIcon />} loading={saving} disabled={readOnly || !dirty} onClick={save}>Save</Button>
          {isCompact && <IconButton tooltip="Properties and take-off" size="middle" icon={<SettingsIcon />} onClick={() => setPanelOpen(true)} />}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className={`flex min-w-0 flex-1 ${isCompact ? 'flex-col' : 'flex-row'}`}>
          {viewMode !== '3d' && <div className="min-h-0 min-w-0 flex-1">{plan}</div>}
          {(viewMode === 'split' || viewMode === 'elevation') && <div className="w-px bg-neutral-400/30" />}
          {(viewMode === '3d' || viewMode === 'split') && <div className="min-h-0 min-w-0 flex-1">{threeD}</div>}
          {viewMode === 'elevation' && <div className="min-h-0 min-w-0 flex-1">{elevation}</div>}
        </div>
        {isCompact ? (
          <Drawer open={panelOpen && isCompact} onClose={() => setPanelOpen(false)} placement="right" size={360} styles={{ body: { padding: 0 } }} title={name}>{panel}</Drawer>
        ) : (
          <div className="relative flex shrink-0 border-l border-neutral-400/25" style={{ width: panelOpen ? 360 : 0 }}>
            <PanelToggle className="absolute -left-3 top-3 z-10" pointsTo={panelOpen ? 'right' : 'left'} label={panelOpen ? 'Hide panel' : 'Show panel'} onClick={() => setPanelOpen(!panelOpen)} />
            {panelOpen && <div className="w-full overflow-y-auto">{panel}</div>}
          </div>
        )}
      </div>
      <AddToEstimateModal open={estimateItems !== null} items={estimateItems?.length ? estimateItems : takeoff?.estimate_items ?? []} projectId={projectId}
                          suggestedTitle={name} onClose={() => setEstimateItems(null)} />
      <InsertDesignModal open={insertPickerOpen} currentDesignId={detail.public_id} onClose={() => setInsertPickerOpen(false)}
                         onPick={(source, sourceName) => { setInsertSource({ design: source, name: sourceName }); setInsertTurns(0); setInsertPickerOpen(false); setTool('insert'); message.info(`Click on the plan to place ${sourceName} · R rotates · Esc cancels`) }} />
      {extractOpen && <ExtractDesignModal open design={design} group={group} projectId={projectId} defaultName={`${name} – part`} commit={commit}
                                          onClose={() => setExtractOpen(false)} onDone={() => { setExtractOpen(false); setSelected([]) }} />}
      {printSnapshot !== undefined && <PrintPlanSheet open design={design} designName={name} jobLabel={jobLabel} unitTypes={unitTypes} takeoff={takeoff}
                                                       snapshot={printSnapshot} onClose={() => setPrintSnapshot(undefined)} />}
    </div>
  )
}
