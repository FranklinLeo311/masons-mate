"""Home / wall designs drawn in the plan editor, starter templates, the room library and the live design take-off."""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import DesignWriter, Reader
from app.api.routers.projects import project_id_of
from app.common.design_model import normalize_design
from app.core import db
from app.core.errors import BadRequest, NotFound
from app.services import audit, catalog, design_takeoff

router = APIRouter(tags=["designs"])

EMPTY_DESIGN: dict[str, Any] = {"version": 2, "settings": {}, "walls": [], "openings": [], "labels": []}
MAX_WALLS = 2000


class DesignCreateIn(BaseModel):
    """New design body: a name, optional job and starter template."""
    name: str = Field(min_length=1, max_length=200)
    project_id: str | None = None
    template_code: str | None = None


class DesignSaveIn(BaseModel):
    """Save design body."""
    name: str = Field(min_length=1, max_length=200)
    project_id: str | None = None
    design: dict[str, Any]


class TakeoffIn(BaseModel):
    """Live take-off body: the design as it is on screen (unsaved)."""
    design: dict[str, Any]


def validate_design(design: dict[str, Any]) -> dict[str, Any]:
    """Light structural check of a design (lists present, walls have coordinates, not absurdly large)."""
    for key in ("walls", "openings", "labels"):
        if not isinstance(design.get(key, []), list):
            raise BadRequest(f"design.{key} must be a list")
    walls = design.get("walls", [])
    if len(walls) > MAX_WALLS:
        raise BadRequest(f"A design can have at most {MAX_WALLS} walls")
    for wall in walls:
        if not all(isinstance(wall.get(axis), (int, float)) for axis in ("x1", "y1", "x2", "y2")) or not wall.get("id"):
            raise BadRequest("Every wall needs an id and x1, y1, x2, y2")
    return normalize_design({**EMPTY_DESIGN, **design})


def _detail(public_id: str) -> dict:
    """Design with its JSON parsed, or 404."""
    row = db.query_one("SELECT d.public_id, d.name, p.public_id AS project_id, p.name AS project_name, d.design_json, d.updated_at "
                       "FROM brisk.home_designs d LEFT JOIN brisk.projects p ON p.id = d.project_id "
                       "WHERE d.public_id = ? AND d.is_archived = 0", (public_id,))
    if not row:
        raise NotFound("Design")
    row["design"] = normalize_design(json.loads(row.pop("design_json")))
    return row


def _counts(design: dict[str, Any]) -> tuple[int, int]:
    """(wall count, units to order) for the list columns; units are 0 when the take-off cannot run."""
    try:
        result = design_takeoff.takeoff(design, catalog.load_context())
        return len(design.get("walls", [])), sum(row["units_to_order"] for row in result["units_by_type"])
    except (KeyError, TypeError, ValueError):
        return len(design.get("walls", [])), 0


@router.get("/design-templates")
def list_templates(_: Reader) -> list[dict]:
    """Starter designs for "New design"."""
    rows = db.query("SELECT code, name, description, design_json FROM brisk.design_templates WHERE is_active = 1 ORDER BY sort_order, name")
    return [{"code": row["code"], "name": row["name"], "description": row["description"], "design": json.loads(row["design_json"])} for row in rows]


@router.get("/room-presets")
def list_room_presets(_: Reader) -> list[dict]:
    """Ready-made rooms (rectangle + door + windows) for the designer's room library."""
    rows = db.query("SELECT code, name, category, width_mm, depth_mm, wall_kind, door_json, windows_json, sort_order "
                    "FROM brisk.room_presets WHERE is_active = 1 ORDER BY sort_order, name")
    for row in rows:
        door_json = row.pop("door_json")
        row["door"] = json.loads(door_json) if door_json else None
        row["windows"] = json.loads(row.pop("windows_json") or "[]")
    return rows


@router.get("/designs")
def list_designs(_: Reader, project_id: str | None = None, search: str | None = None) -> list[dict]:
    """Designs, newest first, optionally for one job or matching a name."""
    conditions, params = ["d.is_archived = 0"], []
    if project_id:
        conditions.append("d.project_id = ?")
        params.append(project_id_of(project_id))
    if search:
        conditions.append("(d.name LIKE ? OR p.name LIKE ?)")
        params += [f"%{search}%"] * 2
    return db.query("SELECT d.public_id, d.name, p.public_id AS project_id, p.name AS project_name, d.wall_count, d.unit_count, d.updated_at "
                    "FROM brisk.home_designs d LEFT JOIN brisk.projects p ON p.id = d.project_id "
                    f"WHERE {' AND '.join(conditions)} ORDER BY d.updated_at DESC LIMIT 500", params)


