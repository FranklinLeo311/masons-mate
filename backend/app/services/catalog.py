"""Catalog and settings access for the calculators and estimates.

`load_context()` returns a CalcContext (typed settings, unit types, mortar types, price book, lookups) cached in
memory for a few seconds, because the UI re-runs calculators on every keystroke. Writers call `invalidate()`.
"""
from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Any

from app.core import db
from app.core.config import get_settings

UNIT_TYPE_COLUMNS = ("id, code, name, category, region, length_mm, height_mm, depth_mm, joint_mm, core_void_pct, weight_kg, "
                     "color_hex, price_each, units_per_day, is_system, is_active, sort_order")
MATERIAL_COLUMNS = "id, code, name, category, unit_code, price, bag_kg, piece_mm, is_active, sort_order"


@dataclass
class CalcContext:
    """Everything a calculation needs from the database, keyed for quick lookup."""
    settings: dict[str, Any] = field(default_factory=dict)
    unit_types: dict[str, dict[str, Any]] = field(default_factory=dict)
    mortar_types: dict[str, dict[str, Any]] = field(default_factory=dict)
    concrete_grades: dict[str, dict[str, Any]] = field(default_factory=dict)
    materials: dict[str, dict[str, Any]] = field(default_factory=dict)
    lookups: dict[str, list[dict[str, Any]]] = field(default_factory=dict)

    def setting(self, key: str, default: Any = None) -> Any:
        """Typed setting value, or `default` when missing/blank."""
        value = self.settings.get(key)
        return default if value is None or value == "" else value

    def number(self, key: str, default: float) -> float:
        """Numeric setting value, or `default`."""
        try:
            return float(self.setting(key, default))
        except (TypeError, ValueError):
            return default

    @property
    def practice(self) -> str:
        """Building practice the calculators follow: 'india' (cement : sand, IS 456, TMT by kg) or 'us' (ASTM / CMU)."""
        return "india" if str(self.setting("region.practice", "us")).lower() == "india" else "us"

    def lookup_value(self, lookup_type: str, code: str, default: float = 0.0) -> float:
        """value_number of a lookup entry (e.g. the waste % of a paver pattern)."""
        for entry in self.lookups.get(lookup_type, []):
            if entry["code"] == code and entry["value_number"] is not None:
                return float(entry["value_number"])
        return default


def typed_setting(value: str | None, data_type: str) -> Any:
    """Convert a stored setting string into its declared type."""
    if value is None:
        return None
    if data_type == "number":
        try:
            return float(value) if "." in value else int(value)
        except ValueError:
            return None
    if data_type == "boolean":
        return value.strip().lower() in ("1", "true", "yes", "on")
    return value


_cache_lock = threading.Lock()
_cached: tuple[float, CalcContext] | None = None


def invalidate() -> None:
    """Drop the cached context (call after any settings/catalog/price change)."""
    global _cached
    with _cache_lock:
        _cached = None


def _read_context() -> CalcContext:
    """Read settings, catalog, mortar types, price book and lookups in one connection."""
    with db.connection() as conn:
        settings_rows = db.query("SELECT setting_key, setting_value, data_type FROM brisk.app_settings", conn=conn)
        unit_rows = db.query(f"SELECT {UNIT_TYPE_COLUMNS} FROM brisk.unit_types WHERE is_active = 1 ORDER BY sort_order, name", conn=conn)
        mortar_rows = db.query("SELECT code, cement_parts, lime_parts, sand_parts, strength_psi, strength_mpa, use_text, sort_order "
                               "FROM brisk.mortar_types WHERE is_active = 1 ORDER BY sort_order", conn=conn)
        material_rows = db.query(f"SELECT {MATERIAL_COLUMNS} FROM brisk.materials WHERE is_active = 1 ORDER BY sort_order, name", conn=conn)
        grade_rows = db.query("SELECT code, cement_parts, sand_parts, aggregate_parts, water_cement, strength_mpa, use_text, sort_order "
                              "FROM brisk.concrete_grades WHERE is_active = 1 ORDER BY sort_order", conn=conn)
        lookup_rows = db.query("SELECT id, lookup_type, code, name, value_number, color, sort_order, is_active FROM brisk.lookups "
                               "WHERE is_active = 1 ORDER BY lookup_type, sort_order, name", conn=conn)
    context = CalcContext(
        settings={row["setting_key"]: typed_setting(row["setting_value"], row["data_type"]) for row in settings_rows},
        unit_types={row["code"]: row for row in unit_rows},
        mortar_types={row["code"]: row for row in mortar_rows},
        concrete_grades={row["code"]: row for row in grade_rows},
        materials={row["code"]: row for row in material_rows},
    )
    for row in lookup_rows:
        context.lookups.setdefault(row["lookup_type"], []).append(row)
    return context


def load_context() -> CalcContext:
    """Cached CalcContext (refreshed after `catalog_cache_seconds` or `invalidate()`)."""
    global _cached
    with _cache_lock:
        if _cached and time.monotonic() - _cached[0] < get_settings().catalog_cache_seconds:
            return _cached[1]
    context = _read_context()
    with _cache_lock:
        _cached = (time.monotonic(), context)
    return context
