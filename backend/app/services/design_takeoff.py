"""Take-off of a home/wall design drawn in the plan editor.

For every wall: length, areas, units, mortar, and mason checks (height on whole courses, length on whole or half
units so no bricks are cut, door/window heads and sills on course lines). Then totals by unit type, ties, joint
reinforcement, lintels, footings under exterior/garden walls, the floor slab, mason-days and priced estimate items.
Designs can have several floors (each wall stands on its floor's elevation; upper floors get a suspended slab over
the floor below) and a roof (gable, hip, shed or flat concrete) over the top floor, whose area, ridge, hips, eaves,
rakes, brick gable ends and covering are taken off too.
Design coordinates are mm (see docs/api-contract.md, "Design v2").
"""
from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

from app.common.design_model import floor_elevations, normalize_design
from app.common.units import both_units
from app.services import pricing
from app.services.catalog import CalcContext
from app.services.masonry_calc import (BED_JOINT_ADJUST_MM, HEAD_JOINT_ADJUST_MM, MODULE_TOLERANCE_MM, courses_for_height, face_geometry,
                                       helpers_per_mason, labour_items, mortar_items, mortar_type, site_mix_bags,
                                      units_per_day)

COURSE_TOLERANCE_MM = 1.5       # a sill/head within this of a story-pole mark counts as "on course"
ENDPOINT_TOLERANCE_MM = 5.0     # wall ends closer than this are the same corner
FOOTING_KINDS = {"exterior", "garden", "retaining"}
LINTEL_FREE_TYPES = {"gate"}    # gates run full height: nothing above to carry
SOURCE = "design"


def wall_length(wall: dict[str, Any]) -> float:
    """Centre-line length of a wall in mm."""
    return math.hypot(wall["x2"] - wall["x1"], wall["y2"] - wall["y1"])


def wall_unit(context: CalcContext, wall: dict[str, Any], design: dict[str, Any]) -> dict[str, Any]:
    """Catalog unit of a wall (falls back to the design default, then to the first active brick)."""
    default_code = (design.get("settings") or {}).get("default_unit_code")
    for code in (wall.get("unit_code"), default_code):
        if code and code in context.unit_types:
            return context.unit_types[code]
    bricks = [unit for unit in context.unit_types.values() if unit["category"] in ("brick", "block")]
    if not bricks:
        raise ValueError("No bricks or blocks are configured")
    return bricks[0]


def off_course_by(height_mm: float, course_height: float) -> float:
    """Distance (mm) from `height_mm` to the nearest course line."""
    return abs(height_mm - round(height_mm / course_height) * course_height) if course_height else 0.0


def same_point(first: tuple[float, float], second: tuple[float, float]) -> bool:
    """True when two plan points are the same corner (within tolerance)."""
    return math.hypot(first[0] - second[0], first[1] - second[1]) <= ENDPOINT_TOLERANCE_MM


def corner_count(walls: list[dict[str, Any]]) -> int:
    """Number of distinct points where two or more wall ends meet."""
    points = [(wall[f"x{end}"], wall[f"y{end}"]) for wall in walls for end in (1, 2)]
    corners: list[tuple[float, float]] = []
    for index, point in enumerate(points):
        if any(same_point(point, corner) for corner in corners):
            continue
        if sum(1 for other in points[index + 1:] if same_point(point, other)) >= 1:
            corners.append(point)
    return len(corners)


def closed_loop_area_m2(walls: list[dict[str, Any]]) -> float | None:
    """Floor area (m²) when the walls form one closed loop (shoelace formula), else None."""
    if len(walls) < 3:
        return None
    remaining = list(walls)
    first = remaining.pop(0)
    loop = [(first["x1"], first["y1"]), (first["x2"], first["y2"])]
    while remaining:
        tail = loop[-1]
        next_index = next((index for index, wall in enumerate(remaining)
                           if same_point(tail, (wall["x1"], wall["y1"])) or same_point(tail, (wall["x2"], wall["y2"]))), None)
        if next_index is None:
            return None
        wall = remaining.pop(next_index)
        loop.append((wall["x2"], wall["y2"]) if same_point(tail, (wall["x1"], wall["y1"])) else (wall["x1"], wall["y1"]))
    if not same_point(loop[0], loop[-1]):
        return None
    points = loop[:-1]
    twice_area = sum(points[index][0] * points[(index + 1) % len(points)][1] - points[(index + 1) % len(points)][0] * points[index][1]
                     for index in range(len(points)))
    return abs(twice_area) / 2 / 1e6


