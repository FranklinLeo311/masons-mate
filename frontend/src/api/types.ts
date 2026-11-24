/**
 * TypeScript shapes of the API (see docs/api-contract.md). All lengths in mm, areas m², volumes m³.
 */
import type { Permission } from '../config/app'

export interface User { id: number; email: string; full_name: string; role: string; permissions: Permission[]; is_active?: boolean; last_login_at?: string | null }

export interface Lookup { id: number; lookup_type: string; code: string; name: string; value_number: number | null; color: string | null; sort_order: number; is_active: boolean }

export type UnitCategory = 'brick' | 'block' | 'paver'
export interface UnitType {
  id: number; code: string; name: string; category: UnitCategory; region: string | null
  length_mm: number; height_mm: number; depth_mm: number; joint_mm: number; core_void_pct: number
  weight_kg: number | null; color_hex: string; price_each: number; units_per_day: number | null
  is_system: boolean; is_active: boolean; sort_order: number
}
export interface MortarType { code: string; cement_parts: number; lime_parts: number; sand_parts: number; strength_psi: number; strength_mpa: number; use_text: string; sort_order: number }
export interface Material { id: number; code: string; name: string; category: string; unit_code: string; price: number; bag_kg: number | null; piece_mm: number | null; is_active: boolean; sort_order: number }
export interface Setting { setting_key: string; setting_value: string | null; category: string; label: string; data_type: 'text' | 'number' | 'boolean' | 'select'; options: string | null; description: string | null; sort_order: number }

export interface Meta {
  settings: Record<string, string | number | boolean>
  lookups: Record<string, Lookup[]>
  unit_types: UnitType[]
  mortar_types: MortarType[]
  materials: Material[]
}

export interface Paged<T> { items: T[]; total: number }

/** A line ready to drop into an estimate (quantity already in the price-book unit). */
export interface EstimateItem { item_code: string | null; description: string; quantity: number; unit_code: string; unit_price: number; source: string }

/* ---------------------------------------------------------------- calculators */
export interface UnitDims { length_mm: number; height_mm: number; depth_mm: number; joint_mm: number; category: UnitCategory; core_void_pct: number }
export interface WallOpeningIn { name: string; width_mm: number; height_mm: number; quantity: number }
export interface WallCalcIn {
  length_mm: number; height_mm: number; wythes: number; unit_code?: string | null; unit?: UnitDims | null
  openings: WallOpeningIn[]; unit_waste_pct?: number; mortar_waste_pct?: number; mortar_type?: string
  grout_spacing_mm?: number; units_per_day?: number
}
export interface WallCalcOut {
  gross_m2: number; openings_m2: number; net_m2: number; units_per_m2: number; courses: number; course_height_mm: number
  units_before_waste: number; units_to_order: number; mortar_m3: number; premix_bags: number; masonry_cement_bags: number
  portland_bags: number; lime_bags: number; sand_t: number; ties: number; joint_reinf_runs: number; joint_reinf_m: number
  joint_reinf_pieces: number; grout_m3: number; mason_days: number; category: UnitCategory; unit: UnitDims & { name?: string; code?: string }
  notes: string[]; estimate_items: EstimateItem[]
}
export type ConcreteShape = 'slab' | 'footing' | 'column' | 'stairs'
export interface ConcreteCalcIn {
  shape: ConcreteShape; length_mm?: number; width_mm?: number; thickness_mm?: number; depth_mm?: number; diameter_mm?: number
  height_mm?: number; count?: number; steps?: number; rise_mm?: number; run_mm?: number; waste_pct?: number
  rebar?: { enabled: boolean; spacing_mm?: number; cover_mm?: number; bars?: number }
}
export interface ConcreteCalcOut {
  net_m3: number; total_m3: number; bags: { bag_kg: number; label: string; count: number }[]; readymix_m3: number; use_truck: boolean
  rebar_m: number; rebar_pieces: number; chairs: number; description: string; notes: string[]; estimate_items: EstimateItem[]
}
export interface MortarCalcOut {
  mortar_type: MortarType; cement_m3: number; lime_m3: number; sand_m3: number; portland_bags: number; lime_bags: number
  masonry_cement_bags: number; sand_t: number; notes: string[]
}
export interface WeatherOut { level: 'ok' | 'warn' | 'bad'; title: string; during: string[]; after: string[] }
export interface CoursingCalcIn {
  unit_code?: string | null; unit_height_mm: number; unit_length_mm: number; joint_mm: number; target_mm: number
  sill_mm?: number | null; head_mm?: number | null; wall_length_mm?: number | null
}
export interface CoursingCalcOut {
  course_height_mm: number; best_courses: number; best_height_mm: number; diff_mm: number; courses_per_m: number; step_label: string
  /** bed-joint change per course that lands the top exactly; ok when within 1/16 in (1.6 mm) */
  joint_adjust_mm: number; joint_adjust_ok: boolean; pole_spacing_mm: number
  landmarks: { name: string; height_mm: number; course: number; course_height_mm: number; adjust_mm: number }[]
  bond: { units: number; whole_units: number; cut_mm: number; works: boolean; shorter_mm: number; longer_mm: number; shorter_units: number; longer_units: number } | null
  pole: { course: number; height_mm: number; tag: string }[]
}
export interface PaversCalcIn {
  shape: 'rect' | 'circle' | 'area'; length_mm?: number; width_mm?: number; diameter_mm?: number; area_m2?: number; perimeter_mm?: number
  unit_code?: string | null; paver_length_mm: number; paver_width_mm: number; pattern_code: string; base_mm: number; sand_mm: number
}
export interface PaversCalcOut {
  area_m2: number; perimeter_m: number; waste_pct: number; pavers: number; area_with_waste_m2: number; base_m3: number; base_t: number
  sand_m3: number; sand_t: number; fabric_m2: number; edge_m: number; polysand_bags: number; mason_days: number
  notes: string[]; estimate_items: EstimateItem[]
}

