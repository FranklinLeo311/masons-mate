"""Build the design-template section of sql/setup/02_brisk_metadata.sql.

Templates are written here as Python so coordinates stay readable (all mm, plan y grows downward).
Usage:  python scripts/build_templates.py  >> prints the INSERT block; paste it at the end of 02_brisk_metadata.sql.
"""
from __future__ import annotations

import json

FOOT_MM = 304.8
MODULAR_COURSE_MM = 203.2 / 3   # 3 modular courses = 8 in


def feet(value_feet: float) -> float:
    """Convert feet to mm, rounded to 0.1 mm."""
    return round(value_feet * FOOT_MM, 1)


def wall(wall_id: str, start: tuple[float, float], end: tuple[float, float], height_mm: float, unit_code: str,
         kind: str = "exterior", wythes: int = 1, bond: str = "running") -> dict:
    """One wall segment in plan coordinates (feet in, mm out)."""
    return {"id": wall_id, "x1": feet(start[0]), "y1": feet(start[1]), "x2": feet(end[0]), "y2": feet(end[1]),
            "height_mm": round(height_mm, 1), "unit_code": unit_code, "wythes": wythes, "bond": bond, "kind": kind}


def opening(opening_id: str, wall_id: str, opening_type: str, offset_feet: float, width_feet: float, height_feet: float, sill_feet: float = 0) -> dict:
    """One door/window/gate on a wall; offset is from the wall start to the opening's near edge."""
    return {"id": opening_id, "wall_id": wall_id, "type": opening_type, "offset_mm": feet(offset_feet), "width_mm": feet(width_feet),
            "height_mm": feet(height_feet), "sill_mm": feet(sill_feet)}


def design(walls: list[dict], openings: list[dict], labels: list[dict], unit_code: str, height_mm: float, roof: bool) -> dict:
    """Wrap walls/openings/labels with the design-level settings."""
    return {"version": 1,
            "settings": {"default_height_mm": round(height_mm, 1), "default_unit_code": unit_code, "default_bond": "running", "default_wythes": 1,
                         "grid_mm": 101.6, "snap_to_module": True, "show_roof": roof, "roof_pitch_deg": 30, "show_slab": roof},
            "walls": walls, "openings": openings, "labels": labels}


EIGHT_FEET = 36 * MODULAR_COURSE_MM   # 36 modular courses = 8 ft exactly
starter_home = design(
    walls=[wall("w1", (0, 0), (40, 0), EIGHT_FEET, "modular"),
           wall("w2", (40, 0), (40, 30), EIGHT_FEET, "modular"),
           wall("w3", (40, 30), (0, 30), EIGHT_FEET, "modular"),
           wall("w4", (0, 30), (0, 0), EIGHT_FEET, "modular"),
           wall("w5", (20, 0), (20, 18), EIGHT_FEET, "cmu4", kind="interior"),
           wall("w6", (20, 18), (40, 18), EIGHT_FEET, "cmu4", kind="interior")],
    openings=[opening("o1", "w1", "window", 5, 4, 4, 3 + 4 / 12), opening("o2", "w1", "window", 28, 4, 4, 3 + 4 / 12),
              opening("o3", "w2", "window", 7, 4, 4, 3 + 4 / 12), opening("o4", "w3", "door", 18, 3, 6 + 8 / 12),
              opening("o5", "w3", "window", 5, 6, 4, 3 + 4 / 12), opening("o6", "w3", "window", 29, 4, 4, 3 + 4 / 12),
              opening("o7", "w4", "window", 12, 4, 4, 3 + 4 / 12), opening("o8", "w5", "door", 13, 2 + 8 / 12, 6 + 8 / 12),
              opening("o9", "w6", "door", 3, 2 + 8 / 12, 6 + 8 / 12)],
    labels=[{"id": "l1", "text": "Bedroom", "x": feet(30), "y": feet(9)}, {"id": "l2", "text": "Kitchen / Dining", "x": feet(30), "y": feet(24)},
            {"id": "l3", "text": "Living", "x": feet(10), "y": feet(15)}],
    unit_code="modular", height_mm=EIGHT_FEET, roof=True)

garden_wall = design(
    walls=[wall("w1", (0, 0), (20, 0), 18 * MODULAR_COURSE_MM, "modular", kind="garden", wythes=2, bond="english")],
    openings=[], labels=[], unit_code="modular", height_mm=18 * MODULAR_COURSE_MM, roof=False)

boundary_gate = design(
    walls=[wall("w1", (0, 0), (30, 0), 9 * 203.2, "cmu8", kind="garden"),
           wall("w2", (30, 0), (30, 20), 9 * 203.2, "cmu8", kind="garden"),
           wall("w3", (0, 20), (0, 0), 9 * 203.2, "cmu8", kind="garden")],
    openings=[opening("o1", "w1", "gate", 12, 6, 6)],
    labels=[{"id": "l1", "text": "Yard", "x": feet(15), "y": feet(10)}], unit_code="cmu8", height_mm=9 * 203.2, roof=False)

garage = design(
    walls=[wall("w1", (0, 0), (20, 0), 14 * 203.2, "cmu8"), wall("w2", (20, 0), (20, 24), 14 * 203.2, "cmu8"),
           wall("w3", (20, 24), (0, 24), 14 * 203.2, "cmu8"), wall("w4", (0, 24), (0, 0), 14 * 203.2, "cmu8")],
    openings=[opening("o1", "w3", "door", 2, 16, 7), opening("o2", "w4", "door", 4, 3, 6 + 8 / 12),
              opening("o3", "w2", "window", 10, 4, 3 + 4 / 12, 4)],
    labels=[{"id": "l1", "text": "Garage", "x": feet(10), "y": feet(12)}], unit_code="cmu8", height_mm=14 * 203.2, roof=True)

blank = design(walls=[], openings=[], labels=[], unit_code="modular", height_mm=EIGHT_FEET, roof=False)

TEMPLATES = [
    ("blank", "Blank plan", "Start from an empty grid.", blank, 0),
    ("starter-home", "Starter home 40 × 30 ft", "Brick veneer house shell with block partitions, 3 rooms, door and windows.", starter_home, 10),
    ("garage", "Block garage 20 × 24 ft", "8 in CMU garage with an overhead door, man door and window.", garage, 20),
    ("garden-wall", "Garden wall 20 ft", "Double-wythe brick garden wall in English bond, 4 ft high.", garden_wall, 30),
    ("boundary-gate", "Boundary wall with gate", "U-shaped 6 ft block boundary wall with a 6 ft gate.", boundary_gate, 40),
]


def sql_text(value: str) -> str:
    """Quote a string as a '...' SQL literal."""
    return "'" + value.replace("'", "''") + "'"


def main() -> None:
    """Print the idempotent INSERT block for brisk.design_templates."""
    print("/* ---------------------------------------------------------------- design templates (generated by scripts/build_templates.py) */")
    print("INSERT INTO brisk.design_templates (code, name, description, design_json, sort_order)")
    print("SELECT v.code, v.name, v.description, v.design_json, v.sort_order FROM (VALUES")
    rows = [f"  ({sql_text(code)}, {sql_text(name)}, {sql_text(description)}, {sql_text(json.dumps(body, separators=(',', ':')))}, {order})"
            for code, name, description, body, order in TEMPLATES]
    print(",\n".join(rows))
    print(") v(code, name, description, design_json, sort_order)")
    print("WHERE NOT EXISTS (SELECT 1 FROM brisk.design_templates t WHERE t.code = v.code);")
    print("GO")


if __name__ == "__main__":
    main()
