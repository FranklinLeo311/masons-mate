"""Tests of the pure calculation logic (no database): calculators, design take-off, unit conversion and estimate totals.

The context mirrors the seed data in sql/setup/02_brisk_metadata.sql.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.common.units import both_units, feet_inches, to_price_unit  # noqa: E402
from app.services import design_takeoff, masonry_calc  # noqa: E402
from app.services.calc_models import (ConcreteCalcIn, CoursingCalcIn, MortarCalcIn, PaversCalcIn, RebarIn, UnitDims,  # noqa: E402
                                      WallCalcIn, WallOpening, WeatherIn)
from app.services.catalog import CalcContext  # noqa: E402
from app.services.estimates import compute_totals  # noqa: E402

SEED_FILE = Path(__file__).resolve().parents[1] / "sql" / "setup" / "02_brisk_metadata.sql"


def unit(code, name, category, length, height, depth, joint, voids=0.0, price=1.0, color="#A9472E"):
    """A unit_types row as the catalog service returns it."""
    return {"code": code, "name": name, "category": category, "length_mm": length, "height_mm": height, "depth_mm": depth,
            "joint_mm": joint, "core_void_pct": voids, "price_each": price, "units_per_day": None, "color_hex": color}


def material(code, unit_code, price, bag_kg=None, piece_mm=None, name=None):
    """A materials row as the catalog service returns it."""
    return {"code": code, "name": name or code, "unit_code": unit_code, "price": price, "bag_kg": bag_kg, "piece_mm": piece_mm}


@pytest.fixture
def context() -> CalcContext:
    """Calc context with the seeded defaults that the tests rely on."""
    return CalcContext(
        settings={"takeoff.unit_waste_pct": 5, "takeoff.mortar_waste_pct": 25, "takeoff.mortar_type": "S", "takeoff.concrete_waste_pct": 10,
                  "labor.brick_per_day": 500, "labor.block_per_day": 150, "labor.paver_m2_per_day": 9.3,
                  "design.tie_area_m2": 0.248, "design.joint_reinf_spacing_mm": 406, "design.lintel_bearing_mm": 200,
                  "design.footing_width_mm": 450, "design.footing_depth_mm": 250, "design.slab_thickness_mm": 100,
                  "density.concrete_kg_m3": 2200, "density.mortar_kg_m3": 2000, "density.sand_t_m3": 1.6, "density.aggregate_t_m3": 1.68,
                  "density.portland_kg_m3": 1506, "density.lime_kg_m3": 640, "density.masonry_cement_kg_m3": 1121,
                  "concrete.truck_threshold_m3": 0.75, "pavers.base_compaction_pct": 15, "pavers.polysand_coverage_m2": 4.6},
        unit_types={row["code"]: row for row in [
            unit("modular", "Modular brick", "brick", 193.7, 57.2, 92.1, 9.5, price=0.75),
            unit("cmu4", '4" CMU block', "block", 397, 194, 92, 9.5, price=1.85),
            unit("cmu8", '8" CMU block', "block", 397, 194, 194, 9.5, voids=48, price=2.60),
            unit("paver-holland", "Holland paver", "paver", 198, 98, 60, 2, price=0.55)]},
        mortar_types={"S": {"code": "S", "cement_parts": 1, "lime_parts": 0.5, "sand_parts": 4.5},
                      "N": {"code": "N", "cement_parts": 1, "lime_parts": 1, "sand_parts": 6}},
        materials={row["code"]: row for row in [
            material("premix_mortar", "bag", 9.5, bag_kg=36.29), material("masonry_cement", "bag", 15, bag_kg=31.75),
            material("portland", "bag", 16, bag_kg=42.64), material("hydrated_lime", "bag", 14, bag_kg=22.68),
            material("masonry_sand", "ton", 45), material("grout", "yd3", 185), material("veneer_tie", "ea", 0.3),
            material("joint_reinf", "ea", 6.5, piece_mm=3048), material("lintel", "ft", 9), material("concrete_bag", "bag", 6.75, bag_kg=36.29),
            material("readymix", "yd3", 175), material("rebar", "ea", 14, piece_mm=6096), material("rebar_chair", "ea", 0.35),
            material("gravel_base", "ton", 38), material("bedding_sand", "ton", 42), material("edge_restraint", "ft", 3.2),
            material("geotextile", "ft2", 0.3), material("polymeric_sand", "bag", 32, bag_kg=22.68), material("mason_day", "day", 420)]},
        lookups={"paver_pattern": [{"code": "herring45", "value_number": 15}, {"code": "running", "value_number": 5}]},
    )


def seed_template(code: str) -> dict:
    """A design template's JSON, read from the seed SQL so the test checks the shipped data."""
    sql = SEED_FILE.read_text(encoding="utf-8-sig")
    match = re.search(rf"\('{re.escape(code)}', '.*?', '.*?', '(\{{.*?\}})', \d+\)", sql)
    assert match, f"template {code} not found in seed"
    return json.loads(match.group(1).replace("''", "'"))


