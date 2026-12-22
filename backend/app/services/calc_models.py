"""Request bodies of the calculators (shared by the /calc routers, saved take-offs and the tests). All lengths in mm."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class UnitDims(BaseModel):
    """A brick/block/paver size typed by the user instead of picked from the catalog."""
    length_mm: float = Field(gt=0)
    height_mm: float = Field(gt=0)
    depth_mm: float = Field(gt=0)
    joint_mm: float = Field(ge=0, default=10)
    category: Literal["brick", "block", "paver"] = "brick"
    core_void_pct: float = Field(ge=0, le=90, default=0)
    name: str | None = None


class WallOpening(BaseModel):
    """A door/window taken out of a wall, `quantity` times."""
    name: str = "Opening"
    width_mm: float = Field(ge=0)
    height_mm: float = Field(ge=0)
    quantity: int = Field(ge=0, default=1)


class WallCalcIn(BaseModel):
    """Brick/block wall take-off input."""
    length_mm: float = Field(ge=0)
    height_mm: float = Field(ge=0)
    wythes: int = Field(ge=1, le=4, default=1)
    unit_code: str | None = None
    unit: UnitDims | None = None
    openings: list[WallOpening] = []
    unit_waste_pct: float | None = Field(default=None, ge=0, le=100)
    mortar_waste_pct: float | None = Field(default=None, ge=0, le=200)
    mortar_type: str | None = None
    grout_spacing_mm: float = Field(ge=0, default=0)
    units_per_day: float | None = Field(default=None, gt=0)


class RebarIn(BaseModel):
    """Rebar options for slabs (grid both ways) and footings (continuous bars)."""
    enabled: bool = False
    spacing_mm: float = Field(gt=0, default=450)
    cover_mm: float = Field(ge=0, default=75)
    bars: int = Field(ge=0, default=2)
    bar_dia_mm: float = Field(gt=0, le=40, default=10)


class ConcreteCalcIn(BaseModel):
    """Concrete pour input; which dimensions are used depends on `shape`."""
    shape: Literal["slab", "footing", "column", "stairs", "box"]
    grade: str | None = None
    length_mm: float = Field(ge=0, default=0)
    width_mm: float = Field(ge=0, default=0)
    thickness_mm: float = Field(ge=0, default=0)
    depth_mm: float = Field(ge=0, default=0)
    diameter_mm: float = Field(ge=0, default=0)
    height_mm: float = Field(ge=0, default=0)
    count: int = Field(ge=0, default=1)
    steps: int = Field(ge=0, default=0)
    rise_mm: float = Field(ge=0, default=0)
    run_mm: float = Field(ge=0, default=0)
    waste_pct: float | None = Field(default=None, ge=0, le=100)
    rebar: RebarIn = RebarIn()


class MortarCalcIn(BaseModel):
    """Mortar batch input."""
    mortar_type: str = "N"
    batch_m3: float = Field(ge=0, default=0.17)


class WeatherIn(BaseModel):
    """Laying-weather input."""
    temp_c: float
    wind_kmh: float = Field(ge=0, default=0)
    rain: bool = False


class CoursingCalcIn(BaseModel):
    """Coursing / story-pole input."""
    unit_code: str | None = None
    unit_height_mm: float = Field(gt=0)
    unit_length_mm: float = Field(gt=0)
    joint_mm: float = Field(ge=0)
    target_mm: float = Field(ge=0)
    sill_mm: float | None = Field(default=None, ge=0)
    head_mm: float | None = Field(default=None, ge=0)
    wall_length_mm: float | None = Field(default=None, ge=0)


class PaversCalcIn(BaseModel):
    """Paver patio input."""
    shape: Literal["rect", "circle", "area"] = "rect"
    length_mm: float = Field(ge=0, default=0)
    width_mm: float = Field(ge=0, default=0)
    diameter_mm: float = Field(ge=0, default=0)
    area_m2: float = Field(ge=0, default=0)
    perimeter_mm: float = Field(ge=0, default=0)
    unit_code: str | None = None
    paver_length_mm: float = Field(gt=0)
    paver_width_mm: float = Field(gt=0)
    pattern_code: str = "running"
    base_mm: float = Field(ge=0, default=100)
    sand_mm: float = Field(ge=0, default=25)


# ---------------------------------------------------------------------------------------------------- site & finishing tools
class PlasterCalcIn(BaseModel):
    """Plastering: a wall (length x height, one or both faces) or a typed area, less openings."""
    surface: Literal["internal", "external", "ceiling"] = "internal"
    area_m2: float = Field(ge=0, default=0)
    length_mm: float = Field(ge=0, default=0)
    height_mm: float = Field(ge=0, default=0)
    sides: int = Field(ge=1, le=2, default=1)
    deductions_m2: float = Field(ge=0, default=0)
    thickness_mm: float | None = Field(default=None, gt=0, le=60)
    mortar_type: str | None = None


class TilesCalcIn(BaseModel):
    """Floor / wall tiling of a room or an area, with optional skirting."""
    kind: Literal["floor", "wall"] = "floor"
    length_mm: float = Field(ge=0, default=0)
    width_mm: float = Field(ge=0, default=0)
    area_m2: float = Field(ge=0, default=0)
    tile_length_mm: float = Field(gt=0, default=609.6)
    tile_width_mm: float = Field(gt=0, default=609.6)
    tiles_per_box: int = Field(ge=1, default=4)
    waste_pct: float | None = Field(default=None, ge=0, le=50)
    skirting_mm: float = Field(ge=0, default=0)          # skirting height; 0 = none
    door_gaps_mm: float = Field(ge=0, default=0)         # door widths left out of the skirting
    bed_mm: float | None = Field(default=None, ge=0, le=60)


class PaintCalcIn(BaseModel):
    """Painting: a room (walls + optional ceiling) or a typed area."""
    length_mm: float = Field(ge=0, default=0)
    width_mm: float = Field(ge=0, default=0)
    height_mm: float = Field(ge=0, default=0)
    include_ceiling: bool = True
    area_m2: float = Field(ge=0, default=0)
    deductions_m2: float = Field(ge=0, default=0)
    coats: int = Field(ge=1, le=4, default=2)
    primer: bool = True
    putty: bool = True


class SteelRow(BaseModel):
    """Bars of one diameter: count x length."""
    dia_mm: float = Field(gt=0, le=40)
    length_mm: float = Field(gt=0)
    count: int = Field(ge=1, default=1)
    label: str | None = None


class SteelCalcIn(BaseModel):
    """Bar-bending style steel list."""
    rows: list[SteelRow] = Field(min_length=1)
    stock_length_mm: float = Field(gt=0, default=12000)


class HouseCostIn(BaseModel):
    """Whole-house cost by built-up area (G + n floors), with outside works and an optional home loan."""
    floor_area_m2: float = Field(gt=0)                    # built-up area of one floor
    floors: int = Field(ge=1, le=6, default=1)            # 1 = ground only, 2 = G+1 ...
    porch_area_m2: float = Field(ge=0, default=0)
    quality: Literal["basic", "standard", "premium"] = "standard"
    rate_per_sqft: float | None = Field(default=None, gt=0)
    compound_wall_mm: float = Field(ge=0, default=0)
    sump_litres: float = Field(ge=0, default=0)
    septic_tank: bool = False
    loan_amount: float = Field(ge=0, default=0)
    loan_rate_pct: float | None = Field(default=None, ge=0, le=30)
    loan_years: int = Field(ge=1, le=30, default=20)
