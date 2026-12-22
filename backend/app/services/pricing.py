"""Turns take-off quantities into estimate items priced from the price book.

An EstimateItem is `{item_code, description, quantity, unit_code, unit_price, source}` with the quantity already in
the material's own unit (e.g. sand in short tons when the price book sells sand by the ton).
"""
from __future__ import annotations

import math
from typing import Any

from app.common.units import price_dimension, round_quantity, to_price_unit
from app.services.catalog import CalcContext


def material_item(context: CalcContext, material_code: str, quantity: float, base_dimension: str, source: str,
                  description: str | None = None) -> dict[str, Any] | None:
    """Price-book line for `quantity` of a material (None when the material is missing/inactive or nothing is needed).

    `base_dimension` is the SI dimension of `quantity`: length_m | area_m2 | volume_m3 | mass_t | count.
    """
    material = context.materials.get(material_code)
    if not material or quantity <= 0:
        return None
    converted = round_quantity(to_price_unit(quantity, base_dimension, material["unit_code"], material["piece_mm"]), material["unit_code"])
    if converted <= 0:
        return None
    return {"item_code": material_code, "description": description or material["name"], "quantity": converted,
            "unit_code": material["unit_code"], "unit_price": float(material["price"]), "source": source}


def unit_item(unit: dict[str, Any], count: float, source: str) -> dict[str, Any] | None:
    """Line for bricks/blocks/pavers: whole units at the unit's own price (custom sizes carry no price)."""
    if count <= 0:
        return None
    label = {"brick": "Brick", "block": "Block", "paver": "Paver"}.get(unit.get("category", ""), "Unit")
    name = unit.get("name") or "custom size"
    return {"item_code": unit.get("code"), "description": f"{label} · {name}", "quantity": float(math.ceil(count - 1e-9)),
            "unit_code": "ea", "unit_price": float(unit.get("price_each") or 0), "source": source}


def compact(items: list[dict[str, Any] | None]) -> list[dict[str, Any]]:
    """Drop the empty (None) entries from a list of optional items."""
    return [item for item in items if item]


def bag_yield_m3(bag_kg: float | None, density_kg_m3: float) -> float:
    """Volume one bag makes (bag weight / placed density); 0 when the bag weight is unknown."""
    return (bag_kg or 0) / density_kg_m3 if density_kg_m3 else 0.0


def bags_needed(volume_m3: float, bag_kg: float | None, density_kg_m3: float) -> int:
    """Whole bags needed for a volume (0 when the bag size is unknown)."""
    yield_m3 = bag_yield_m3(bag_kg, density_kg_m3)
    return math.ceil(volume_m3 / yield_m3 - 1e-9) if yield_m3 > 0 and volume_m3 > 0 else 0


def bulk_item(context: CalcContext, material_code: str, volume_m3: float, density_t_m3: float, source: str,
              description: str | None = None) -> dict[str, Any] | None:
    """Line for sand / aggregate: priced by volume (m³, cft, unit) or by weight (t, ton), whichever the price book uses."""
    material = context.materials.get(material_code)
    if not material:
        return None
    if price_dimension(material["unit_code"]) == "mass_t":
        return material_item(context, material_code, volume_m3 * density_t_m3, "mass_t", source, description)
    return material_item(context, material_code, volume_m3, "volume_m3", source, description)


def steel_kg(length_m: float, bar_dia_mm: float) -> float:
    """Weight of round steel bars: d² / 162 kg per metre (d in mm)."""
    return length_m * bar_dia_mm ** 2 / 162.0


def rebar_item(context: CalcContext, length_m: float, bar_dia_mm: float, source: str, description: str | None = None) -> dict[str, Any] | None:
    """Rebar line: by weight when the price book sells it by kg / t (TMT), else by length or stick."""
    material = context.materials.get("rebar")
    if not material or length_m <= 0:
        return None
    if price_dimension(material["unit_code"]) == "mass_t":
        label = description or f"{material['name']}, {bar_dia_mm:g} mm"
        return material_item(context, "rebar", steel_kg(length_m, bar_dia_mm) / 1000, "mass_t", source, label)
    return material_item(context, "rebar", length_m, "length_m", source, description)
