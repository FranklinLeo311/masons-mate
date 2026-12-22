"""Site and finishing calculators added for Indian sites: plastering, tiles, painting, steel (bar list) and the
whole-house cost estimate (built-up area x rate, thumb-rule materials, cost split and stage-wise payments, EMI).

Pure functions of (input model, CalcContext) like masonry_calc. Inputs in mm / m², results metric; every rate, factor and
split comes from brisk.app_settings and the pick lists (cost_split, payment_stage), never from constants here.
"""
from __future__ import annotations

import math
from typing import Any

from app.common.units import M2_PER_FT2, M3_PER_FT3
from app.services import pricing
from app.services.calc_models import HouseCostIn, PaintCalcIn, PlasterCalcIn, SteelCalcIn, TilesCalcIn
from app.services.catalog import CalcContext
from app.services.masonry_calc import india_mix_volumes, mortar_type

PLASTER_DEFAULT_MIX = {"internal": "1:6", "external": "1:4", "ceiling": "1:3"}
TILE_BED_MIX = "1:4"
# display unit of a thumb-rule quantity -> (price dimension, factor into that dimension's SI base)
QUANTITY_BASE = {"bag": ("count", 1.0), "ea": ("count", 1.0), "l": ("count", 1.0), "cft": ("volume_m3", M3_PER_FT3),
                 "kg": ("mass_t", 0.001), "ft2": ("area_m2", M2_PER_FT2)}


def cement_bags(context: CalcContext, cement_m3: float) -> int:
    """Whole 50 kg bags for a loose cement volume (bulk density setting)."""
    bag_kg = float((context.materials.get("portland") or {}).get("bag_kg") or 50)
    kilograms = cement_m3 * context.number("concrete.cement_kg_m3", 1440)
    return math.ceil(kilograms / bag_kg - 1e-9) if kilograms > 0 else 0


def mortar_by_code(context: CalcContext, code: str) -> dict[str, Any]:
    """A cement : sand mix by code, or a plain ratio when the code is not in the table."""
    if code in context.mortar_types:
        return context.mortar_types[code]
    parts = code.split(":")
    if len(parts) == 2 and all(part.strip().replace(".", "", 1).isdigit() for part in parts):
        return {"code": code, "cement_parts": float(parts[0]), "lime_parts": 0, "sand_parts": float(parts[1])}
    return mortar_type(context, None)


# ---------------------------------------------------------------------------------------------------- plaster
def plaster(request: PlasterCalcIn, context: CalcContext) -> dict[str, Any]:
    """Cement bags, plastering sand and labour for a plaster coat of the surface's thickness and mix."""
    area_m2 = request.area_m2 or request.length_mm * request.height_mm / 1e6 * request.sides
    area_m2 = max(0.0, area_m2 - request.deductions_m2)
    thickness = request.thickness_mm or context.number(f"plaster.{request.surface}_mm", {"internal": 12, "external": 20, "ceiling": 6}[request.surface])
    mix = mortar_by_code(context, request.mortar_type or PLASTER_DEFAULT_MIX[request.surface])
    wet_m3 = area_m2 * thickness / 1000 * (1 + context.number("plaster.waste_pct", 10) / 100)
    dry_factor = context.number("plaster.dry_factor", 1.27)
    total_parts = float(mix["cement_parts"]) + float(mix["sand_parts"])
    dry_m3 = wet_m3 * dry_factor
    cement_m3, sand_m3 = dry_m3 * float(mix["cement_parts"]) / total_parts, dry_m3 * float(mix["sand_parts"]) / total_parts
    bags = cement_bags(context, cement_m3)
    source = "plaster"
    items = pricing.compact([
        pricing.material_item(context, "portland", bags, "count", source, f"Cement for {mix['code']} plaster ({request.surface})"),
        pricing.bulk_item(context, "plaster_sand", sand_m3, context.number("density.sand_t_m3", 1.6), source),
        pricing.material_item(context, "plaster_labour", area_m2, "area_m2", source, f"Plastering labour, {thickness:g} mm {request.surface}"),
    ])
    notes = [f"{thickness:g} mm {request.surface} plaster in {mix['code']}: wet volume x {dry_factor:g} = dry cement and sand, "
             f"plus {context.number('plaster.waste_pct', 10):g}% for rebound and uneven walls.",
             f"Hack or wet the wall before plastering; cure {context.number('takeoff.curing_days', 7):g} days."]
    return {"area_m2": area_m2, "thickness_mm": thickness, "mortar_type": mix["code"], "wet_m3": wet_m3, "dry_m3": dry_m3,
            "cement_bags": bags, "cement_m3": cement_m3, "sand_m3": sand_m3, "notes": notes, "estimate_items": items}


