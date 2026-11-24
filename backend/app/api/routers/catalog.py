"""Bricks, blocks and pavers (including masons' own custom sizes) and the price book of other materials."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import CatalogWriter, User
from app.common.text import slug
from app.common.units import PRICE_UNITS
from app.core import db
from app.core.errors import BadRequest, Conflict, NotFound
from app.services import audit, catalog

router = APIRouter(tags=["catalog"])


class UnitTypeIn(BaseModel):
    """Create/update brick, block or paver body (sizes in mm)."""
    code: str | None = Field(default=None, max_length=60)
    name: str = Field(min_length=1, max_length=200)
    category: Literal["brick", "block", "paver"]
    region: str | None = Field(default="Custom", max_length=40)
    length_mm: float = Field(gt=0, le=2000)
    height_mm: float = Field(gt=0, le=2000)
    depth_mm: float = Field(gt=0, le=1000)
    joint_mm: float = Field(ge=0, le=50, default=10)
    core_void_pct: float = Field(ge=0, le=90, default=0)
    weight_kg: float | None = Field(default=None, ge=0)
    color_hex: str = Field(default="#A9472E", pattern=r"^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$")
    price_each: float = Field(ge=0, default=0)
    units_per_day: int | None = Field(default=None, gt=0)
    is_active: bool = True
    sort_order: int = 500


class MaterialIn(BaseModel):
    """Create/update price-book material body."""
    code: str | None = Field(default=None, max_length=60)
    name: str = Field(min_length=1, max_length=200)
    category: str = Field(min_length=1, max_length=40)
    unit_code: str
    price: float = Field(ge=0)
    bag_kg: float | None = Field(default=None, gt=0)
    piece_mm: float | None = Field(default=None, gt=0)
    is_active: bool = True
    sort_order: int = 500


def _unit_type(unit_type_id: int) -> dict:
    """One unit type row by id, or 404."""
    row = db.query_one(f"SELECT {catalog.UNIT_TYPE_COLUMNS} FROM brisk.unit_types WHERE id = ?", (unit_type_id,))
    if not row:
        raise NotFound("Brick or block")
    return row


def _unique_code(table: str, wanted: str) -> str:
    """`wanted`, or `wanted-2`, `wanted-3`... whichever is free in `table`."""
    candidate, counter = wanted, 2
    while db.scalar(f"SELECT 1 FROM {table} WHERE code = ?", (candidate,)):
        candidate, counter = f"{wanted}-{counter}", counter + 1
    return candidate


@router.get("/unit-types")
def list_unit_types(_: User, include_inactive: bool = False) -> list[dict]:
    """Bricks, blocks and pavers in catalog order."""
    condition = "" if include_inactive else "WHERE is_active = 1"
    return db.query(f"SELECT {catalog.UNIT_TYPE_COLUMNS} FROM brisk.unit_types {condition} ORDER BY sort_order, name")


@router.post("/unit-types")
def create_unit_type(body: UnitTypeIn, user: CatalogWriter) -> dict:
    """Add a custom brick, block or paver size."""
    code = _unique_code("brisk.unit_types", slug(body.code or body.name))
    new_id = db.insert(
        "INSERT INTO brisk.unit_types (code, name, category, region, length_mm, height_mm, depth_mm, joint_mm, core_void_pct, weight_kg, "
        "color_hex, price_each, units_per_day, is_system, is_active, sort_order, created_by) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?) RETURNING id",
        (code, body.name, body.category, body.region, body.length_mm, body.height_mm, body.depth_mm, body.joint_mm, body.core_void_pct,
         body.weight_kg, body.color_hex, body.price_each, body.units_per_day, body.is_active, body.sort_order, user.id))
    audit.log_action("unit_type_created", user_id=user.id, entity="unit_type", entity_id=code)
    catalog.invalidate()
    return _unit_type(new_id)


@router.put("/unit-types/{unit_type_id}")
def update_unit_type(unit_type_id: int, body: UnitTypeIn, user: CatalogWriter) -> dict:
    """Edit a unit; the code never changes (saved designs refer to it). Archive = is_active false."""
    _unit_type(unit_type_id)
    db.execute("UPDATE brisk.unit_types SET name = ?, category = ?, region = ?, length_mm = ?, height_mm = ?, depth_mm = ?, joint_mm = ?, "
               "core_void_pct = ?, weight_kg = ?, color_hex = ?, price_each = ?, units_per_day = ?, is_active = ?, sort_order = ?, "
               "updated_at = SYSUTCDATETIME() WHERE id = ?",
               (body.name, body.category, body.region, body.length_mm, body.height_mm, body.depth_mm, body.joint_mm, body.core_void_pct,
                body.weight_kg, body.color_hex, body.price_each, body.units_per_day, body.is_active, body.sort_order, unit_type_id))
    audit.log_action("unit_type_updated", user_id=user.id, entity="unit_type", entity_id=unit_type_id)
    catalog.invalidate()
    return _unit_type(unit_type_id)


def _check_material(body: MaterialIn) -> None:
    """Reject unknown price units."""
    if body.unit_code not in PRICE_UNITS:
        raise BadRequest(f"Unit must be one of {', '.join(PRICE_UNITS)}")


@router.get("/materials")
def list_materials(_: User, include_inactive: bool = False) -> list[dict]:
    """The price book in screen order."""
    condition = "" if include_inactive else "WHERE is_active = 1"
    return db.query(f"SELECT {catalog.MATERIAL_COLUMNS} FROM brisk.materials {condition} ORDER BY sort_order, name")


@router.post("/materials")
def create_material(body: MaterialIn, user: CatalogWriter) -> dict:
    """Add a material or labour item to the price book."""
    _check_material(body)
    code = slug(body.code or body.name).replace("-", "_")
    if db.scalar("SELECT 1 FROM brisk.materials WHERE code = ?", (code,)):
        raise Conflict("A material with this code already exists")
    new_id = db.insert(f"INSERT INTO brisk.materials (code, name, category, unit_code, price, bag_kg, piece_mm, is_active, sort_order) "
                       " VALUES (?,?,?,?,?,?,?,?,?) RETURNING id",
                       (code, body.name, body.category, body.unit_code, body.price, body.bag_kg, body.piece_mm, body.is_active, body.sort_order))
    audit.log_action("material_created", user_id=user.id, entity="material", entity_id=code)
    catalog.invalidate()
    return db.query_one(f"SELECT {catalog.MATERIAL_COLUMNS} FROM brisk.materials WHERE id = ?", (new_id,))


@router.put("/materials/{material_id}")
def update_material(material_id: int, body: MaterialIn, user: CatalogWriter) -> dict:
    """Edit a price-book entry (code stays fixed)."""
    _check_material(body)
    if not db.execute("UPDATE brisk.materials SET name = ?, category = ?, unit_code = ?, price = ?, bag_kg = ?, piece_mm = ?, is_active = ?, "
                      "sort_order = ?, updated_at = SYSUTCDATETIME() WHERE id = ?",
                      (body.name, body.category, body.unit_code, body.price, body.bag_kg, body.piece_mm, body.is_active, body.sort_order, material_id)):
        raise NotFound("Material")
    audit.log_action("material_updated", user_id=user.id, entity="material", entity_id=material_id, detail={"price": body.price})
    catalog.invalidate()
    return db.query_one(f"SELECT {catalog.MATERIAL_COLUMNS} FROM brisk.materials WHERE id = ?", (material_id,))
