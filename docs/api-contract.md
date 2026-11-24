# Mason's Mate — API contract

Backend: FastAPI on `http://127.0.0.1:8079`, every route under `/api`. Frontend (Vite, port 5175) proxies `/api`.
Auth: `Authorization: Bearer <access_token>`. Errors: `{ "detail": "message" }` (400/401/403/404/409).

**Units.** The API is metric everywhere: lengths `*_mm`, areas `*_m2`, volumes `*_m3`, weights `*_kg` / `*_t`.
The UI converts to and from imperial (ft-in, sq ft, cu yd, tons) for display. Prices are in the price book's own units.

## Roles and permissions
| role | permissions |
|---|---|
| admin | everything: `projects:read projects:write estimates:write designs:write catalog:write settings:write users:write` |
| estimator | everything except `settings:write`, `users:write` |
| viewer | `projects:read` |

## Auth
- `POST /auth/login` `{email, password}` → `{access_token, refresh_token, token_type, user}`
- `POST /auth/refresh` `{refresh_token}` → same shape
- `GET /auth/me` → `User {id, email, full_name, role, permissions: string[]}`
- `GET /users` (users:write) → `User[] + is_active, last_login_at`; `POST /users` `{email, full_name, role, password, is_active}`; `PUT /users/{id}` same (password optional)

## Boot data
`GET /meta` (any user) →
```
{
  settings: { [key]: string|number|boolean },        // typed values of brisk.app_settings
  lookups: { [lookup_type]: Lookup[] },              // Lookup {id, lookup_type, code, name, value_number, color, sort_order, is_active}
  unit_types: UnitType[],                            // active only
  mortar_types: MortarType[],
  materials: Material[]                              // active only
}
UnitType  {id, code, name, category: 'brick'|'block'|'paver', region, length_mm, height_mm, depth_mm, joint_mm,
           core_void_pct, weight_kg, color_hex, price_each, units_per_day, is_system, is_active, sort_order}
MortarType{code, cement_parts, lime_parts, sand_parts, strength_psi, strength_mpa, use_text, sort_order}
Material  {id, code, name, category, unit_code, price, bag_kg, piece_mm, is_active, sort_order}
```

## Catalog and settings
- `GET /unit-types?include_inactive=bool` → `UnitType[]`
- `POST /unit-types` (catalog:write) body `UnitTypeIn` (all UnitType fields except id/is_system; `code` optional → generated) → `UnitType`
- `PUT /unit-types/{id}` (catalog:write) `UnitTypeIn` → `UnitType`. System units can be edited (price, colour, productivity) but not renamed in code. Archive = `is_active:false`.
- `GET /materials?include_inactive=bool` → `Material[]`; `POST /materials`, `PUT /materials/{id}` (catalog:write)
- `GET /settings` (settings:write) → `Setting[] {setting_key, setting_value, category, label, data_type, options, description, sort_order}`
- `PUT /settings` (settings:write) `{values: {key: string}}` → `{updated: n}`
- `GET /lookups` → `Lookup[]` (incl. inactive); `POST /lookups`, `PUT /lookups/{id}` (settings:write)

## Calculators (stateless, any signed-in user)
Each returns `{ ..., notes: string[], estimate_items: EstimateItem[] }`.
`EstimateItem {item_code, description, quantity, unit_code, unit_price, source}` — already converted into the price-book unit (e.g. sand in `ton`).

`POST /calc/wall`
```
in:  {length_mm, height_mm, wythes=1, unit_code?, unit?: {length_mm,height_mm,depth_mm,joint_mm,category,core_void_pct},
      openings: [{name, width_mm, height_mm, quantity}], unit_waste_pct?, mortar_waste_pct?, mortar_type?,
      grout_spacing_mm=0 (0 none, 200 every cell, 400/600/800/1200 o.c.), units_per_day?}
out: {gross_m2, openings_m2, net_m2, units_per_m2, courses, course_height_mm, units_before_waste, units_to_order,
      mortar_m3, premix_bags, masonry_cement_bags, portland_bags, lime_bags, sand_t, ties, joint_reinf_runs,
      joint_reinf_m, joint_reinf_pieces, grout_m3, mason_days, unit: UnitType-like, category, notes, estimate_items}
```
`POST /calc/concrete`
```
in:  {shape: 'slab'|'footing'|'column'|'stairs', length_mm?, width_mm?, thickness_mm?, depth_mm?, diameter_mm?, height_mm?,
      count?, steps?, rise_mm?, run_mm?, waste_pct?, rebar: {enabled, spacing_mm, cover_mm, bars?}}
out: {net_m3, total_m3, bags: [{bag_kg, label, count}], readymix_m3 (rounded up to 0.25), use_truck,
      rebar_m, rebar_pieces, chairs, description, notes, estimate_items}
```
`POST /calc/mortar` `{mortar_type, batch_m3}` → `{mortar_type: MortarType, cement_m3, lime_m3, sand_m3, portland_bags, lime_bags, masonry_cement_bags, sand_t, notes}`
`POST /calc/weather` `{temp_c, wind_kmh}` → `{level: 'ok'|'warn'|'bad', title, during: string[], after: string[]}`
`POST /calc/coursing`
```
in:  {unit_code?, unit_height_mm, unit_length_mm, joint_mm, target_mm, sill_mm?, head_mm?, wall_length_mm?}
out: {course_height_mm, best_courses, best_height_mm, diff_mm, courses_per_m, step_label,
      joint_adjust_mm, joint_adjust_ok, pole_spacing_mm,   // story pole: bed-joint change per course (ok within 1.6 mm = 1/16 in)
      // best_courses = among course counts the joints can absorb, the one landing most sills/heads on a bed joint
      landmarks: [{name, height_mm, course, course_height_mm, adjust_mm}],
      bond: {units, whole_units, cut_mm, works, shorter_mm, longer_mm, shorter_units, longer_units} | null,
      pole: [{course, height_mm, tag}]   // top course first, up to 400 rows
}
```
`POST /calc/pavers`
```
in:  {shape:'rect'|'circle'|'area', length_mm?, width_mm?, diameter_mm?, area_m2?, perimeter_mm?, unit_code?,
      paver_length_mm, paver_width_mm, pattern_code, base_mm, sand_mm}
out: {area_m2, perimeter_m, waste_pct, pavers, area_with_waste_m2, base_m3, base_t, sand_m3, sand_t,
      fabric_m2, edge_m, polysand_bags, mason_days, notes, estimate_items}
```