# ---------------------------------------------------------------------------------------------------- tiles
def tiles(request: TilesCalcIn, context: CalcContext) -> dict[str, Any]:
    """Tiles and boxes (with waste), skirting, and the cement-sand bed under floor tiles."""
    floor_m2 = request.area_m2 or request.length_mm * request.width_mm / 1e6
    perimeter_mm = 2 * (request.length_mm + request.width_mm) if request.length_mm and request.width_mm else 0
    skirting_m2 = max(0.0, perimeter_mm - request.door_gaps_mm) * request.skirting_mm / 1e6 if request.skirting_mm else 0.0
    tiled_m2 = floor_m2 + skirting_m2
    waste_pct = request.waste_pct if request.waste_pct is not None else context.number("finish.tile_waste_pct", 8)
    tile_m2 = request.tile_length_mm * request.tile_width_mm / 1e6
    tile_count = math.ceil(tiled_m2 * (1 + waste_pct / 100) / tile_m2 - 1e-9) if tile_m2 and tiled_m2 else 0
    boxes = math.ceil(tile_count / request.tiles_per_box - 1e-9) if tile_count else 0
    bed_mm = request.bed_mm if request.bed_mm is not None else (context.number("finish.tile_bed_mm", 20) if request.kind == "floor" else 0)
    bed = mortar_by_code(context, TILE_BED_MIX)
    bed_cement_m3, _lime, bed_sand_m3 = india_mix_volumes(context, bed, floor_m2 * bed_mm / 1000) if bed_mm else (0.0, 0.0, 0.0)
    bags = cement_bags(context, bed_cement_m3)
    source = "tiles"
    tile_code = "floor_tile" if request.kind == "floor" else "wall_tile"
    items = pricing.compact([
        pricing.material_item(context, tile_code, boxes * request.tiles_per_box * tile_m2, "area_m2", source,
                              f"{(context.materials.get(tile_code) or {}).get('name', 'Tiles')} ({boxes} boxes)"),
        pricing.material_item(context, "portland", bags, "count", source, f"Cement for {bed_mm:g} mm tile bed ({TILE_BED_MIX})") if bags else None,
        pricing.bulk_item(context, "masonry_sand", bed_sand_m3, context.number("density.sand_t_m3", 1.6), source, "M-sand for tile bed") if bed_sand_m3 else None,
        pricing.material_item(context, "tile_labour", tiled_m2, "area_m2", source),
    ])
    return {"floor_m2": floor_m2, "skirting_m2": skirting_m2, "tiled_m2": tiled_m2, "waste_pct": waste_pct, "tiles": tile_count,
            "boxes": boxes, "box_m2": request.tiles_per_box * tile_m2, "bed_mm": bed_mm, "bed_cement_bags": bags, "bed_sand_m3": bed_sand_m3,
            "notes": [f"{waste_pct:g}% added for cutting and breakage; buy whole boxes from the same batch (shade) number.",
                      "Joint filler / epoxy grout and tile spacers are not included."],
            "estimate_items": items}


# ---------------------------------------------------------------------------------------------------- paint
def paint(request: PaintCalcIn, context: CalcContext) -> dict[str, Any]:
    """Paint, primer and wall putty for a room or an area."""
    if request.area_m2:
        area_m2 = request.area_m2
    else:
        walls_m2 = 2 * (request.length_mm + request.width_mm) * request.height_mm / 1e6
        area_m2 = walls_m2 + (request.length_mm * request.width_mm / 1e6 if request.include_ceiling else 0)
    area_m2 = max(0.0, area_m2 - request.deductions_m2)
    coverage = context.number("finish.paint_coverage_m2_l", 9.3)
    paint_l = area_m2 * request.coats / coverage if coverage else 0.0
    primer_l = area_m2 / context.number("finish.primer_coverage_m2_l", 9.3) if request.primer else 0.0
    putty_kg = area_m2 * context.number("finish.putty_kg_m2", 1.1) if request.putty else 0.0
    source = "paint"
    items = pricing.compact([
        pricing.material_item(context, "wall_putty", putty_kg / 1000, "mass_t", source) if putty_kg else None,
        pricing.material_item(context, "paint_primer", primer_l, "count", source) if primer_l else None,
        pricing.material_item(context, "paint_emulsion", paint_l, "count", source, f"Emulsion paint, {request.coats} coats"),
        pricing.material_item(context, "painting_labour", area_m2, "area_m2", source),
    ])
    return {"area_m2": area_m2, "paint_l": paint_l, "primer_l": primer_l, "putty_kg": putty_kg, "coats": request.coats,
            "notes": ["Buy paint in 1, 4, 10 and 20 litre tins; coverage drops on rough or porous plaster."],
            "estimate_items": items}