def bounding_area_m2(walls: list[dict[str, Any]]) -> float:
    """Area (m²) of the rectangle around the walls (fallback floor area for open plans)."""
    if not walls:
        return 0.0
    xs = [value for wall in walls for value in (wall["x1"], wall["x2"])]
    ys = [value for wall in walls for value in (wall["y1"], wall["y2"])]
    return (max(xs) - min(xs)) * (max(ys) - min(ys)) / 1e6


def takeoff(design: dict[str, Any], context: CalcContext) -> dict[str, Any]:
    """Full take-off of a design (see the module docstring and DesignTakeoff in the API contract)."""
    design = normalize_design(design)
    walls = [wall for wall in design["walls"] if wall_length(wall) > 1]
    openings = design["openings"]
    settings = design["settings"]
    floors = design["floors"]
    floor_by_id = {floor["id"]: floor for floor in floors}
    elevations = floor_elevations(design)
    ground_floor_id = floors[0]["id"]
    unit_waste = context.number("takeoff.unit_waste_pct", 5) / 100
    mortar_waste = context.number("takeoff.mortar_waste_pct", 25) / 100
    bearing = context.number("design.lintel_bearing_mm", 200)
    reinf_spacing = context.number("design.joint_reinf_spacing_mm", 406)
    tie_area = context.number("design.tie_area_m2", 0.248)
    india = context.practice == "india"
    bar_dia = context.number("design.rebar_dia_mm", 10)

    wall_rows: list[dict[str, Any]] = []
    opening_rows: list[dict[str, Any]] = []
    raw_units_by_code: dict[str, float] = defaultdict(float)
    units_lookup: dict[str, dict[str, Any]] = {}
    warnings: list[str] = []
    mortar_m3 = ties = joint_reinf_m = footing_m3 = 0.0
    mason_days = 0.0

    for index, wall in enumerate(walls, start=1):
        unit = wall_unit(context, wall, design)
        units_lookup[unit["code"]] = unit
        floor = floor_by_id[wall["floor_id"]]
        length, height = wall_length(wall), float(wall.get("height_mm") or floor["height_mm"])
        wythes = max(1, int(wall.get("wythes") or 1))
        per_m2, mortar_per_unit, course_height = face_geometry(unit)
        module = float(unit["length_mm"]) + float(unit["joint_mm"])
        label = f"Wall {index}" if len(floors) == 1 else f"{floor['name']} wall {index}"
        wall_warnings: list[str] = []
        wall_openings = [item for item in openings if item.get("wall_id") == wall["id"]]
        # sills and lintel heads the story pole should land on a bed joint
        landmark_heights = [float(item.get("sill_mm") or 0) for item in wall_openings] + [
            float(item.get("sill_mm") or 0) + float(item["height_mm"]) for item in wall_openings if item.get("type") not in LINTEL_FREE_TYPES]
        whole_courses, joint_adjust = courses_for_height(height, course_height, landmark_heights)
        height_on_course = abs(joint_adjust) <= BED_JOINT_ADJUST_MM
        # story-pole mark spacing: the wall height spread over whole courses when the joints can absorb it
        pole_spacing = height / whole_courses if height_on_course else course_height

        openings_m2 = 0.0
        for opening in wall_openings:
            width = max(0.0, min(float(opening["width_mm"]), length - max(0.0, float(opening.get("offset_mm") or 0))))
            sill = max(0.0, float(opening.get("sill_mm") or 0))
            opening_height = max(0.0, min(float(opening["height_mm"]), height - sill))
            openings_m2 += width * opening_height / 1e6
            head = sill + opening_height
            needs_lintel = opening.get("type") not in LINTEL_FREE_TYPES and head < height - 1
            head_on = off_course_by(head, pole_spacing) <= COURSE_TOLERANCE_MM
            sill_on = sill == 0 or off_course_by(sill, pole_spacing) <= COURSE_TOLERANCE_MM
            opening_rows.append({"opening_id": opening["id"], "wall_id": wall["id"], "type": opening.get("type", "window"),
                                 "width_mm": width, "height_mm": opening_height, "sill_mm": sill,
                                 "lintel_mm": width + 2 * bearing if needs_lintel else 0.0,
                                 "head_on_course": head_on, "sill_on_course": sill_on})
            name = f"{opening.get('type', 'opening').capitalize()} on {label.lower()}"
            if needs_lintel and not head_on:
                nearest_head = round(head / pole_spacing) * pole_spacing
                wall_warnings.append(f"{name}: head at {both_units(head)} is off course; {both_units(nearest_head)} lands on a course line.")
            if not sill_on:
                nearest_sill = round(sill / pole_spacing) * pole_spacing
                wall_warnings.append(f"{name}: sill at {both_units(sill)} is off course; try {both_units(nearest_sill)}.")

        gross_m2 = length * height / 1e6
        net_m2 = max(0.0, gross_m2 - openings_m2)
        raw_units = net_m2 * per_m2 * wythes
        raw_units_by_code[unit["code"]] += raw_units
        mortar_m3 += raw_units * mortar_per_unit * (1 + mortar_waste)
        mason_days += raw_units * (1 + unit_waste) / units_per_day(context, unit)

        courses = height / course_height if course_height else 0
        if not height_on_course:
            lower, upper = math.floor(courses), math.ceil(courses)
            wall_warnings.append(f"{label}: height {both_units(height)} is {courses:.2f} courses; use {lower} courses = "
                                 f"{both_units(lower * course_height)} or {upper} = {both_units(upper * course_height)}.")
        module_units = (length + float(unit["joint_mm"])) / module if module else 0
        length_tolerance = max(MODULE_TOLERANCE_MM, math.floor(module_units) * HEAD_JOINT_ADJUST_MM)
        length_on_module = abs(module_units * 2 - round(module_units * 2)) * module / 2 <= length_tolerance
        if not length_on_module and wall.get("kind") != "interior":
            shorter = math.floor(module_units * 2) / 2 * module - float(unit["joint_mm"])
            longer = math.ceil(module_units * 2) / 2 * module - float(unit["joint_mm"])
            wall_warnings.append(f"{label}: length {both_units(length)} needs a cut unit every course; "
                                 f"{both_units(shorter)} or {both_units(longer)} works out to whole and half units.")

        if unit["category"] == "brick" and wythes == 1 and wall.get("kind") in ("exterior", "garden") and not india:
            ties += net_m2 / tie_area if tie_area else 0
        if (unit["category"] == "block" or wythes > 1) and reinf_spacing and not india:
            joint_reinf_m += int(height // reinf_spacing) * length / 1000 * 1.1
        if wall.get("kind", "exterior") in FOOTING_KINDS and wall["floor_id"] == ground_floor_id:
            footing_m3 += length * context.number("design.footing_width_mm", 450) * context.number("design.footing_depth_mm", 250) / 1e9

        warnings.extend(wall_warnings)
        wall_rows.append({"wall_id": wall["id"], "label": label, "kind": wall.get("kind", "exterior"), "length_mm": length, "height_mm": height,
                          "unit_code": unit["code"], "unit_name": unit["name"], "category": unit["category"], "wythes": wythes,
                          "bond": wall.get("bond", "running"), "gross_m2": gross_m2, "openings_m2": openings_m2, "net_m2": net_m2,
                          "units": math.ceil(raw_units * (1 + unit_waste) - 1e-9), "mortar_m3": raw_units * mortar_per_unit * (1 + mortar_waste),
                          "courses": courses, "course_height_mm": course_height, "height_on_course": height_on_course,
                          "whole_courses": whole_courses, "bed_joint_adjust_mm": joint_adjust, "pole_spacing_mm": pole_spacing,
                          "length_on_module": length_on_module, "module_units": module_units, "warnings": wall_warnings,
                          "floor_id": wall["floor_id"], "floor_name": floor["name"], "base_mm": elevations[wall["floor_id"]]})

    # ---- floors: footprint area and the slab each floor stands on
    floor_rows, previous_area = [], 0.0
    for floor_index, floor in enumerate(floors):
        floor_walls = [wall for wall in walls if wall["floor_id"] == floor["id"]]
        exterior_walls = [wall for wall in floor_walls if wall.get("kind", "exterior") == "exterior"]
        area = (closed_loop_area_m2(exterior_walls) or bounding_area_m2(exterior_walls)) if exterior_walls else 0.0
        if floor_index == 0:
            slab = area * context.number("design.slab_thickness_mm", 100) / 1000 if settings.get("show_slab") else 0.0
        else:
            slab = previous_area * float(floors[floor_index - 1]["slab_mm"]) / 1000
        floor_rows.append({"floor_id": floor["id"], "name": floor["name"], "elevation_mm": elevations[floor["id"]], "wall_count": len(floor_walls),
                           "units": sum(row["units"] for row in wall_rows if row["floor_id"] == floor["id"]), "floor_area_m2": area, "slab_m3": slab})
        previous_area = area or previous_area

    # ---- roof over the top floor that has walls, plus brick gable ends for a gable roof
    roof_floor = next((floor for floor in reversed(floors) if any(wall["floor_id"] == floor["id"] for wall in walls)), None)
    roof_walls = [wall for wall in walls if roof_floor and wall["floor_id"] == roof_floor["id"]]
    roof = roof_takeoff(design["roof"], [wall for wall in roof_walls if wall.get("kind", "exterior") == "exterior"] or roof_walls)
    if roof and roof["gable_m2"] > 0:
        gable_unit = wall_unit(context, max(roof_walls, key=wall_length), design)
        gable_per_m2, gable_mortar_per_unit, _gable_course = face_geometry(gable_unit)
        gable_units = roof["gable_m2"] * gable_per_m2
        units_lookup[gable_unit["code"]] = gable_unit
        raw_units_by_code[gable_unit["code"]] += gable_units
        mortar_m3 += gable_units * gable_mortar_per_unit * (1 + mortar_waste)
        mason_days += gable_units * (1 + unit_waste) / units_per_day(context, gable_unit)

    units_by_type = [{"unit_code": code, "unit_name": units_lookup[code]["name"], "category": units_lookup[code]["category"],
                      "color_hex": units_lookup[code]["color_hex"], "units_before_waste": math.ceil(raw - 1e-9),
                      "units_to_order": math.ceil(raw * (1 + unit_waste) - 1e-9)} for code, raw in raw_units_by_code.items()]

    floor_area_m2 = sum(row["floor_area_m2"] for row in floor_rows)
    ground_slab_m3 = floor_rows[0]["slab_m3"] if floor_rows else 0.0
    suspended_slab_m3 = sum(row["slab_m3"] for row in floor_rows[1:])
    slab_m3 = ground_slab_m3 + suspended_slab_m3
    lintels = [row for row in opening_rows if row["lintel_mm"] > 0]
    lintel_m = sum(row["lintel_mm"] for row in lintels) / 1000
    premix = context.materials.get("premix_mortar") or {}
    premix_bags = pricing.bags_needed(mortar_m3, premix.get("bag_kg") or 36.29, context.number("density.mortar_kg_m3", 2000))
    mortar = mortar_type(context, None)
    site_mix = site_mix_bags(context, mortar, mortar_m3)
    reinf_piece_m = ((context.materials.get("joint_reinf") or {}).get("piece_mm") or 3048) / 1000
    concrete_waste = 1 + context.number("takeoff.concrete_waste_pct", 10) / 100
    footing_rebar_m = sum(wall_length(wall) for wall in walls
                          if wall.get("kind", "exterior") in FOOTING_KINDS and wall["floor_id"] == ground_floor_id) / 1000 * 2 * 1.1
    roof_waste = 1 + context.number("design.roof_waste_pct", 10) / 100
    upper_slab_thickness_m = float(floors[1]["slab_mm"] if len(floors) > 1 else floors[0]["slab_mm"]) / 1000

    items = pricing.compact(
        [pricing.unit_item(units_lookup[row["unit_code"]], row["units_to_order"], SOURCE) for row in units_by_type] + [
            *mortar_items(context, mortar, mortar_m3, SOURCE, "walls"),
            pricing.material_item(context, "veneer_tie", math.ceil(ties - 1e-9), "count", SOURCE),
            pricing.material_item(context, "joint_reinf", joint_reinf_m, "length_m", SOURCE),
            pricing.material_item(context, "lintel", lintel_m, "length_m", SOURCE,
                                  f"{'RCC lintels' if india else 'Steel angle lintels'} ({len(lintels)} openings)"),
            pricing.material_item(context, "readymix", footing_m3 * concrete_waste, "volume_m3", SOURCE, "Ready-mix concrete, footings"),
            pricing.rebar_item(context, footing_rebar_m if footing_m3 else 0, bar_dia, SOURCE, "Rebar, footings (2 bars)" if not india else None),
            pricing.material_item(context, "readymix", ground_slab_m3 * concrete_waste, "volume_m3", SOURCE, "Ready-mix concrete, ground floor slab"),
            pricing.material_item(context, "readymix", suspended_slab_m3 * concrete_waste, "volume_m3", SOURCE, "Ready-mix concrete, upper floor slabs"),
            pricing.rebar_item(context, slab_grid_rebar_m(suspended_slab_m3 / upper_slab_thickness_m if upper_slab_thickness_m else 0),
                               bar_dia, SOURCE, "Rebar, upper floor slabs" if not india else None),
            *roof_items(context, roof, roof_waste, concrete_waste),
            *labour_items(context, mason_days, SOURCE),
        ])
    return {
        "walls": wall_rows, "openings": opening_rows, "units_by_type": units_by_type,
        "totals": {"wall_length_m": sum(row["length_mm"] for row in wall_rows) / 1000,
                   "gross_m2": sum(row["gross_m2"] for row in wall_rows), "net_m2": sum(row["net_m2"] for row in wall_rows),
                   "mortar_m3": mortar_m3, "premix_bags": premix_bags, "ties": math.ceil(ties - 1e-9),
                   "joint_reinf_pieces": math.ceil(joint_reinf_m / reinf_piece_m - 1e-9) if joint_reinf_m else 0,
                   "lintel_m": lintel_m, "lintel_count": len(lintels), "footing_m3": footing_m3, "slab_m3": slab_m3,
                   "floor_area_m2": floor_area_m2, "mason_days": mason_days, "helper_days": mason_days * helpers_per_mason(context),
                   "cement_bags": site_mix["portland_bags"], "sand_m3": site_mix["sand_m3"], "mortar_type": mortar["code"],
                   "practice": context.practice,
                   "corner_count": sum(corner_count([wall for wall in walls if wall["floor_id"] == floor["id"]]) for floor in floors),
                   "floor_count": len(floors), "roof_area_m2": roof["surface_area_m2"] if roof else 0.0},
        "floors": floor_rows, "roof": {key: value for key, value in roof.items() if key != "gable_m2"} if roof else None,
        "warnings": warnings, "estimate_items": items,
    }


SLAB_BAR_SPACING_M = 0.2        # suspended / flat-roof slabs: one bar grid both ways at 200 mm


def slab_grid_rebar_m(area_m2: float) -> float:
    """Rebar run (m) for a slab of `area_m2`: bars both ways at 200 mm, plus 10% for laps."""
    return area_m2 * 2 / SLAB_BAR_SPACING_M * 1.1 if area_m2 > 0 else 0.0


def roof_takeoff(roof: dict[str, Any], walls: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Roof geometry over the walls' bounding box plus overhang; None for no roof or no walls.

    gable: two planes along the ridge (brick gable ends under them); hip: four planes; shed: one plane sloping across
    the short side; flat: a concrete slab. The ridge runs along the longer side unless ridge_axis says otherwise.
    Lengths in m, areas in m² (surface area is measured on the slope).
    """
    roof_type = roof.get("type", "none")
    if roof_type == "none" or not walls:
        return None
    xs = [value for wall in walls for value in (wall["x1"], wall["x2"])]
    ys = [value for wall in walls for value in (wall["y1"], wall["y2"])]
    wall_size_x, wall_size_y = (max(xs) - min(xs)) / 1000, (max(ys) - min(ys)) / 1000
    overhang = float(roof.get("overhang_mm") or 0) / 1000
    size_x, size_y = wall_size_x + 2 * overhang, wall_size_y + 2 * overhang
    axis = roof.get("ridge_axis", "auto")
    ridge_along_x = size_x >= size_y if axis == "auto" else axis == "x"
    length, span = (size_x, size_y) if ridge_along_x else (size_y, size_x)
    wall_span = wall_size_y if ridge_along_x else wall_size_x
    pitch_deg = float(roof.get("pitch_deg") or 0) if roof_type != "flat" else 0.0
    pitch = math.radians(pitch_deg)
    slope_factor = 1 / math.cos(pitch)
    plan_area = length * span
    half_span = span / 2
    result = {"type": roof_type, "pitch_deg": pitch_deg, "plan_area_m2": plan_area, "surface_area_m2": plan_area * slope_factor,
              "ridge_m": 0.0, "hip_m": 0.0, "eaves_m": 0.0, "rake_m": 0.0, "covering_code": roof.get("covering_code"),
              "flat_slab_m3": 0.0, "gable_m2": 0.0}
    if roof_type == "gable":
        result.update(ridge_m=length, eaves_m=2 * length, rake_m=4 * half_span * slope_factor,
                      gable_m2=wall_span * (wall_span / 2) * math.tan(pitch))          # two triangles of span x rise / 2
    elif roof_type == "hip":
        rise = half_span * math.tan(pitch)
        result.update(ridge_m=max(0.0, length - span), hip_m=4 * math.sqrt(2 * half_span ** 2 + rise ** 2), eaves_m=2 * (length + span))
    elif roof_type == "shed":
        result.update(eaves_m=length, rake_m=2 * span * slope_factor, ridge_m=length)   # ridge = flashing along the high edge
    else:
        result.update(eaves_m=2 * (length + span), flat_slab_m3=plan_area * float(roof.get("slab_mm") or 150) / 1000, covering_code=None)
    return result


def roof_items(context: CalcContext, roof: dict[str, Any] | None, roof_waste: float, concrete_waste: float) -> list[dict[str, Any] | None]:
    """Estimate items for the roof: covering, underlay, drip edge and ridge cap; or concrete and rebar for a flat slab."""
    if not roof:
        return []
    if roof["type"] == "flat":
        return [pricing.material_item(context, "readymix", roof["flat_slab_m3"] * concrete_waste, "volume_m3", SOURCE, "Ready-mix concrete, flat roof slab"),
                pricing.rebar_item(context, slab_grid_rebar_m(roof["plan_area_m2"]), context.number("design.rebar_dia_mm", 10), SOURCE,
                                   "Rebar, flat roof slab" if context.practice != "india" else None)]
    covering = context.materials.get(roof.get("covering_code") or "")
    return [
        pricing.material_item(context, covering["code"], roof["surface_area_m2"] * roof_waste, "area_m2", SOURCE) if covering else None,
        pricing.material_item(context, "roof_underlay", roof["surface_area_m2"] * roof_waste, "area_m2", SOURCE),
        pricing.material_item(context, "drip_edge", roof["eaves_m"] + roof["rake_m"], "length_m", SOURCE),
        pricing.material_item(context, "ridge_cap", roof["ridge_m"] + roof["hip_m"], "length_m", SOURCE),
    ]