@router.post("/designs")
def create_design(body: DesignCreateIn, user: DesignWriter) -> dict:
    """Create a design, starting from a template when one is given."""
    design = EMPTY_DESIGN
    if body.template_code:
        template_json = db.scalar("SELECT design_json FROM brisk.design_templates WHERE code = ? AND is_active = 1", (body.template_code,))
        if template_json is None:
            raise NotFound("Template")
        design = normalize_design(json.loads(template_json))
    wall_count, unit_count = _counts(design)
    public_id = db.scalar("INSERT INTO brisk.home_designs (project_id, name, design_json, wall_count, unit_count, created_by) "
                          " VALUES (?,?,?,?,?,?) RETURNING public_id",
                          (project_id_of(body.project_id), body.name, json.dumps(design), wall_count, unit_count, user.id))
    audit.log_action("design_created", user_id=user.id, entity="design", entity_id=public_id, detail={"template": body.template_code})
    return _detail(public_id)


@router.get("/designs/{public_id}")
def get_design(public_id: str, _: Reader) -> dict:
    """One design with its plan JSON."""
    return _detail(public_id)


@router.put("/designs/{public_id}")
def save_design(public_id: str, body: DesignSaveIn, user: DesignWriter) -> dict:
    """Save the plan (and name / job); list counts are refreshed from a take-off."""
    _detail(public_id)
    design = validate_design(body.design)
    wall_count, unit_count = _counts(design)
    project_id = project_id_of(body.project_id)
    db.execute("UPDATE brisk.home_designs SET name = ?, project_id = ?, design_json = ?, wall_count = ?, unit_count = ?, updated_at = SYSUTCDATETIME() "
               "WHERE public_id = ?", (body.name, project_id, json.dumps(design), wall_count, unit_count, public_id))
    if project_id:
        db.execute("UPDATE brisk.projects SET updated_at = SYSUTCDATETIME() WHERE id = ?", (project_id,))
    audit.log_action("design_saved", user_id=user.id, entity="design", entity_id=public_id, detail={"walls": wall_count})
    return _detail(public_id)


class DuplicateIn(BaseModel):
    """Duplicate-design body: the copy's name (defaults to "<name> (copy)")."""
    name: str | None = Field(default=None, max_length=200)


@router.post("/designs/{public_id}/duplicate")
def duplicate_design(public_id: str, body: DuplicateIn, user: DesignWriter) -> dict:
    """Copy a design (same job) as a new design, e.g. Option A brick / Option B block."""
    source = _detail(public_id)
    project_id = project_id_of(source["project_id"])
    wall_count, unit_count = _counts(source["design"])
    new_id = db.scalar("INSERT INTO brisk.home_designs (project_id, name, design_json, wall_count, unit_count, created_by) "
                       " VALUES (?,?,?,?,?,?) RETURNING public_id",
                       (project_id, body.name or f"{source['name']} (copy)"[:200], json.dumps(source["design"]), wall_count, unit_count, user.id))
    audit.log_action("design_duplicated", user_id=user.id, entity="design", entity_id=new_id, detail={"from": public_id})
    return _detail(new_id)


@router.post("/designs/{public_id}/archive")
def archive_design(public_id: str, user: DesignWriter) -> dict:
    """Hide a design from lists."""
    if not db.execute("UPDATE brisk.home_designs SET is_archived = 1 WHERE public_id = ?", (public_id,)):
        raise NotFound("Design")
    audit.log_action("design_archived", user_id=user.id, entity="design", entity_id=public_id)
    return {"ok": True}


@router.post("/designs/takeoff")
def live_takeoff(body: TakeoffIn, _: Reader) -> dict:
    """Take-off of the design as currently drawn (not saved)."""
    try:
        return design_takeoff.takeoff(validate_design(body.design), catalog.load_context())
    except ValueError as error:
        raise BadRequest(str(error))