# ---------------------------------------------------------------------------------------------------- steel
def steel(request: SteelCalcIn, context: CalcContext) -> dict[str, Any]:
    """Weight of a bar list (d² / 162 kg per m), stock bars to buy per diameter and binding wire."""
    rows = []
    by_dia: dict[float, float] = {}
    for row in request.rows:
        length_m = row.length_mm / 1000 * row.count
        kg = pricing.steel_kg(length_m, row.dia_mm)
        by_dia[row.dia_mm] = by_dia.get(row.dia_mm, 0.0) + length_m
        rows.append({"label": row.label or f"{row.dia_mm:g} mm bars", "dia_mm": row.dia_mm, "count": row.count, "length_mm": row.length_mm,
                     "total_m": length_m, "kg_per_m": row.dia_mm ** 2 / 162, "kg": kg})
    stock_m = request.stock_length_mm / 1000
    summary = [{"dia_mm": dia, "total_m": metres, "kg": pricing.steel_kg(metres, dia),
                "stock_bars": math.ceil(metres / stock_m - 1e-9) if stock_m else 0} for dia, metres in sorted(by_dia.items())]
    total_kg = sum(entry["kg"] for entry in summary)
    source = "steel"
    items = pricing.compact([*(pricing.rebar_item(context, entry["total_m"], entry["dia_mm"], source) for entry in summary),
                             pricing.material_item(context, "binding_wire", total_kg * 0.01 / 1000, "mass_t", source)])
    return {"rows": rows, "by_dia": summary, "total_kg": total_kg, "binding_wire_kg": total_kg * 0.01,
            "notes": ["Weight = d² / 162 kg per metre (d in mm). Binding wire taken as 1% of the steel weight."],
            "estimate_items": items}


# ---------------------------------------------------------------------------------------------------- house cost
def emi(principal: float, annual_rate_pct: float, years: int) -> float:
    """Monthly instalment of a reducing-balance loan."""
    months = years * 12
    if principal <= 0 or months <= 0:
        return 0.0
    monthly_rate = annual_rate_pct / 12 / 100
    if not monthly_rate:
        return principal / months
    growth = (1 + monthly_rate) ** months
    return principal * monthly_rate * growth / (growth - 1)


