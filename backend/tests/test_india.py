"""Tests of the Indian-practice calculations and the India / Tamil Nadu helpers (no database).

The context mirrors the values that sql/setup/03_india_region.sql seeds. Expected figures are the usual Indian site
rules of thumb (1 m³ of M20 = about 8 bags, 1 m³ of 9" brickwork in 1:6 = about 1.25-1.5 bags and 450-500 bricks).
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.common.units import M3_PER_FT3, format_money, group_digits, indian_words, rupees_in_words, to_price_unit  # noqa: E402
from app.services import masonry_calc, pricing, site_calc  # noqa: E402
from app.services.calc_models import (ConcreteCalcIn, HouseCostIn, MortarCalcIn, PaintCalcIn, PaversCalcIn, PlasterCalcIn,  # noqa: E402
                                      RebarIn, SteelCalcIn, SteelRow, TilesCalcIn, WallCalcIn, WeatherIn)
from app.services.catalog import CalcContext  # noqa: E402

SQL_FILE = Path(__file__).resolve().parents[1] / "sql" / "setup" / "03_india_region.sql"


def material(code, unit_code, price, bag_kg=None, piece_mm=None, name=None):
    """A materials row as the catalog service returns it."""
    return {"code": code, "name": name or code, "unit_code": unit_code, "price": price, "bag_kg": bag_kg, "piece_mm": piece_mm}


def lookup(lookup_type, code, name, value):
    """A lookups row."""
    return {"lookup_type": lookup_type, "code": code, "name": name, "value_number": value}


@pytest.fixture
def india() -> CalcContext:
    """Calc context with the India / Tamil Nadu defaults."""
    splits = [("cement", 16.4), ("sand", 12.3), ("aggregate", 7.4), ("steel", 24.6), ("bricks", 4.4), ("tiles", 8.0), ("paint", 4.1),
              ("doors", 3.4), ("windows", 3.0), ("electrical", 6.8), ("plumbing", 5.5), ("sanitary", 4.1)]
    stages = [("advance", 10), ("foundation", 15), ("lintel", 15), ("roof", 20), ("plaster", 15), ("flooring", 10), ("fittings", 10), ("handover", 5)]
    return CalcContext(
        settings={"region.practice": "india", "region.city": "Chennai", "takeoff.unit_waste_pct": 5, "takeoff.mortar_waste_pct": 20,
                  "takeoff.mortar_type": "1:6", "takeoff.mortar_dry_factor": 1.33, "takeoff.curing_days": 7, "takeoff.concrete_waste_pct": 10,
                  "takeoff.default_unit": "tn-chamber", "labor.brick_per_day": 800, "labor.block_per_day": 120, "labor.helpers_per_mason": 1.5,
                  "labor.paver_m2_per_day": 18.6, "density.portland_kg_m3": 1440, "density.sand_t_m3": 1.6, "density.aggregate_t_m3": 1.68,
                  "density.concrete_kg_m3": 2200, "concrete.truck_threshold_m3": 3, "concrete.default_grade": "M20", "concrete.dry_factor": 1.54,
                  "concrete.cement_kg_m3": 1440, "concrete.curing_days": 10, "plaster.dry_factor": 1.27, "plaster.waste_pct": 10,
                  "plaster.internal_mm": 12, "plaster.external_mm": 20, "plaster.ceiling_mm": 6, "finish.tile_waste_pct": 8, "finish.tile_bed_mm": 20,
                  "finish.paint_coverage_m2_l": 9.3, "finish.primer_coverage_m2_l": 9.3, "finish.putty_kg_m2": 1.1,
                  "costing.rate_basic": 2000, "costing.rate_standard": 2400, "costing.rate_premium": 3000, "costing.labour_pct": 30,
                  "costing.porch_rate_pct": 60, "costing.cement_bags_sqft": 0.4, "costing.sand_cft_sqft": 1.8, "costing.jelly_cft_sqft": 1.35,
                  "costing.steel_kg_sqft": 4, "costing.bricks_sqft": 8, "costing.paint_l_sqft": 0.18, "costing.tiles_sqft_sqft": 1.3,
                  "costing.compound_wall_rft": 1800, "costing.sump_per_litre": 12, "costing.septic_lumpsum": 75000, "costing.loan_rate_pct": 8.5,
                  "pavers.base_compaction_pct": 15},
        unit_types={"tn-chamber": {"code": "tn-chamber", "name": "Chamber brick", "category": "brick", "length_mm": 228.6, "height_mm": 76.2,
                                   "depth_mm": 101.6, "joint_mm": 10, "core_void_pct": 0, "price_each": 10, "units_per_day": None, "color_hex": "#B5532E"},
                    "tn-paver-zig": {"code": "tn-paver-zig", "name": "Zig-zag paver", "category": "paver", "length_mm": 225, "height_mm": 112.5,
                                     "depth_mm": 60, "joint_mm": 3, "core_void_pct": 0, "price_each": 12, "units_per_day": None}},
        mortar_types={code: {"code": code, "cement_parts": 1, "lime_parts": 0, "sand_parts": sand} for code, sand in (("1:3", 3), ("1:4", 4), ("1:6", 6))},
        concrete_grades={"M20": {"code": "M20", "cement_parts": 1, "sand_parts": 1.5, "aggregate_parts": 3, "water_cement": 0.5, "strength_mpa": 20, "use_text": "RCC"},
                         "M7.5": {"code": "M7.5", "cement_parts": 1, "sand_parts": 4, "aggregate_parts": 8, "water_cement": 0.6, "strength_mpa": 7.5, "use_text": "PCC"}},
        materials={row["code"]: row for row in [
            material("portland", "bag", 410, bag_kg=50), material("masonry_sand", "unit", 5200), material("plaster_sand", "unit", 6200),
            material("jelly_20", "unit", 4400), material("jelly_40", "unit", 3900), material("readymix", "m3", 5600),
            material("rebar", "kg", 68, piece_mm=12000, name="TMT bar Fe 500D"), material("binding_wire", "kg", 85), material("cover_block", "ea", 4),
            material("premix_mortar", "bag", 9.5, bag_kg=36.29), material("veneer_tie", "ea", 0.3), material("joint_reinf", "ea", 6.5, piece_mm=3048),
            material("mason_day", "day", 1100), material("tender_day", "day", 750), material("gravel_base", "unit", 3600),
            material("bedding_sand", "unit", 3000), material("edge_restraint", "ft", 85), material("geotextile", "ft2", 0.3),
            material("polymeric_sand", "bag", 32, bag_kg=22.68), material("floor_tile", "ft2", 60), material("tile_labour", "ft2", 28),
            material("plaster_labour", "ft2", 22), material("paint_emulsion", "l", 260), material("paint_primer", "l", 180),
            material("wall_putty", "kg", 28), material("painting_labour", "ft2", 14)]},
        lookups={"cost_split": [lookup("cost_split", code, code.title(), value) for code, value in splits],
                 "payment_stage": [lookup("payment_stage", code, code.title(), value) for code, value in stages]},
    )


def codes(result):
    """item_code of every estimate line."""
    return [item["item_code"] for item in result["estimate_items"]]


# ---------------------------------------------------------------------------------------------------- money & units
def test_indian_digit_grouping_and_money():
    assert group_digits(12345678) == "1,23,45,678"
    assert group_digits(100000) == "1,00,000"
    assert group_digits(999) == "999"
    assert group_digits(12345678, "en-US") == "12,345,678"
    assert format_money(1234567.5) == "₹12,34,567.50"
    assert format_money(-50, "$", "en-US") == "-$50.00"


def test_amount_in_words():
    assert indian_words(105) == "One Hundred Five"
    assert indian_words(2500000) == "Twenty Five Lakh"
    assert indian_words(123456789) == "Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine"
    assert rupees_in_words(250000.5) == "Rupees Two Lakh Fifty Thousand and Fifty Paise Only"


def test_tamil_nadu_price_units():
    assert to_price_unit(100 * M3_PER_FT3, "volume_m3", "unit") == pytest.approx(1)      # 1 unit = 100 cft
    assert to_price_unit(1, "volume_m3", "cft") == pytest.approx(35.3147, rel=1e-4)
    assert to_price_unit(0.25, "mass_t", "kg") == pytest.approx(250)
    assert pricing.steel_kg(12, 12) == pytest.approx(10.667, rel=1e-3)                    # 12 mm bar, 12 m = 10.67 kg


# ---------------------------------------------------------------------------------------------------- masonry
def test_nine_inch_wall_follows_indian_rules_of_thumb(india):
    wall = masonry_calc.wall(WallCalcIn(length_mm=3048, height_mm=3048, wythes=2, unit_code="tn-chamber"), india)
    volume_m3 = 3.048 * 3.048 * (2 * 0.1016 + 0.01)
    assert 440 <= wall["units_before_waste"] / volume_m3 <= 500
    assert 1.2 <= wall["cement_bags"] / volume_m3 <= 1.6
    assert wall["collar_m3"] > 0
    assert wall["ties"] == 0 and wall["joint_reinf_runs"] == 0                 # no US veneer ties / ladder wire
    assert codes(wall) == ["tn-chamber", "portland", "masonry_sand", "mason_day", "tender_day"]
    sand = next(item for item in wall["estimate_items"] if item["item_code"] == "masonry_sand")
    assert sand["unit_code"] == "unit" and 0.1 < sand["quantity"] < 0.3
    helper = next(item for item in wall["estimate_items"] if item["item_code"] == "tender_day")
    assert helper["quantity"] == pytest.approx(round(wall["mason_days"] * 1.5, 1), abs=0.11)


def test_mortar_batch_is_cement_and_sand(india):
    batch = masonry_calc.mortar_batch(MortarCalcIn(mortar_type="1:6", batch_m3=1), india)
    assert batch["proportion"] == "1 : 6"
    assert batch["cement_m3"] == pytest.approx(1.33 / 7)
    assert batch["portland_bags"] == 6                                          # 0.19 m³ x 1440 / 50 = 5.5 -> 6
    assert batch["lime_bags"] == 0 and batch["masonry_cement_bags"] == 0


def test_m20_concrete_per_cubic_metre(india):
    result = masonry_calc.concrete(ConcreteCalcIn(shape="slab", length_mm=1000, width_mm=1000, thickness_mm=1000, waste_pct=0, grade="M20"), india)
    assert result["proportion"] == "1 : 1.5 : 3"
    assert result["cement_kg"] / 50 == pytest.approx(8.06, abs=0.05)           # textbook 8.06 bags
    assert result["sand_m3"] / M3_PER_FT3 == pytest.approx(15.2, abs=0.6)
    assert result["aggregate_m3"] / M3_PER_FT3 == pytest.approx(30.5, abs=1)
    assert codes(result) == ["portland", "masonry_sand", "jelly_20"]            # under 3 m³: site mix, not RMC


def test_big_pour_goes_ready_mix_and_steel_by_weight(india):
    request = ConcreteCalcIn(shape="slab", length_mm=9144, width_mm=6096, thickness_mm=125, grade="M20",
                             rebar=RebarIn(enabled=True, spacing_mm=150, cover_mm=25, bar_dia_mm=10))
    result = masonry_calc.concrete(request, india)
    assert result["use_truck"]
    assert codes(result)[0] == "readymix"
    rebar = next(item for item in result["estimate_items"] if item["item_code"] == "rebar")
    assert rebar["unit_code"] == "kg" and rebar["quantity"] == pytest.approx(result["rebar_kg"], abs=1)
    assert "binding_wire" in codes(result) and "cover_block" in codes(result)


def test_pcc_grade_uses_40mm_jelly(india):
    result = masonry_calc.concrete(ConcreteCalcIn(shape="box", length_mm=1000, width_mm=1000, depth_mm=100, count=5, grade="M7.5"), india)
    assert result["net_m3"] == pytest.approx(0.5)
    assert "jelly_40" in codes(result)


def test_pavers_india_skip_us_items(india):
    result = masonry_calc.pavers(PaversCalcIn(length_mm=6000, width_mm=4000, unit_code="tn-paver-zig", paver_length_mm=225, paver_width_mm=112.5), india)
    assert "geotextile" not in codes(result) and "polymeric_sand" not in codes(result)
    base = next(item for item in result["estimate_items"] if item["item_code"] == "gravel_base")
    assert base["unit_code"] == "unit"


def test_hot_weather_and_rain_advice(india):
    hot = masonry_calc.weather(WeatherIn(temp_c=40), india)
    assert any("12 and 3 pm" in line for line in hot["during"])
    assert any("IS 456" in line for line in hot["after"])
    rain = masonry_calc.weather(WeatherIn(temp_c=28, rain=True), india)
    assert rain["level"] == "warn" and "monsoon" in rain["title"].lower()


# ---------------------------------------------------------------------------------------------------- finishing
def test_plaster_internal_12mm(india):
    result = site_calc.plaster(PlasterCalcIn(area_m2=100), india)
    assert result["thickness_mm"] == 12 and result["mortar_type"] == "1:6"
    assert result["cement_bags"] == 7
    assert codes(result) == ["portland", "plaster_sand", "plaster_labour"]


def test_plaster_wall_both_faces_less_openings(india):
    result = site_calc.plaster(PlasterCalcIn(surface="external", length_mm=5000, height_mm=3000, sides=2, deductions_m2=4), india)
    assert result["area_m2"] == pytest.approx(26)
    assert result["mortar_type"] == "1:4" and result["thickness_mm"] == 20


def test_tiles_room_with_skirting(india):
    result = site_calc.tiles(TilesCalcIn(length_mm=3657.6, width_mm=3048, tile_length_mm=609.6, tile_width_mm=609.6, tiles_per_box=4,
                                         skirting_mm=101.6, door_gaps_mm=914.4), india)
    assert result["floor_m2"] == pytest.approx(11.148, rel=1e-3)                    # 12 x 10 ft = 120 sq ft
    assert result["tiles"] == 37                                                   # (120 + 7.67 sq ft skirting) x 1.08 / 4
    assert result["boxes"] == 10
    assert result["bed_cement_bags"] > 0


def test_paint_room(india):
    result = site_calc.paint(PaintCalcIn(length_mm=3657.6, width_mm=3048, height_mm=3048), india)
    assert result["area_m2"] == pytest.approx(52.04, rel=1e-3)
    assert result["paint_l"] == pytest.approx(52.04 * 2 / 9.3, rel=1e-3)
    assert codes(result) == ["wall_putty", "paint_primer", "paint_emulsion", "painting_labour"]


def test_steel_bar_list(india):
    result = site_calc.steel(SteelCalcIn(rows=[SteelRow(dia_mm=12, length_mm=12000, count=10), SteelRow(dia_mm=8, length_mm=1200, count=40)]), india)
    assert result["total_kg"] == pytest.approx(10 * 12 * 144 / 162 + 48 * 64 / 162, rel=1e-6)
    assert [entry["stock_bars"] for entry in result["by_dia"]] == [4, 10]          # 8 mm: 48 m -> 4 bars; 12 mm: 120 m -> 10 bars


def test_house_cost_2000_sqft(india):
    sqft = 0.09290304
    result = site_calc.house_cost(HouseCostIn(floor_area_m2=1000 * sqft, floors=2, porch_area_m2=200 * sqft, compound_wall_mm=120 * 304.8,
                                              sump_litres=10000, septic_tank=True, loan_amount=3_000_000, loan_years=20), india)
    assert result["built_up_sqft"] == pytest.approx(2000)
    assert result["building_cost"] == pytest.approx(2000 * 2400 + 200 * 2400 * 0.6)
    assert result["total"] == pytest.approx(result["building_cost"] + 120 * 1800 + 120000 + 75000)
    assert sum(row["pct"] for row in result["breakdown"]) == pytest.approx(100)
    assert result["stages"][-1]["cumulative_pct"] == pytest.approx(100)
    cement = next(row for row in result["quantities"] if row["code"] == "cement")
    assert cement["quantity"] == pytest.approx(800) and cement["price_book_cost"] == pytest.approx(800 * 410)
    assert result["loan"]["emi"] == pytest.approx(26035, abs=1)                    # ₹30 lakh, 8.5%, 20 years
    assert result["estimate_items"][0]["unit_code"] == "ft2" and result["estimate_items"][0]["quantity"] == pytest.approx(2000)


def test_us_practice_unchanged_without_region_setting(india):
    india.settings["region.practice"] = "us"
    india.mortar_types["S"] = {"code": "S", "cement_parts": 1, "lime_parts": 0.5, "sand_parts": 4.5}
    wall = masonry_calc.wall(WallCalcIn(length_mm=3048, height_mm=2438.4, unit_code="tn-chamber", mortar_type="S"), india)
    assert "premix_mortar" in codes(wall) and "portland" not in codes(wall) and "tender_day" not in codes(wall)


def test_setup_file_is_rerunnable():
    sql = SQL_FILE.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS brisk.workers" in sql
    for statement in sql.split(";"):
        body = statement.strip()
        if body.upper().startswith("INSERT"):
            assert "WHERE NOT EXISTS" in body, body[:80]


# ---------------------------------------------------------------------------------------------------- labour register
def test_day_wage_half_day_and_overtime():
    from app.services import labour
    assert labour.day_wage(1000, "present", 0, 8, 1) == 1000
    assert labour.day_wage(1000, "half", 0, 8, 1) == 500
    assert labour.day_wage(1000, "absent", 0, 8, 1) == 0
    assert labour.day_wage(800, "present", 2, 8, 1.5) == pytest.approx(800 + 2 * 100 * 1.5)


def test_wage_week_ends_on_pay_day():
    import datetime as dt
    from app.services import labour
    assert labour.wage_week(dt.date(2026, 11, 26)) == (dt.date(2026, 11, 22), dt.date(2026, 11, 28))     # Thursday -> Sun..Sat
    assert labour.wage_week(dt.date(2026, 11, 28)) == (dt.date(2026, 11, 22), dt.date(2026, 11, 28))     # pay day itself
    assert labour.wage_week(dt.date(2026, 11, 26), "Sunday") == (dt.date(2026, 11, 23), dt.date(2026, 11, 29))


def test_wage_sheet_balance_after_advances():
    from app.services import labour
    workers = [{"id": 1, "public_id": "a", "full_name": "Murugan", "role_code": "mason", "daily_wage": 1100},
               {"id": 2, "public_id": "b", "full_name": "Selvi", "role_code": "helper", "daily_wage": 750},
               {"id": 3, "public_id": "c", "full_name": "Idle", "role_code": "helper", "daily_wage": 700}]
    attendance = [{"worker_id": 1, "status_code": "present", "ot_hours": 2, "wage_amount": 1375}] + \
                 [{"worker_id": 1, "status_code": "present", "ot_hours": 0, "wage_amount": 1100}] * 4 + \
                 [{"worker_id": 2, "status_code": "half", "ot_hours": 0, "wage_amount": 375},
                  {"worker_id": 2, "status_code": "present", "ot_hours": 0, "wage_amount": 750},
                  {"worker_id": 2, "status_code": "absent", "ot_hours": 0, "wage_amount": 0}]
    payments = [{"worker_id": 1, "amount": 2000, "kind": "advance"}, {"worker_id": 2, "amount": 500, "kind": "advance"}]
    result = labour.wage_sheet(workers, attendance, payments)
    assert [row["full_name"] for row in result["rows"]] == ["Murugan", "Selvi"]            # nobody who neither worked nor was paid
    murugan, selvi = result["rows"]
    assert murugan["days_worked"] == 5 and murugan["ot_hours"] == 2 and murugan["balance"] == 5775 - 2000
    assert selvi["days_worked"] == 1.5 and selvi["absent_days"] == 1 and selvi["balance"] == 625
    assert result["totals"]["balance"] == 3775 + 625