# ---------------------------------------------------------------- units
def test_feet_inches_formatting():
    assert feet_inches(2438.4) == "8' 0\""
    assert feet_inches(203.2) == '8"'
    assert feet_inches(9.525) == '3/8"'
    assert both_units(2438.4) == "8' 0\" (2,438 mm)"


def test_price_unit_conversion():
    assert to_price_unit(0.764554858, "volume_m3", "yd3") == pytest.approx(1.0)
    assert to_price_unit(0.90718474, "mass_t", "ton") == pytest.approx(1.0)
    assert to_price_unit(10, "length_m", "ea", piece_mm=3048) == 4      # 10 m of 10 ft ladder wire -> 4 pieces
    assert to_price_unit(5, "area_m2", "bag") == 5                      # incompatible pair keeps the quantity


# ---------------------------------------------------------------- wall
def test_modular_brick_wall_matches_industry_figures(context):
    result = masonry_calc.wall(WallCalcIn(length_mm=7315.2, height_mm=2438.4, unit_code="modular",
                                          openings=[WallOpening(width_mm=1219.2, height_mm=1219.2, quantity=2)]), context)
    per_sqft = result["units_per_m2"] * 0.09290304
    assert per_sqft == pytest.approx(6.86, abs=0.02)                    # 6.86 modular brick per sq ft with 3/8 in joints
    assert result["net_m2"] == pytest.approx(7.3152 * 2.4384 - 2 * 1.2192 ** 2, rel=1e-6)
    assert result["course_height_mm"] == pytest.approx(66.7)            # 2 1/4 in brick + 3/8 in joint
    assert any("bed joint" in note for note in result["notes"])         # 8 ft = 37 courses with joints closed ~0.8 mm
    mortar_cuft_per_1000 = result["mortar_m3"] / 1.25 / result["units_before_waste"] * 1000 / 0.0283168
    assert 7.5 < mortar_cuft_per_1000 < 8.5                             # BIA: about 8 cu ft per 1000 modular, before waste
    assert result["ties"] == math.ceil(result["net_m2"] / 0.248)
    codes = [item["item_code"] for item in result["estimate_items"]]
    assert codes[:2] == ["modular", "premix_mortar"] and "mason_day" in codes


def test_custom_size_and_block_grout(context):
    custom = masonry_calc.wall(WallCalcIn(length_mm=3000, height_mm=1000, unit=UnitDims(length_mm=290, height_mm=90, depth_mm=90, joint_mm=10)), context)
    assert custom["units_per_m2"] == pytest.approx(1e6 / (300 * 100))
    assert custom["estimate_items"][0]["unit_price"] == 0                # custom sizes carry no price
    block = masonry_calc.wall(WallCalcIn(length_mm=6096, height_mm=2438.4, unit_code="cmu8", grout_spacing_mm=200), context)
    assert block["ties"] == 0 and block["joint_reinf_runs"] == 6
    assert block["grout_m3"] > 0
    with pytest.raises(Exception):
        masonry_calc.wall(WallCalcIn(length_mm=1000, height_mm=1000), context)


# ---------------------------------------------------------------- concrete, mortar, weather
def test_concrete_slab_with_rebar(context):
    result = masonry_calc.concrete(ConcreteCalcIn(shape="slab", length_mm=3657.6, width_mm=3048, thickness_mm=101.6,
                                                  rebar=RebarIn(enabled=True, spacing_mm=457.2, cover_mm=76.2)), context)
    assert result["net_m3"] == pytest.approx(1.1326, abs=1e-3)          # 12 x 10 ft x 4 in = 1.48 cu yd
    assert result["use_truck"] is True
    assert result["readymix_m3"] == 1.25
    eighty_lb = next(bag for bag in result["bags"] if bag["label"] == "80 lb")
    assert eighty_lb["count"] == math.ceil(result["total_m3"] / (36.29 / 2200))
    assert result["rebar_pieces"] > 0 and result["estimate_items"][0]["item_code"] == "readymix"