## Projects (jobs)
- `GET /projects?search=&status=&page=1&page_size=20` → `{items: ProjectRow[], total}`
  `ProjectRow {public_id, name, client_name, site_address, status_code, start_date, updated_at, design_count, estimate_count, estimate_total}`
- `POST /projects` (projects:write) `{name, client_name?, client_phone?, client_email?, site_address?, status_code?, start_date?, notes?}` → `Project`
- `GET /projects/{public_id}` → `Project` (all columns) `+ designs: DesignRow[], estimates: EstimateRow[], takeoffs: TakeoffRow[]`
- `PUT /projects/{public_id}` (projects:write) same body → `Project`
- `POST /projects/{public_id}/archive` (projects:write) → `{ok}`

## Saved take-offs
- `POST /takeoffs` (projects:write) `{project_id?: public_id, tool, title, inputs}` → server re-runs the calculator, stores inputs + results → `TakeoffRow {public_id, tool, title, created_at, project_id}`
- `GET /takeoffs/{public_id}` → `TakeoffRow + inputs, results`
- `POST /takeoffs/{public_id}/archive` → `{ok}`

## Home designer
Design JSON (all mm, plan y grows downward; 3D maps plan (x, y) → world (x, z), height → y):
```
Design {
  version: 1,
  settings: {default_height_mm, default_unit_code, default_bond, default_wythes, grid_mm, snap_to_module,
             show_roof, roof_pitch_deg, show_slab},
  walls:    [{id, x1, y1, x2, y2, height_mm, unit_code, wythes, bond: 'running'|'stack'|'english'|'flemish'|'common',
              kind: 'exterior'|'interior'|'garden'|'retaining'}],
  openings: [{id, wall_id, type: 'door'|'window'|'gate'|'arch', offset_mm, width_mm, height_mm, sill_mm}],
  labels:   [{id, text, x, y}]
}
```
### Design v2: floors, roof, room presets (2026-11-01)
```
Design {
  version: 2,
  settings: {...as above},                       // show_roof / roof_pitch_deg are read only for v1 designs
  floors:   [{id, name, height_mm, slab_mm}],    // bottom -> top. height_mm = masonry wall height on that floor (default for
                                                 // new walls); slab_mm = slab on top of it that the next floor stands on
  walls:    [{..., floor_id}],                   // openings follow their wall's floor
  labels:   [{..., floor_id}],
  roof:     {type: 'gable'|'hip'|'flat'|'shed'|'none', pitch_deg, overhang_mm, covering_code, ridge_axis: 'auto'|'x'|'y', slab_mm}
}
```
Elevation of floor k = Σ (height_mm + slab_mm) of the floors below. The roof sits on the top floor's exterior walls
(bounding box + overhang). `covering_code` is a price-book material code (lookup type `roof_covering`); `slab_mm`
is the concrete thickness of a flat roof. **Normalising a v1 design** (both sides do it on load):
floors = [{id:'f1', name:'Ground floor', height_mm: settings.default_height_mm, slab_mm: 150}], every wall/label gets
floor_id 'f1', roof = {type: show_roof ? 'gable' : 'none', pitch_deg: roof_pitch_deg ?? 30, overhang_mm: 450,
covering_code: 'roof_shingles', ridge_axis: 'auto', slab_mm: 150}, version = 2.