def house_cost(request: HouseCostIn, context: CalcContext) -> dict[str, Any]:
    """Whole-house budget from built-up area: cost, thumb-rule material quantities, cost split, stage payments, EMI."""
    built_up_m2 = request.floor_area_m2 * request.floors
    built_up_sqft = built_up_m2 / M2_PER_FT2
    porch_sqft = request.porch_area_m2 / M2_PER_FT2
    rate = request.rate_per_sqft or context.number(f"costing.rate_{request.quality}", {"basic": 2000, "standard": 2400, "premium": 3000}[request.quality])
    porch_rate = rate * context.number("costing.porch_rate_pct", 60) / 100
    building = built_up_sqft * rate + porch_sqft * porch_rate
    compound_rft = request.compound_wall_mm / 304.8
    extras = [
        {"code": "compound_wall", "label": "Compound wall", "quantity": compound_rft, "unit_code": "ft", "rate": context.number("costing.compound_wall_rft", 1800)},
        {"code": "sump", "label": f"Sump {request.sump_litres:,.0f} litres", "quantity": 1 if request.sump_litres else 0, "unit_code": "ls",
         "rate": request.sump_litres * context.number("costing.sump_per_litre", 12)},
        {"code": "septic", "label": "Septic tank", "quantity": 1 if request.septic_tank else 0, "unit_code": "ls", "rate": context.number("costing.septic_lumpsum", 75000)},
    ]
    extras = [{**extra, "amount": extra["quantity"] * extra["rate"]} for extra in extras if extra["quantity"]]
    total = building + sum(extra["amount"] for extra in extras)

    labour_pct = context.number("costing.labour_pct", 30)
    materials_budget = building * (1 - labour_pct / 100)
    splits = context.lookups.get("cost_split", [])
    split_total = sum(float(entry["value_number"] or 0) for entry in splits) or 1
    breakdown = [{"code": "labour", "label": "Labour", "pct": labour_pct, "amount": building * labour_pct / 100}] + [
        {"code": entry["code"], "label": entry["name"], "pct": float(entry["value_number"] or 0) / split_total * (100 - labour_pct),
         "amount": materials_budget * float(entry["value_number"] or 0) / split_total} for entry in splits]

    quantity_rows = [  # (code, label, quantity in its display unit, unit_code, price-book material)
        ("cement", "Cement", built_up_sqft * context.number("costing.cement_bags_sqft", 0.4), "bag", "portland"),
        ("sand", "Sand", built_up_sqft * context.number("costing.sand_cft_sqft", 1.8), "cft", "masonry_sand"),
        ("aggregate", "Jelly (aggregate)", built_up_sqft * context.number("costing.jelly_cft_sqft", 1.35), "cft", "jelly_20"),
        ("steel", "Steel (TMT)", built_up_sqft * context.number("costing.steel_kg_sqft", 4), "kg", "rebar"),
        ("bricks", "Bricks", built_up_sqft * context.number("costing.bricks_sqft", 8), "ea", None),
        ("paint", "Paint", built_up_sqft * context.number("costing.paint_l_sqft", 0.18), "l", "paint_emulsion"),
        ("tiles", "Flooring tiles", built_up_sqft * context.number("costing.tiles_sqft_sqft", 1.3), "ft2", "floor_tile"),
    ]
    quantities = []
    for code, label, quantity, unit_code, material_code in quantity_rows:
        dimension, to_base = QUANTITY_BASE[unit_code]
        cost = None
        if material_code:
            line = pricing.material_item(context, material_code, quantity * to_base, dimension, "costing")
            cost = line["quantity"] * line["unit_price"] if line else None
        else:
            brick = context.unit_types.get(str(context.setting("takeoff.default_unit", "")))
            cost = quantity * float(brick["price_each"]) if brick else None
        quantities.append({"code": code, "label": label, "quantity": quantity, "unit_code": unit_code, "price_book_cost": cost})

    stages = context.lookups.get("payment_stage", [])
    stage_total = sum(float(entry["value_number"] or 0) for entry in stages) or 1
    running = 0.0
    schedule = []
    for entry in stages:
        pct = float(entry["value_number"] or 0) / stage_total * 100
        running += pct
        schedule.append({"code": entry["code"], "label": entry["name"], "pct": pct, "amount": building * pct / 100, "cumulative_pct": running})

    loan_rate = request.loan_rate_pct if request.loan_rate_pct is not None else context.number("costing.loan_rate_pct", 8.5)
    monthly = emi(request.loan_amount, loan_rate, request.loan_years)
    source = "costing"
    city = context.setting("region.city", "")
    items = [{"item_code": None, "description": f"House construction, {request.quality} finish, G+{request.floors - 1}"
                                                  f"{' · ' + str(city) if city else ''} (built-up area)",
              "quantity": round(built_up_sqft, 2), "unit_code": "ft2", "unit_price": round(rate, 2), "source": source}]
    if porch_sqft:
        items.append({"item_code": None, "description": "Car porch / sit-out", "quantity": round(porch_sqft, 2), "unit_code": "ft2",
                      "unit_price": round(porch_rate, 2), "source": source})
    items += [{"item_code": None, "description": extra["label"], "quantity": round(extra["quantity"], 2), "unit_code": extra["unit_code"],
               "unit_price": round(extra["rate"], 2), "source": source} for extra in extras]
    return {"built_up_m2": built_up_m2, "built_up_sqft": built_up_sqft, "porch_sqft": porch_sqft, "rate_per_sqft": rate,
            "porch_rate_per_sqft": porch_rate, "building_cost": building, "extras": extras, "total": total,
            "cost_per_sqft": total / built_up_sqft if built_up_sqft else 0, "breakdown": breakdown, "quantities": quantities,
            "stages": schedule, "loan": {"amount": request.loan_amount, "rate_pct": loan_rate, "years": request.loan_years, "emi": monthly,
                                         "total_payable": monthly * request.loan_years * 12,
                                         "interest": monthly * request.loan_years * 12 - request.loan_amount if monthly else 0},
            "notes": [f"Rates are typical {city or 'local'} figures for {request.quality} finish; change them under Settings > House cost.",
                      "Quantities use common Indian thumb rules per sq ft of built-up area; take off walls, slabs and steel for a firm quote."],
            "estimate_items": items}