def test_mortar_type_s_proportions(context):
    result = masonry_calc.mortar_batch(MortarCalcIn(mortar_type="S", batch_m3=0.45), context)
    assert result["sand_m3"] == pytest.approx(0.45)
    assert result["cement_m3"] == pytest.approx(0.1)                     # 1 : 1/2 : 4 1/2 -> cement is 1/4.5 of sand
    assert result["lime_m3"] == pytest.approx(0.05)


@pytest.mark.parametrize("temp_c, level", [(-10, "bad"), (-5, "bad"), (-2, "warn"), (2, "warn"), (20, "ok"), (39, "warn"), (47, "bad")])
def test_weather_levels(temp_c, level):
    assert masonry_calc.weather(WeatherIn(temp_c=temp_c, wind_kmh=0))["level"] == level


# ---------------------------------------------------------------- coursing, pavers
def test_modular_coursing_and_bond():
    result = masonry_calc.coursing(CoursingCalcIn(unit_height_mm=57.15, unit_length_mm=193.675, joint_mm=9.525, target_mm=2438.4,
                                                  sill_mm=914.4, head_mm=2032, wall_length_mm=5283.2))
    # 36.57 courses: 36 and 37 both fit within 1/16 in per joint; 36 puts the 6' 8" door head on a bed joint, so it wins
    assert result["best_courses"] == 36
    assert result["joint_adjust_ok"] and abs(result["joint_adjust_mm"]) < 1.6
    assert result["pole"][-1]["height_mm"] == pytest.approx(2438.4 / 36)  # the pole spreads the height evenly
    head = result["landmarks"][2]
    assert head["course"] == 30 and abs(head["adjust_mm"]) < 0.1         # 6' 8" = 30 courses of 8"/3
    assert result["bond"]["works"] is True                              # 17' 4" = 26 modular units
    assert result["pole"][0]["course"] >= 36 and result["pole"][-1]["course"] == 1


def test_pavers_patio(context):
    result = masonry_calc.pavers(PaversCalcIn(shape="rect", length_mm=4876.8, width_mm=3657.6, unit_code="paver-holland",
                                              paver_length_mm=198, paver_width_mm=98, pattern_code="herring45", base_mm=101.6, sand_mm=25.4), context)
    assert result["waste_pct"] == 15
    assert result["pavers"] == math.ceil(result["area_m2"] / (0.198 * 0.098) * 1.15)
    assert result["perimeter_m"] == pytest.approx(17.0688)
    assert {item["item_code"] for item in result["estimate_items"]} >= {"paver-holland", "gravel_base", "bedding_sand", "polymeric_sand"}


# ---------------------------------------------------------------- design take-off
def test_starter_home_template_takeoff(context):
    design = seed_template("starter-home")
    result = design_takeoff.takeoff(design, context)
    assert len(result["walls"]) == 6
    assert result["totals"]["corner_count"] >= 4
    assert result["totals"]["floor_area_m2"] == pytest.approx(12.192 * 9.144, rel=1e-3)   # closed 40 x 30 ft loop
    assert result["totals"]["lintel_count"] == 9                       # every door/window has masonry above
    exterior = [row for row in result["walls"] if row["kind"] == "exterior"]
    assert all(row["height_on_course"] and row["length_on_module"] for row in exterior)     # template is drawn on module
    assert result["warnings"] == []                                     # story pole picks 36 courses so every sill and head lands
    codes = {row["unit_code"] for row in result["units_by_type"]}
    assert codes == {"modular", "cmu4"}
    assert any(item["item_code"] == "readymix" for item in result["estimate_items"])


def test_off_module_wall_warns(context):
    design = {"settings": {"default_unit_code": "modular"}, "openings": [], "labels": [],
              "walls": [{"id": "w1", "x1": 0, "y1": 0, "x2": 5000, "y2": 0, "height_mm": 1030, "unit_code": "modular", "wythes": 1, "kind": "garden"}]}
    result = design_takeoff.takeoff(design, context)
    row = result["walls"][0]
    assert not row["height_on_course"] and not row["length_on_module"]
    assert len(result["warnings"]) == 2


def test_v1_design_is_normalised_to_one_floor_and_gable_roof():
    from app.common.design_model import normalize_design
    upgraded = normalize_design(seed_template("starter-home"))
    assert upgraded["version"] == 2 and [floor["id"] for floor in upgraded["floors"]] == ["f1"]
    assert all(wall["floor_id"] == "f1" for wall in upgraded["walls"])
    assert upgraded["roof"]["type"] == "gable" and upgraded["roof"]["pitch_deg"] == 30


