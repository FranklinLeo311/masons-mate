"""The masonry calculators: brick/block walls, concrete, mortar mixes, laying weather, coursing and pavers.

Pure functions of (input model, CalcContext) so they are testable without a database. All inputs are mm;
results are metric (m², m³, t) and each tool returns `estimate_items` priced from the price book.
"""
from __future__ import annotations

import math
from typing import Any

from app.common.units import MM_PER_INCH, both_units, feet_inches
from app.core.errors import BadRequest
from app.services import pricing
from app.services.calc_models import (ConcreteCalcIn, CoursingCalcIn, MortarCalcIn, PaversCalcIn, UnitDims, WallCalcIn,
                                      WeatherIn)
from app.services.catalog import CalcContext

FACE_SHELL_BED_MM = 63.5          # hollow block is bedded on its two face shells only (2 x 1.25 in)
GROUT_CELL_MM = 200.0             # one hollow-block cell every 8 in / 200 mm
GROUT_SPILL_FACTOR = 1.10
LAP_FACTOR = 1.10                 # rebar laps and joint-reinforcement overlaps
CHAIR_AREA_M2 = 0.37              # one rebar chair per 4 sq ft of slab
CHAIR_SPACING_M = 1.2             # one chair per 4 ft of footing
BED_JOINT_ADJUST_MM = 1.6         # a mason can open or close each bed joint by about 1/16 in to hit a height
HEAD_JOINT_ADJUST_MM = 0.8        # ...and each head joint by about 1/32 in to make a length work out
MODULE_TOLERANCE_MM = 3.0         # a length within this of a whole/half unit always works out


# ---------------------------------------------------------------------------------------------------- shared pieces
def resolve_unit(context: CalcContext, unit_code: str | None, typed: UnitDims | None) -> dict[str, Any]:
    """Unit dimensions from a typed custom size, else from the catalog code; 400 when neither is usable."""
    if typed is not None:
        return {"code": None, "name": typed.name or "Custom size", "category": typed.category, "length_mm": typed.length_mm,
                "height_mm": typed.height_mm, "depth_mm": typed.depth_mm, "joint_mm": typed.joint_mm,
                "core_void_pct": typed.core_void_pct, "price_each": 0, "units_per_day": None, "color_hex": "#A9472E"}
    if unit_code and unit_code in context.unit_types:
        return dict(context.unit_types[unit_code])
    raise BadRequest("Pick a brick or block, or type a custom size")


def mortar_type(context: CalcContext, code: str | None) -> dict[str, Any]:
    """Mortar type row for `code`, falling back to the default type setting, then the first type."""
    wanted = code or context.setting("takeoff.mortar_type", "S")
    if wanted in context.mortar_types:
        return context.mortar_types[wanted]
    if not context.mortar_types:
        raise BadRequest("No mortar types are configured")
    return next(iter(context.mortar_types.values()))


def mix_volumes(mortar: dict[str, Any], mortar_m3: float) -> tuple[float, float, float]:
    """Cement, lime and sand volumes (m³) for a mortar volume; a batch comes out close to its sand volume."""
    cement_parts, lime_parts, sand_parts = float(mortar["cement_parts"]), float(mortar["lime_parts"]), float(mortar["sand_parts"])
    cementitious_m3 = mortar_m3 * (cement_parts + lime_parts) / sand_parts if sand_parts else 0
    total_parts = cement_parts + lime_parts
    return cementitious_m3 * cement_parts / total_parts, cementitious_m3 * lime_parts / total_parts, mortar_m3


def india_mix_volumes(context: CalcContext, mortar: dict[str, Any], mortar_m3: float) -> tuple[float, float, float]:
    """Indian practice: dry volume = wet x dry factor (1.33), split by the parts of the mix (cement : lime : sand)."""
    cement_parts, lime_parts, sand_parts = float(mortar["cement_parts"]), float(mortar["lime_parts"]), float(mortar["sand_parts"])
    total_parts = cement_parts + lime_parts + sand_parts
    dry_m3 = mortar_m3 * context.number("takeoff.mortar_dry_factor", 1.33)
    return dry_m3 * cement_parts / total_parts, dry_m3 * lime_parts / total_parts, dry_m3 * sand_parts / total_parts


def site_mix_bags(context: CalcContext, mortar: dict[str, Any], mortar_m3: float) -> dict[str, float]:
    """Bags of portland, lime and masonry cement plus sand (m³ and tonnes) for a site-mixed mortar volume."""
    india = context.practice == "india"
    cement_m3, lime_m3, sand_m3 = india_mix_volumes(context, mortar, mortar_m3) if india else mix_volumes(mortar, mortar_m3)
    material_bag_kg = lambda code, default: (context.materials.get(code) or {}).get("bag_kg") or default  # noqa: E731
    return {
        "cement_m3": cement_m3, "lime_m3": lime_m3, "sand_m3": sand_m3,
        "portland_bags": pricing.bags_needed(cement_m3, material_bag_kg("portland", 42.64), context.number("density.portland_kg_m3", 1506)),
        "lime_bags": pricing.bags_needed(lime_m3, material_bag_kg("hydrated_lime", 22.68), context.number("density.lime_kg_m3", 640)),
        "masonry_cement_bags": 0 if india else pricing.bags_needed(sand_m3 / 3, material_bag_kg("masonry_cement", 31.75),
                                                                  context.number("density.masonry_cement_kg_m3", 1121)),
        "sand_t": sand_m3 * context.number("density.sand_t_m3", 1.6),
        "cement_kg": cement_m3 * context.number("density.portland_kg_m3", 1506),
    }