- `GET /room-presets` → `RoomPreset[] {code, name, category, width_mm, depth_mm, wall_kind, door: {side, offset_mm, width_mm, height_mm} | null,
  windows: [{side, offset_mm, width_mm, height_mm, sill_mm}], sort_order}`; side = 'top'|'right'|'bottom'|'left' of the
  room rectangle (plan y down, so 'top' is the smallest y); offsets run left→right / top→bottom. Placing a preset creates
  its 4 walls on the current floor (a wall already covered by an existing collinear wall is skipped and its openings
  move to that wall), the door, the windows and a label with the room name.

DesignTakeoff additions: `walls[].floor_id`, `walls[].floor_name`, `walls[].base_mm`;
`floors: [{floor_id, name, elevation_mm, wall_count, units, floor_area_m2, slab_m3}]` (slab_m3 = the slab this floor stands on:
ground slab when settings.show_slab, else the suspended slab over the floor below);
`roof: {type, pitch_deg, plan_area_m2, surface_area_m2, ridge_m, hip_m, eaves_m, rake_m, covering_code, flat_slab_m3} | null`;
`totals.floor_count`, `totals.roof_area_m2`. Estimate items add roof covering, underlay, drip edge (eaves + rakes),
ridge cap (ridge + hips), or for a flat roof ready-mix + rebar.

- `GET /design-templates` → `[{code, name, description, design}]`
- `GET /designs?project_id=&search=` → `DesignRow[] {public_id, name, project_id, project_name, wall_count, unit_count, updated_at}`
- `POST /designs` (designs:write) `{name, project_id?, template_code?}` → `DesignDetail`
- `GET /designs/{public_id}` → `DesignDetail {public_id, name, project_id, project_name, design, updated_at}`
- `PUT /designs/{public_id}` (designs:write) `{name, project_id?, design}` → `DesignDetail` (also stores wall_count, unit_count)
- `POST /designs/{public_id}/archive` → `{ok}`
- `POST /designs/{public_id}/duplicate` (designs:write) `{name?}` → `DesignDetail` of the copy (same job; name defaults to "<name> (copy)")
- Split / combine designs are client-side: "Extract selection to new design" = `POST /designs` (blank) then `PUT` with the
  selected walls/openings/labels; "Insert design" = `GET /designs/{id}` (or a template) and merge its walls/openings/labels into
  the open design with fresh ids, an offset and a target floor.
- `POST /designs/takeoff` `{design}` → live take-off of an unsaved design:
```
DesignTakeoff {
  walls: [{wall_id, label, kind, length_mm, height_mm, unit_code, unit_name, category, wythes, bond, gross_m2, openings_m2, net_m2,
           units, mortar_m3, courses, course_height_mm, height_on_course, length_on_module, module_units,
           whole_courses, bed_joint_adjust_mm, pole_spacing_mm, warnings: string[]}],
  openings: [{opening_id, wall_id, type, width_mm, height_mm, sill_mm, lintel_mm, head_on_course, sill_on_course}],
  units_by_type: [{unit_code, unit_name, category, color_hex, units_before_waste, units_to_order}],
  totals: {wall_length_m, gross_m2, net_m2, mortar_m3, premix_bags, ties, joint_reinf_pieces, lintel_m, lintel_count,
           footing_m3, slab_m3, floor_area_m2, mason_days, corner_count},
  warnings: string[], estimate_items: EstimateItem[]
}
```

## Estimates
- `GET /estimates?project_id=&status=&search=&page=&page_size=` → `{items: EstimateRow[], total}`
  `EstimateRow {public_id, estimate_number, title, client_name, project_id, project_name, estimate_date, status_code, total_amount, currency, updated_at}`
- `POST /estimates` (estimates:write) `{title, project_id?, client_name?}` → `EstimateDetail` (defaults from settings: currency, markup, tax, notes, valid_until)
- `GET /estimates/{public_id}` → `EstimateDetail {...EstimateRow, valid_until, markup_pct, tax_pct, notes, lines: EstimateLine[], totals: {subtotal, markup, tax, total}, company: {name, phone, email, address}}`
  `EstimateLine {id, sort_order, item_code, description, quantity, unit_code, unit_price, source, line_total}`
- `PUT /estimates/{public_id}` (estimates:write) `{title, client_name, project_id, estimate_date, valid_until, currency, markup_pct, tax_pct, status_code, notes, lines: [{id?, item_code?, description, quantity, unit_code, unit_price, source}]}` → `EstimateDetail`. Lines missing from the list are deactivated; a typed price for an `item_code` line is remembered in the price book only when `remember_prices: true`.
- `POST /estimates/{public_id}/items` (estimates:write) `{items: EstimateItem[]}` → `EstimateDetail` (appends)
- `POST /estimates/{public_id}/archive` → `{ok}`
- `GET /estimates/{public_id}/text` → `{text}` plain-text quote for e-mail / WhatsApp

## Dashboard
`GET /dashboard` → `{active_projects, open_estimates, open_estimate_value, accepted_value, design_count, unit_type_count,
   recent_projects: ProjectRow[], recent_estimates: EstimateRow[], pipeline: [{status_code, name, color, count, value}]}`

`GET /health` → `{status, database}`