/* ---------------------------------------------------------------- projects, take-offs */
export interface ProjectRow {
  public_id: string; name: string; client_name: string | null; site_address: string | null; status_code: string
  start_date: string | null; updated_at: string; design_count: number; estimate_count: number; estimate_total: number
}
export interface Project extends ProjectRow {
  client_phone: string | null; client_email: string | null; notes: string | null; created_at: string
  designs?: DesignRow[]; estimates?: EstimateRow[]; takeoffs?: TakeoffRow[]
}
export interface ProjectIn { name: string; client_name?: string | null; client_phone?: string | null; client_email?: string | null; site_address?: string | null; status_code?: string; start_date?: string | null; notes?: string | null }
export type CalculatorTool = 'wall' | 'concrete' | 'mortar' | 'coursing' | 'pavers'
export interface TakeoffRow { public_id: string; tool: CalculatorTool; title: string; created_at: string; project_id: string | null }
export interface TakeoffDetail extends TakeoffRow { inputs: Record<string, unknown>; results: Record<string, unknown> }

/* ---------------------------------------------------------------- designer */
export type BondPattern = 'running' | 'stack' | 'english' | 'flemish' | 'common'
export type WallKind = 'exterior' | 'interior' | 'garden' | 'retaining'
export type OpeningType = 'door' | 'window' | 'gate' | 'arch'
export interface DesignWall { id: string; x1: number; y1: number; x2: number; y2: number; height_mm: number; unit_code: string; wythes: number; bond: BondPattern; kind: WallKind; floor_id: string }
/** One storey, bottom to top: masonry wall height on it and the slab on top of it that the next floor stands on. */
export interface DesignFloor { id: string; name: string; height_mm: number; slab_mm: number }
export type RoofType = 'gable' | 'hip' | 'flat' | 'shed' | 'none'
/** Roof over the top floor's exterior walls; covering_code is a price-book material code. */
export interface DesignRoof { type: RoofType; pitch_deg: number; overhang_mm: number; covering_code: string; ridge_axis: 'auto' | 'x' | 'y'; slab_mm: number }
export type RoomSide = 'top' | 'right' | 'bottom' | 'left'
/** A ready-made room: rectangle, door and windows placed together (GET /room-presets). */
export interface RoomPreset {
  code: string; name: string; category: string; width_mm: number; depth_mm: number; wall_kind: WallKind
  door: { side: RoomSide; offset_mm: number; width_mm: number; height_mm: number } | null
  windows: { side: RoomSide; offset_mm: number; width_mm: number; height_mm: number; sill_mm: number }[]
  sort_order: number
}
export interface DesignOpening { id: string; wall_id: string; type: OpeningType; offset_mm: number; width_mm: number; height_mm: number; sill_mm: number }
export interface DesignLabel { id: string; text: string; x: number; y: number; floor_id: string }
export interface DesignSettings {
  default_height_mm: number; default_unit_code: string; default_bond: BondPattern; default_wythes: number; grid_mm: number
  snap_to_module: boolean; show_roof: boolean; roof_pitch_deg: number; show_slab: boolean
  /** join a newly drawn wall with a straight continuation; draw dimension strings on the plan */
  auto_join?: boolean; show_dimensions?: boolean
}
/** Design v2 (v1 designs are normalised on load: one ground floor, roof from settings.show_roof). */
export interface Design { version: 2; settings: DesignSettings; floors: DesignFloor[]; walls: DesignWall[]; openings: DesignOpening[]; labels: DesignLabel[]; roof: DesignRoof }
export interface DesignTemplate { code: string; name: string; description: string | null; design: Design }
export interface DesignRow { public_id: string; name: string; project_id: string | null; project_name: string | null; wall_count: number; unit_count: number; updated_at: string }
export interface DesignDetail { public_id: string; name: string; project_id: string | null; project_name: string | null; design: Design; updated_at: string }
export interface DesignTakeoff {
  walls: {
    wall_id: string; label: string; kind: WallKind; length_mm: number; height_mm: number; unit_code: string; unit_name: string; category: UnitCategory
    wythes: number; bond: BondPattern; gross_m2: number; openings_m2: number; net_m2: number; units: number; mortar_m3: number; courses: number
    course_height_mm: number; height_on_course: boolean; length_on_module: boolean; module_units: number; warnings: string[]
    /** story pole for this wall: whole courses, bed-joint change per course and mark spacing */
    whole_courses: number; bed_joint_adjust_mm: number; pole_spacing_mm: number
    floor_id: string; floor_name: string; base_mm: number
  }[]
  floors: { floor_id: string; name: string; elevation_mm: number; wall_count: number; units: number; floor_area_m2: number; slab_m3: number }[]
  roof: { type: RoofType; pitch_deg: number; plan_area_m2: number; surface_area_m2: number; ridge_m: number; hip_m: number; eaves_m: number; rake_m: number; covering_code: string; flat_slab_m3: number } | null
  openings: { opening_id: string; wall_id: string; type: OpeningType; width_mm: number; height_mm: number; sill_mm: number; lintel_mm: number; head_on_course: boolean; sill_on_course: boolean }[]
  units_by_type: { unit_code: string; unit_name: string; category: UnitCategory; color_hex: string; units_before_waste: number; units_to_order: number }[]
  totals: {
    wall_length_m: number; gross_m2: number; net_m2: number; mortar_m3: number; premix_bags: number; ties: number; joint_reinf_pieces: number
    lintel_m: number; lintel_count: number; footing_m3: number; slab_m3: number; floor_area_m2: number; mason_days: number; corner_count: number
    floor_count: number; roof_area_m2: number
  }
  warnings: string[]; estimate_items: EstimateItem[]
}