def mortar_items(context: CalcContext, mortar: dict[str, Any], mortar_m3: float, source: str, what: str = "") -> list[dict[str, Any] | None]:
    """Price-book lines for mortar: cement bags + sand (Indian practice) or pre-mix bags (US practice)."""
    if mortar_m3 <= 0:
        return []
    suffix = f", {what}" if what else ""
    if context.practice == "india":
        mix = site_mix_bags(context, mortar, mortar_m3)
        sand_name = (context.materials.get("masonry_sand") or {}).get("name", "Sand")
        return [pricing.material_item(context, "portland", mix["portland_bags"], "count", source, f"Cement for {mortar['code']} mortar{suffix}"),
                pricing.bulk_item(context, "masonry_sand", mix["sand_m3"], context.number("density.sand_t_m3", 1.6), source,
                                  f"{sand_name} for mortar{suffix}")]
    premix = context.materials.get("premix_mortar") or {}
    bags = pricing.bags_needed(mortar_m3, premix.get("bag_kg") or 36.29, context.number("density.mortar_kg_m3", 2000))
    return [pricing.material_item(context, "premix_mortar", bags, "count", source, f"Type {mortar['code']} mortar pre-mix{suffix}")]


def helpers_per_mason(context: CalcContext) -> float:
    """Helpers (chithal) working with each mason; only Indian practice prices them separately."""
    return context.number("labor.helpers_per_mason", 0) if context.practice == "india" else 0.0


def labour_items(context: CalcContext, mason_days: float, source: str) -> list[dict[str, Any] | None]:
    """Mason-days, plus helper-days at the helpers-per-mason ratio."""
    helpers = helpers_per_mason(context)
    return [pricing.material_item(context, "mason_day", mason_days, "count", source),
            pricing.material_item(context, "tender_day", mason_days * helpers, "count", source) if helpers else None]


def units_per_day(context: CalcContext, unit: dict[str, Any], override: float | None = None) -> float:
    """Mason productivity for a unit: the request override, the unit's own figure, else the category setting."""
    if override:
        return override
    if unit.get("units_per_day"):
        return float(unit["units_per_day"])
    return context.number("labor.block_per_day", 150) if unit.get("category") == "block" else context.number("labor.brick_per_day", 500)


def face_geometry(unit: dict[str, Any]) -> tuple[float, float, float]:
    """(units per m² of wall face, mortar m³ per unit, course height mm) for a unit laid as a stretcher."""
    length, height, depth, joint = (float(unit[key]) for key in ("length_mm", "height_mm", "depth_mm", "joint_mm"))
    module_area_mm2 = (length + joint) * (height + joint)
    bed_depth = min(depth, FACE_SHELL_BED_MM) if unit.get("category") == "block" else depth
    mortar_per_unit_m3 = (module_area_mm2 - length * height) * bed_depth / 1e9
    return (1e6 / module_area_mm2 if module_area_mm2 else 0.0), mortar_per_unit_m3, height + joint