def three_storey_house(roof_type: str) -> dict:
    """A 30 x 20 ft box repeated on three floors (2438.4 mm walls, 150 mm slabs) with the given roof."""
    def box(floor_id: str) -> list[dict]:
        points = [(0, 0), (9144, 0), (9144, 6096), (0, 6096)]
        return [{"id": f"{floor_id}-w{index}", "x1": points[index][0], "y1": points[index][1], "x2": points[(index + 1) % 4][0],
                 "y2": points[(index + 1) % 4][1], "height_mm": 2438.4, "unit_code": "modular", "wythes": 1, "bond": "running",
                 "kind": "exterior", "floor_id": floor_id} for index in range(4)]
    floors = [{"id": f"f{number}", "name": name, "height_mm": 2438.4, "slab_mm": 150} for number, name in ((1, "Ground floor"), (2, "First floor"), (3, "Second floor"))]
    return {"version": 2, "settings": {"show_slab": True}, "floors": floors, "walls": box("f1") + box("f2") + box("f3"), "openings": [], "labels": [],
            "roof": {"type": roof_type, "pitch_deg": 30, "overhang_mm": 0, "covering_code": "roof_shingles", "ridge_axis": "auto", "slab_mm": 150}}


def test_three_storey_floors_and_slabs(context):
    context.materials["roof_shingles"] = material("roof_shingles", "ft2", 1.25)
    result = design_takeoff.takeoff(three_storey_house("hip"), context)
    floors = result["floors"]
    assert [row["elevation_mm"] for row in floors] == pytest.approx([0, 2588.4, 5176.8])
    assert all(row["floor_area_m2"] == pytest.approx(9.144 * 6.096) for row in floors)
    assert floors[1]["slab_m3"] == pytest.approx(9.144 * 6.096 * 0.15)       # first floor stands on a 150 mm slab
    assert floors[0]["slab_m3"] == pytest.approx(9.144 * 6.096 * 0.10)       # ground slab from the setting
    assert result["totals"]["floor_count"] == 3 and result["totals"]["corner_count"] == 12
    upper_walls = [row for row in result["walls"] if row["floor_id"] == "f3"]
    assert all(row["base_mm"] == pytest.approx(5176.8) for row in upper_walls)
    footing_only_ground = 2 * (9.144 + 6.096) * 0.45 * 0.25
    assert result["totals"]["footing_m3"] == pytest.approx(footing_only_ground)
    descriptions = [item["description"] for item in result["estimate_items"]]
    assert "Ready-mix concrete, upper floor slabs" in descriptions and "Rebar, upper floor slabs" in descriptions


def test_roof_types(context):
    context.materials["roof_shingles"] = material("roof_shingles", "ft2", 1.25)
    context.materials["ridge_cap"] = material("ridge_cap", "ft", 3.5)
    gable = design_takeoff.takeoff(three_storey_house("gable"), context)["roof"]
    assert gable["ridge_m"] == pytest.approx(9.144) and gable["surface_area_m2"] == pytest.approx(9.144 * 6.096 / math.cos(math.radians(30)))
    hip = design_takeoff.takeoff(three_storey_house("hip"), context)["roof"]
    assert hip["ridge_m"] == pytest.approx(9.144 - 6.096) and hip["hip_m"] > 0 and hip["eaves_m"] == pytest.approx(2 * (9.144 + 6.096))
    flat_result = design_takeoff.takeoff(three_storey_house("flat"), context)
    assert flat_result["roof"]["flat_slab_m3"] == pytest.approx(9.144 * 6.096 * 0.15)
    assert any(item["description"] == "Ready-mix concrete, flat roof slab" for item in flat_result["estimate_items"])
    assert design_takeoff.takeoff(three_storey_house("none"), context)["roof"] is None
    # a gable roof adds brick gable ends on the top floor
    gable_units = sum(row["units_before_waste"] for row in design_takeoff.takeoff(three_storey_house("gable"), context)["units_by_type"])
    hip_units = sum(row["units_before_waste"] for row in design_takeoff.takeoff(three_storey_house("hip"), context)["units_by_type"])
    assert gable_units > hip_units


# ---------------------------------------------------------------- estimates
def test_estimate_totals():
    totals = compute_totals([{"quantity": 1000, "unit_price": 0.75}, {"quantity": 10, "unit_price": 9.5}], markup_pct=15, tax_pct=8)
    assert totals == {"subtotal": 845.0, "markup": 126.75, "tax": 77.74, "total": 1049.49}