/* ---------------------------------------------------------------- estimates */
export interface EstimateRow {
  public_id: string; estimate_number: string; title: string; client_name: string | null; project_id: string | null; project_name: string | null
  estimate_date: string; status_code: string; total_amount: number; currency: string; updated_at: string
}
export interface EstimateLine { id?: number; sort_order?: number; item_code: string | null; description: string; quantity: number; unit_code: string; unit_price: number; source: string; line_total?: number }
export interface EstimateDetail extends EstimateRow {
  valid_until: string | null; markup_pct: number; tax_pct: number; notes: string | null; lines: EstimateLine[]
  totals: { subtotal: number; markup: number; tax: number; total: number }
  company: { name: string; phone: string; email: string; address: string }
}
export interface EstimateIn {
  title: string; client_name: string | null; project_id: string | null; estimate_date: string; valid_until: string | null; currency: string
  markup_pct: number; tax_pct: number; status_code: string; notes: string | null; lines: EstimateLine[]; remember_prices?: boolean
}

export interface Dashboard {
  active_projects: number; open_estimates: number; open_estimate_value: number; accepted_value: number; design_count: number; unit_type_count: number
  recent_projects: ProjectRow[]; recent_estimates: EstimateRow[]; pipeline: { status_code: string; name: string; color: string | null; count: number; value: number }[]
}