# ---------------------------------------------------------------------------------------------------- wall
def wall(request: WallCalcIn, context: CalcContext) -> dict[str, Any]:
    """Units, mortar (three ways), ties, joint reinforcement, grout and mason-days for one wall."""
    unit = resolve_unit(context, request.unit_code, request.unit)
    category = unit["category"]
    unit_waste = (request.unit_waste_pct if request.unit_waste_pct is not None else context.number("takeoff.unit_waste_pct", 5)) / 100
    mortar_waste = (request.mortar_waste_pct if request.mortar_waste_pct is not None else context.number("takeoff.mortar_waste_pct", 25)) / 100
    mortar = mortar_type(context, request.mortar_type)

    gross_m2 = request.length_mm * request.height_mm / 1e6
    openings_m2 = sum(opening.width_mm * opening.height_mm * opening.quantity for opening in request.openings) / 1e6
    net_m2 = max(0.0, gross_m2 - openings_m2)
    per_m2, mortar_per_unit, course_height = face_geometry(unit)
    units_before_waste = net_m2 * per_m2 * request.wythes
    units_to_order = math.ceil(units_before_waste * (1 + unit_waste) - 1e-9)
    # collar joint: the vertical joint between the wythes of a 9" / double-wythe wall
    collar_m3 = net_m2 * (request.wythes - 1) * float(unit["joint_mm"]) / 1000
    mortar_m3 = (units_before_waste * mortar_per_unit + collar_m3) * (1 + mortar_waste)
    india = context.practice == "india"

    premix = context.materials.get("premix_mortar") or {}
    premix_bags = pricing.bags_needed(mortar_m3, premix.get("bag_kg") or 36.29, context.number("density.mortar_kg_m3", 2000))
    site_mix = site_mix_bags(context, mortar, mortar_m3)

    void_fraction = float(unit.get("core_void_pct") or 0) / 100
    grout_fraction = min(1.0, GROUT_CELL_MM / request.grout_spacing_mm) if request.grout_spacing_mm else 0.0
    unit_volume_m3 = float(unit["length_mm"]) * float(unit["height_mm"]) * float(unit["depth_mm"]) / 1e9
    grout_m3 = units_before_waste * unit_volume_m3 * void_fraction * grout_fraction * GROUT_SPILL_FACTOR if category == "block" else 0.0

    ties = math.ceil(net_m2 / context.number("design.tie_area_m2", 0.248)) if category == "brick" and request.wythes == 1 and net_m2 and not india else 0
    reinf_spacing = context.number("design.joint_reinf_spacing_mm", 406)
    joint_reinf_runs = int(request.height_mm // reinf_spacing) if (category == "block" or request.wythes > 1) and reinf_spacing and not india else 0
    joint_reinf_m = joint_reinf_runs * request.length_mm / 1000 * LAP_FACTOR
    reinf_material = context.materials.get("joint_reinf") or {}
    joint_reinf_pieces = math.ceil(joint_reinf_m / ((reinf_material.get("piece_mm") or 3048) / 1000) - 1e-9) if joint_reinf_m else 0
    mason_days = units_to_order / units_per_day(context, unit, request.units_per_day)

    notes = []
    if india:
        thickness = request.wythes * float(unit["depth_mm"]) + (request.wythes - 1) * float(unit["joint_mm"])
        notes.append(f"Wall about {both_units(thickness)} thick in {mortar['code']} mortar: wet mortar x "
                     f"{context.number('takeoff.mortar_dry_factor', 1.33):g} = dry cement and sand; 1 bag = 50 kg.")
        notes.append(f"Soak bricks before laying; cure the wall {context.number('takeoff.curing_days', 7):g} days.")
    elif category == "block":
        notes.append("Block mortar assumes face-shell bedding. Grout includes 10% for spill and webs.")
    else:
        notes.append("Mortar follows joint geometry plus your waste allowance; field use often runs 25-50% above geometry.")
    courses = request.height_mm / course_height if course_height else 0
    whole_courses, joint_adjust = courses_for_height(request.height_mm, course_height)
    if courses and abs(joint_adjust) > BED_JOINT_ADJUST_MM:
        notes.append(f"Height is not a whole number of courses: {math.floor(courses)} courses = {both_units(math.floor(courses) * course_height)}, "
                     f"{math.ceil(courses)} courses = {both_units(math.ceil(courses) * course_height)}.")
    elif courses and abs(joint_adjust) > 0.2:
        notes.append(f"{whole_courses} courses: {'open' if joint_adjust > 0 else 'close'} each bed joint by {abs(joint_adjust):.1f} mm to finish at the height.")

    source = "wall"
    items = pricing.compact([
        pricing.unit_item(unit, units_to_order, source),
        *mortar_items(context, mortar, mortar_m3, source),
        pricing.material_item(context, "veneer_tie", ties, "count", source),
        pricing.material_item(context, "joint_reinf", joint_reinf_m, "length_m", source),
        pricing.material_item(context, "grout", grout_m3, "volume_m3", source),
        *labour_items(context, mason_days, source),
    ])
    return {
        "gross_m2": gross_m2, "openings_m2": openings_m2, "net_m2": net_m2, "units_per_m2": per_m2,
        "courses": courses, "course_height_mm": course_height,
        "units_before_waste": math.ceil(units_before_waste - 1e-9), "units_to_order": units_to_order,
        "mortar_m3": mortar_m3, "premix_bags": premix_bags, "masonry_cement_bags": site_mix["masonry_cement_bags"],
        "portland_bags": site_mix["portland_bags"], "lime_bags": site_mix["lime_bags"], "sand_t": site_mix["sand_t"],
        "ties": ties, "joint_reinf_runs": joint_reinf_runs, "joint_reinf_m": joint_reinf_m, "joint_reinf_pieces": joint_reinf_pieces,
        "grout_m3": grout_m3, "mason_days": mason_days, "category": category, "practice": context.practice,
        "cement_bags": site_mix["portland_bags"], "sand_m3": site_mix["sand_m3"], "collar_m3": collar_m3,
        "helper_days": mason_days * helpers_per_mason(context),
        "unit": {key: unit.get(key) for key in ("code", "name", "category", "length_mm", "height_mm", "depth_mm", "joint_mm", "core_void_pct", "color_hex")},
        "mortar_type": mortar["code"], "notes": notes, "estimate_items": items,
    }


# ---------------------------------------------------------------------------------------------------- concrete
STANDARD_BAGS = [(36.29, "80 lb", "imperial"), (27.22, "60 lb", "imperial"), (18.14, "40 lb", "imperial"),
                 (40.0, "40 kg", "metric"), (25.0, "25 kg", "metric"), (20.0, "20 kg", "metric")]


def concrete(request: ConcreteCalcIn, context: CalcContext) -> dict[str, Any]:
    """Volume, bags in every common size, ready-mix order and rebar for a slab, footing, piers or solid steps."""
    waste = (request.waste_pct if request.waste_pct is not None else context.number("takeoff.concrete_waste_pct", 10)) / 100
    if request.shape == "slab":
        net_m3 = request.length_mm * request.width_mm * request.thickness_mm / 1e9
        description = f"Slab {both_units(request.length_mm)} x {both_units(request.width_mm)}, {round(request.thickness_mm)} mm thick"
    elif request.shape == "footing":
        net_m3 = request.length_mm * request.width_mm * request.depth_mm / 1e9
        description = f"Footing {both_units(request.length_mm)} run, {round(request.width_mm)} x {round(request.depth_mm)} mm"
    elif request.shape == "box":
        net_m3 = request.length_mm * request.width_mm * request.depth_mm * request.count / 1e9
        description = f"{request.count} x {both_units(request.length_mm)} x {round(request.width_mm)} x {round(request.depth_mm)} mm"
    elif request.shape == "column":
        net_m3 = math.pi * (request.diameter_mm / 2) ** 2 * request.height_mm * request.count / 1e9
        description = f"{request.count} piers, {round(request.diameter_mm)} mm dia x {both_units(request.height_mm)}"
    else:
        net_m3 = request.width_mm * request.rise_mm * request.run_mm * request.steps * (request.steps + 1) / 2 / 1e9
        description = f"{request.steps} solid steps, {round(request.rise_mm)} mm rise x {round(request.run_mm)} mm run"
    total_m3 = net_m3 * (1 + waste)
    density = context.number("density.concrete_kg_m3", 2200)
    bags = [{"bag_kg": bag_kg, "label": label, "system": system, "count": pricing.bags_needed(total_m3, bag_kg, density)}
            for bag_kg, label, system in STANDARD_BAGS]
    readymix_m3 = math.ceil(total_m3 * 4 - 1e-9) / 4
    use_truck = total_m3 > context.number("concrete.truck_threshold_m3", 0.75)

    rebar_m, chairs = 0.0, 0
    if request.rebar.enabled and request.shape == "slab":
        cover, spacing = request.rebar.cover_mm, request.rebar.spacing_mm
        clear_length, clear_width = max(0.0, request.length_mm - 2 * cover), max(0.0, request.width_mm - 2 * cover)
        bars_along_length = int(clear_width // spacing) + 1 if clear_width else 0
        bars_along_width = int(clear_length // spacing) + 1 if clear_length else 0
        rebar_m = (bars_along_length * clear_length + bars_along_width * clear_width) / 1000 * LAP_FACTOR
        chairs = math.ceil(request.length_mm * request.width_mm / 1e6 / CHAIR_AREA_M2 - 1e-9)
    elif request.rebar.enabled and request.shape == "footing":
        rebar_m = request.length_mm / 1000 * request.rebar.bars * LAP_FACTOR
        chairs = math.ceil(request.length_mm / 1000 / CHAIR_SPACING_M - 1e-9)
    rebar_material = context.materials.get("rebar") or {}
    rebar_pieces = math.ceil(rebar_m / ((rebar_material.get("piece_mm") or 6096) / 1000) - 1e-9) if rebar_m else 0

    source = "concrete"
    if context.practice == "india":
        return india_concrete(request, context, net_m3, total_m3, description, use_truck, readymix_m3, rebar_m, chairs)
    price_book_bag = (context.materials.get("concrete_bag") or {}).get("bag_kg") or 36.29
    price_book_bag_count = pricing.bags_needed(total_m3, price_book_bag, density)
    notes = [f"This is a truck job: {price_book_bag_count} bags by hand rarely saves money." if use_truck
             else f"Small pour: bags are practical. Yield assumes {density:,.0f} kg/m³ of placed concrete."]
    items = pricing.compact([
        pricing.material_item(context, "readymix", readymix_m3, "volume_m3", source) if use_truck
        else pricing.material_item(context, "concrete_bag", price_book_bag_count, "count", source),
        pricing.material_item(context, "rebar", rebar_m, "length_m", source),
        pricing.material_item(context, "rebar_chair", chairs, "count", source),
    ])
    return {"net_m3": net_m3, "total_m3": total_m3, "bags": bags, "readymix_m3": readymix_m3, "use_truck": use_truck,
            "rebar_m": rebar_m, "rebar_pieces": rebar_pieces, "chairs": chairs, "description": description,
            "notes": notes, "estimate_items": items}


def concrete_grade(context: CalcContext, code: str | None) -> dict[str, Any]:
    """Concrete grade row for `code`, falling back to the default-grade setting, then M20 proportions."""
    wanted = code or context.setting("concrete.default_grade", "M20")
    if wanted in context.concrete_grades:
        return context.concrete_grades[wanted]
    if context.concrete_grades:
        return next(iter(context.concrete_grades.values()))
    return {"code": "M20", "cement_parts": 1, "sand_parts": 1.5, "aggregate_parts": 3, "water_cement": 0.5, "strength_mpa": 20,
            "use_text": "RCC"}


def concrete_mix(context: CalcContext, grade: dict[str, Any], wet_m3: float) -> dict[str, float]:
    """Site-mix materials for a wet volume of a nominal-mix grade: dry volume = wet x 1.54, split by the parts."""
    cement_parts, sand_parts, aggregate_parts = (float(grade[key]) for key in ("cement_parts", "sand_parts", "aggregate_parts"))
    total_parts = cement_parts + sand_parts + aggregate_parts
    dry_m3 = wet_m3 * context.number("concrete.dry_factor", 1.54)
    cement_m3 = dry_m3 * cement_parts / total_parts
    cement_kg = cement_m3 * context.number("concrete.cement_kg_m3", 1440)
    bag_kg = float((context.materials.get("portland") or {}).get("bag_kg") or 50)
    return {"dry_m3": dry_m3, "cement_m3": cement_m3, "cement_kg": cement_kg,
            "cement_bags": math.ceil(cement_kg / bag_kg - 1e-9) if cement_kg > 0 else 0,
            "sand_m3": dry_m3 * sand_parts / total_parts, "aggregate_m3": dry_m3 * aggregate_parts / total_parts,
            "water_l": cement_kg * float(grade.get("water_cement") or 0.5)}


def india_concrete(request: ConcreteCalcIn, context: CalcContext, net_m3: float, total_m3: float, description: str, use_truck: bool,
                   readymix_m3: float, rebar_m: float, chairs: int) -> dict[str, Any]:
    """Concrete in Indian practice: grade (M20 = 1 : 1.5 : 3), cement bags, sand and jelly, or RMC; TMT steel by kg."""
    grade = concrete_grade(context, request.grade)
    mix = concrete_mix(context, grade, total_m3)
    proportion = f"1 : {float(grade['sand_parts']):g} : {float(grade['aggregate_parts']):g}"
    bar_dia = request.rebar.bar_dia_mm
    rebar_kg = pricing.steel_kg(rebar_m, bar_dia)
    source = "concrete"
    sand_density, aggregate_density = context.number("density.sand_t_m3", 1.6), context.number("density.aggregate_t_m3", 1.68)
    jelly = "jelly_40" if float(grade["strength_mpa"]) < 15 and "jelly_40" in context.materials else "jelly_20"
    site_mix = [pricing.material_item(context, "portland", mix["cement_bags"], "count", source, f"Cement for {grade['code']} concrete"),
                pricing.bulk_item(context, "masonry_sand", mix["sand_m3"], sand_density, source, f"M-sand for {grade['code']} concrete"),
                pricing.bulk_item(context, jelly, mix["aggregate_m3"], aggregate_density, source)]
    items = pricing.compact([
        *([pricing.material_item(context, "readymix", readymix_m3, "volume_m3", source, f"Ready-mix concrete (RMC) {grade['code']}")] if use_truck else site_mix),
        pricing.rebar_item(context, rebar_m, bar_dia, source),
        pricing.material_item(context, "binding_wire", rebar_kg * 0.01 / 1000, "mass_t", source) if rebar_kg else None,
        pricing.material_item(context, "cover_block", chairs * 2, "count", source) if chairs else None,
    ])
    curing = context.number("concrete.curing_days", 10)
    notes = [f"{grade['code']} nominal mix {proportion} by volume: wet concrete x {context.number('concrete.dry_factor', 1.54):g} = dry materials. "
             f"{grade['use_text']}",
             (f"{total_m3:.1f} m³ is a ready-mix (RMC) pour; site mix would need {mix['cement_bags']} bags and a mixer crew." if use_truck
              else f"Site mix with a 1-bag mixer: {mix['cement_bags']} bags of cement, water about {mix['water_l']:,.0f} litres "
                   f"(w/c {float(grade.get('water_cement') or 0.5):g})."),
             f"Cure by ponding or wet gunny bags for at least {curing:g} days."]
    return {"net_m3": net_m3, "total_m3": total_m3, "bags": [], "readymix_m3": readymix_m3, "use_truck": use_truck,
            "rebar_m": rebar_m, "rebar_pieces": math.ceil(rebar_m / 12 - 1e-9) if rebar_m else 0, "rebar_kg": rebar_kg, "bar_dia_mm": bar_dia,
            "chairs": chairs, "description": description, "practice": "india",
            "grade": {key: grade[key] for key in ("code", "cement_parts", "sand_parts", "aggregate_parts", "water_cement", "strength_mpa", "use_text")},
            "proportion": proportion, **mix, "notes": notes, "estimate_items": items}


# ---------------------------------------------------------------------------------------------------- mortar & weather
def mortar_batch(request: MortarCalcIn, context: CalcContext) -> dict[str, Any]:
    """Cement, lime and sand for a batch of a mortar type, in volumes and bags."""
    mortar = mortar_type(context, request.mortar_type)
    site_mix = site_mix_bags(context, mortar, request.batch_m3)
    proportion = f"{float(mortar['cement_parts']):g} : {float(mortar['lime_parts']):g} : {float(mortar['sand_parts']):g}"
    if context.practice == "india" and not float(mortar["lime_parts"]):
        proportion = f"{float(mortar['cement_parts']):g} : {float(mortar['sand_parts']):g}"
        return {"mortar_type": mortar, **site_mix, "proportion": proportion, "practice": "india",
                "notes": [f"Cement : sand {proportion} by volume. Dry volume = wet mortar x {context.number('takeoff.mortar_dry_factor', 1.33):g}.",
                          "Mix dry first, then add water; use within 30 minutes of adding water (initial setting time).",
                          "1 bag of cement (50 kg) = 1.23 cft; measure sand with a 1 cft box (about 28 litres)."]}
    return {"mortar_type": mortar, **site_mix, "proportion": proportion, "practice": "us",
            "notes": ["Proportions follow the ASTM C270 cement-lime proportion specification; sand is damp and loose.",
                      "Use mortar within 2½ hours of mixing; retemper with water only to restore workability."]}


def weather(request: WeatherIn, context: CalcContext | None = None) -> dict[str, Any]:
    """Laying advice at this temperature and wind: TMS 602 cold / hot weather, plus curing and monsoon advice for Indian sites."""
    advice = us_weather(request)
    if context is None or context.practice != "india":
        return advice
    brick_days, concrete_days = context.number("takeoff.curing_days", 7), context.number("concrete.curing_days", 10)
    if request.temp_c >= 35:
        advice["during"] = ["Work early morning and late afternoon; avoid laying between 12 and 3 pm in direct sun.",
                            "Soak bricks for a few hours before use and keep the sand heap damp and covered.",
                            "Mix small batches and use mortar within 30 minutes; do not retemper set mortar.",
                            *advice["during"][:1]]
    if request.rain:
        advice = {"level": "warn", "title": "Rain / monsoon: protect fresh work",
                  "during": ["Stop plastering and slab casting in heavy rain; keep cement bags on a raised, covered platform.",
                             "Do not lay saturated bricks; cover the top course with polythene at the end of the day."],
                  "after": []}
    advice["after"] = [*advice["after"],
                       f"Cure brickwork and plaster by wetting 3 times a day for {brick_days:g} days; concrete {concrete_days:g} days (IS 456)."]
    return advice


def us_weather(request: WeatherIn) -> dict[str, Any]:
    """What the TMS 602 cold- and hot-weather provisions ask of the crew at this temperature and wind."""
    temp_f = request.temp_c * 9 / 5 + 32
    wind_mph = request.wind_kmh / 1.609344
    if temp_f < 20:
        return {"level": "bad", "title": "Below 20°F (-7°C): enclosed and heated work only",
                "during": ["Heat sand and water so mortar is 40-120°F (4-49°C) when placed; keep it above freezing until used.",
                           "Heat masonry surfaces under construction to 40°F (4°C) or above.",
                           "Build an enclosure and run auxiliary heat to keep the air inside above 32°F (0°C).",
                           "Use dry units only. Never lay frozen or ice-covered units."],
                "after": ["Keep the enclosure and heat on so masonry stays above 32°F (0°C) for 24 hours (48 h for grouted work)."]}
    if temp_f < 25:
        wind_note = " Wind is over that now." if wind_mph > 15 else ""
        return {"level": "bad", "title": "20-25°F (-7 to -4°C): heat materials and surfaces",
                "during": ["Heat sand and water so mortar is 40-120°F (4-49°C); keep it above freezing until used.",
                           "Heat masonry surfaces under construction to 40°F (4°C).",
                           f"Put up windbreaks or enclosures when wind exceeds 15 mph (24 km/h).{wind_note}"],
                "after": ["Cover completed masonry with insulating blankets for 24 hours."]}
    if temp_f < 32:
        return {"level": "warn", "title": "25-32°F (-4 to 0°C): heat sand and water",
                "during": ["Heat sand and mixing water so mortar is 40-120°F (4-49°C).", "Keep mortar above freezing until it is used.",
                           "Remove ice or snow from units and the bed before laying."],
                "after": ["Cover completed masonry with a weather-resistive membrane for 24 hours."]}
    if temp_f < 40:
        return {"level": "warn", "title": "32-40°F (0-4°C): cold-weather procedures apply",
                "during": ["Heat sand or mixing water so mortar is 40-120°F (4-49°C).",
                           "Do not lay units with a surface temperature below 20°F (-7°C), or with frost on them."],
                "after": ["Cover completed masonry with a weather-resistive membrane for 24 hours."]}
    if temp_f > 115 or (temp_f > 105 and wind_mph > 8):
        return {"level": "bad", "title": "Extreme heat: shade and cool everything",
                "during": ["Keep sand piles damp and shaded; use cool mixing water (ice is fine if melted before use).",
                           "Shade mortar boards, units and the work area.",
                           "Spread mortar beds no more than 4 ft (1.2 m) ahead and set units within one minute of spreading.",
                           "Keep mixer, boards and tools wet; mix smaller batches."],
                "after": ["Fog-spray new walls until damp at least 3 times a day for 3 days."]}
    if temp_f > 100 or (temp_f > 90 and wind_mph > 8):
        return {"level": "warn", "title": "Hot-weather procedures apply",
                "during": ["Keep sand piles damp, use cool mixing water and keep mortar under 120°F (49°C).",
                           "Spread mortar beds no more than 4 ft (1.2 m) ahead and set units within one minute of spreading.",
                           "Wet down mortar boards and the mixer; consider pre-wetting very absorptive brick."],
                "after": ["Fog-spray new walls until damp 3 times a day for 3 days."]}
    return {"level": "ok", "title": "Normal laying conditions",
            "during": ["No special temperature measures required.",
                       "Wet very absorptive brick (initial rate of absorption over 30 g/min/30 in²) a few hours before laying so the surface is dry at placement."],
            "after": ["Cover the tops of unfinished walls at the end of the day against rain."]}


# ---------------------------------------------------------------------------------------------------- coursing
def course_step_label(course_height: float) -> str:
    """Smallest number of courses that lands on a whole inch or a 5 mm step: '3 courses = 8" (203 mm)'."""
    for courses in range(1, 9):
        span = courses * course_height
        inches = span / MM_PER_INCH
        if abs(inches - round(inches)) < 0.01:
            return f"{courses} course{'s' if courses > 1 else ''} = {round(inches)}\" ({round(span)} mm)"
        if abs(span - round(span / 5) * 5) < 0.3:
            return f"{courses} course{'s' if courses > 1 else ''} = {round(span)} mm ({feet_inches(span)})"
    return "bed joint included"


LANDMARK_TOLERANCE_MM = 1.5       # a sill/head within this of a story-pole mark sits on a bed joint


def courses_for_height(height_mm: float, course_height: float, landmarks_mm: list[float] | tuple[float, ...] = ()) -> tuple[int, float]:
    """Whole courses for a height and the bed-joint change per course that makes them fit exactly (mm).

    Every course count whose joint change stays within BED_JOINT_ADJUST_MM is a candidate; like a mason laying out a
    story pole, prefer the count that puts the most sills/heads (`landmarks_mm`) on a bed joint, then the smallest change.
    """
    if not course_height or height_mm <= 0:
        return 1, 0.0
    nearest = max(1, round(height_mm / course_height))
    candidates = [count for count in range(max(1, math.floor(height_mm / (course_height + BED_JOINT_ADJUST_MM))),
                                           math.ceil(height_mm / max(course_height - BED_JOINT_ADJUST_MM, 1e-6)) + 1)
                  if abs(height_mm / count - course_height) <= BED_JOINT_ADJUST_MM] or [nearest]

    def score(count: int) -> tuple[int, float]:
        """(landmarks on a mark, -joint change) - higher is better."""
        spacing = height_mm / count
        on_mark = sum(1 for landmark in landmarks_mm if landmark > 0 and abs(landmark - round(landmark / spacing) * spacing) <= LANDMARK_TOLERANCE_MM)
        return on_mark, -abs(height_mm / count - course_height)

    best = max(candidates, key=score)
    return best, (height_mm - best * course_height) / best


def coursing(request: CoursingCalcIn) -> dict[str, Any]:
    """Course height, whole courses to a target (with the bed-joint adjustment a story pole spreads over them),
    landmark alignment on that pole, bond along the wall and the story pole itself."""
    course_height = request.unit_height_mm + request.joint_mm
    module = request.unit_length_mm + request.joint_mm
    landmark_heights = [height for height in (request.sill_mm, request.head_mm) if height]
    best, joint_adjust = courses_for_height(request.target_mm, course_height, landmark_heights) if request.target_mm else (1, 0.0)
    joint_works = abs(joint_adjust) <= BED_JOINT_ADJUST_MM
    # the pole divides the target evenly when the joints can absorb the difference, else it keeps the natural course height
    pole_spacing = request.target_mm / best if request.target_mm and joint_works else course_height

    def pole_height(course: int) -> float:
        """Height to the top of `course` on the story pole."""
        return course * pole_spacing if course <= best else best * pole_spacing + (course - best) * course_height

    def nearest(name: str, height: float) -> dict[str, Any]:
        """Nearest pole mark to a landmark height and how far the landmark must move to land on it."""
        course = max(1, round(height / pole_spacing))
        return {"name": name, "height_mm": height, "course": course, "course_height_mm": pole_height(course),
                "adjust_mm": pole_height(course) - height}

    landmarks = [nearest("Top of wall", request.target_mm)]
    if request.sill_mm:
        landmarks.append(nearest("Window sill", request.sill_mm))
    if request.head_mm:
        landmarks.append(nearest("Head", request.head_mm))

    bond = None
    if request.wall_length_mm:
        units = (request.wall_length_mm + request.joint_mm) / module
        whole = math.floor(units + 1e-9)
        shorter_units, longer_units = math.floor(units * 2 + 1e-9) / 2, math.ceil(units * 2 - 1e-9) / 2
        bond = {"units": units, "whole_units": whole, "cut_mm": max(0.0, (units - whole) * module - request.joint_mm),
                "works": abs(units * 2 - round(units * 2)) * module / 2 <= max(MODULE_TOLERANCE_MM, whole * HEAD_JOINT_ADJUST_MM),
                "shorter_units": shorter_units, "longer_units": longer_units,
                "shorter_mm": shorter_units * module - request.joint_mm, "longer_mm": longer_units * module - request.joint_mm}

    tags = {best: "top of wall"}
    for landmark in landmarks[1:]:
        tags.setdefault(landmark["course"], landmark["name"].lower())
    top_course = min(400, max([best, *[landmark["course"] for landmark in landmarks]]) + 3)
    pole = [{"course": course, "height_mm": pole_height(course), "tag": tags.get(course, "")} for course in range(top_course, 0, -1)]
    return {"course_height_mm": course_height, "best_courses": best, "best_height_mm": best * course_height,
            "diff_mm": best * course_height - request.target_mm, "courses_per_m": 1000 / course_height,
            "joint_adjust_mm": joint_adjust, "joint_adjust_ok": joint_works, "pole_spacing_mm": pole_spacing,
            "step_label": course_step_label(course_height), "landmarks": landmarks, "bond": bond, "pole": pole}


# ---------------------------------------------------------------------------------------------------- pavers
def pavers(request: PaversCalcIn, context: CalcContext) -> dict[str, Any]:
    """Pavers with pattern waste, compacted base, bedding sand, fabric, edging and joint sand."""
    if request.shape == "rect":
        area_m2, perimeter_m = request.length_mm * request.width_mm / 1e6, 2 * (request.length_mm + request.width_mm) / 1000
    elif request.shape == "circle":
        area_m2, perimeter_m = math.pi * (request.diameter_mm / 2) ** 2 / 1e6, math.pi * request.diameter_mm / 1000
    else:
        area_m2, perimeter_m = request.area_m2, request.perimeter_mm / 1000
    waste_pct = context.lookup_value("paver_pattern", request.pattern_code, 10)
    paver_m2 = request.paver_length_mm * request.paver_width_mm / 1e6
    count = math.ceil(area_m2 / paver_m2 * (1 + waste_pct / 100) - 1e-9) if paver_m2 else 0
    base_m3 = area_m2 * request.base_mm / 1000 * (1 + context.number("pavers.base_compaction_pct", 15) / 100)
    sand_m3 = area_m2 * request.sand_mm / 1000 * 1.05
    base_t, sand_t = base_m3 * context.number("density.aggregate_t_m3", 1.68), sand_m3 * context.number("density.sand_t_m3", 1.6)
    coverage = context.number("pavers.polysand_coverage_m2", 4.6)
    polysand_bags = math.ceil(area_m2 / coverage - 1e-9) if coverage and area_m2 else 0
    fabric_m2, edge_m = area_m2 * 1.1, perimeter_m * 1.05
    mason_days = area_m2 / context.number("labor.paver_m2_per_day", 9.3)

    unit = context.unit_types.get(request.unit_code or "") or {
        "code": None, "name": f"{round(request.paver_length_mm)} x {round(request.paver_width_mm)} mm", "category": "paver", "price_each": 0}
    source = "pavers"
    items = pricing.compact([
        pricing.unit_item(unit, count, source),
        pricing.bulk_item(context, "gravel_base", base_m3, context.number("density.aggregate_t_m3", 1.68), source),
        pricing.bulk_item(context, "bedding_sand", sand_m3, context.number("density.sand_t_m3", 1.6), source),
        pricing.material_item(context, "geotextile", fabric_m2, "area_m2", source) if context.practice != "india" else None,
        pricing.material_item(context, "edge_restraint", edge_m, "length_m", source),
        pricing.material_item(context, "polymeric_sand", polysand_bags, "count", source) if context.practice != "india" else None,
        *labour_items(context, mason_days, source),
    ])
    return {"area_m2": area_m2, "perimeter_m": perimeter_m, "waste_pct": waste_pct, "pavers": count,
            "area_with_waste_m2": area_m2 * (1 + waste_pct / 100), "base_m3": base_m3, "base_t": base_t,
            "sand_m3": sand_m3, "sand_t": sand_t, "fabric_m2": fabric_m2, "edge_m": edge_m, "polysand_bags": polysand_bags,
            "mason_days": mason_days,
            "notes": ["Base is crushed aggregate with a compaction allowance; joint-sand coverage depends on joint width, check the bag."],
            "estimate_items": items}
