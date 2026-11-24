"""Design document model helpers: upgrade a v1 design (single floor, roof flags in settings) to v2 (floors + roof object).

The rules mirror docs/api-contract.md "Design v2" and the frontend's normalizeDesign, so both sides read old designs the same way.
"""
from __future__ import annotations

import copy
from typing import Any

GROUND_FLOOR_ID = "f1"
DEFAULT_SLAB_MM = 150.0
DEFAULT_ROOF = {"type": "gable", "pitch_deg": 30.0, "overhang_mm": 450.0, "covering_code": "roof_shingles", "ridge_axis": "auto", "slab_mm": 150.0}
ROOF_TYPES = {"gable", "hip", "flat", "shed", "none"}


def normalize_design(design: dict[str, Any]) -> dict[str, Any]:
    """A v2 copy of `design`: floors present, every wall/label on a floor, a complete roof object."""
    upgraded = copy.deepcopy(design or {})
    settings = upgraded.setdefault("settings", {})
    for key in ("walls", "openings", "labels"):
        upgraded.setdefault(key, [])
    default_height = float(settings.get("default_height_mm") or 2438.4)

    floors = upgraded.get("floors") or [{"id": GROUND_FLOOR_ID, "name": "Ground floor", "height_mm": default_height, "slab_mm": DEFAULT_SLAB_MM}]
    for floor in floors:
        floor.setdefault("name", "Floor")
        floor["height_mm"] = float(floor.get("height_mm") or default_height)
        floor["slab_mm"] = float(floor.get("slab_mm") if floor.get("slab_mm") is not None else DEFAULT_SLAB_MM)
    upgraded["floors"] = floors
    floor_ids = {floor["id"] for floor in floors}
    first_floor_id = floors[0]["id"]
    for item in upgraded["walls"] + upgraded["labels"]:
        if item.get("floor_id") not in floor_ids:
            item["floor_id"] = first_floor_id

    if not isinstance(upgraded.get("roof"), dict):
        upgraded["roof"] = {**DEFAULT_ROOF, "type": "gable" if settings.get("show_roof") else "none",
                            "pitch_deg": float(settings.get("roof_pitch_deg") or DEFAULT_ROOF["pitch_deg"])}
    else:
        upgraded["roof"] = {**DEFAULT_ROOF, **upgraded["roof"]}
    if upgraded["roof"]["type"] not in ROOF_TYPES:
        upgraded["roof"]["type"] = "gable"
    upgraded["version"] = 2
    return upgraded


def floor_elevations(design: dict[str, Any]) -> dict[str, float]:
    """Elevation (mm) of each floor id: the sum of wall height + slab of every floor below it."""
    elevations, running = {}, 0.0
    for floor in design["floors"]:
        elevations[floor["id"]] = running
        running += float(floor["height_mm"]) + float(floor["slab_mm"])
    return elevations
