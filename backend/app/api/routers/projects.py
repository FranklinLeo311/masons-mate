"""Jobs (brisk.projects) and saved calculator take-offs (brisk.takeoffs).

A job groups a client's designs, estimates and saved take-offs. Nothing is hard-deleted: archive sets is_archived.
"""
from __future__ import annotations

import datetime as dt
import json
from typing import Any, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.api.deps import ProjectWriter, Reader
from app.common.sql import ESTIMATE_ROW_SELECT, ESTIMATE_ROW_FROM, PROJECT_ROW_SELECT, page_clause
from app.core import db
from app.core.errors import BadRequest, NotFound
from app.services import audit, catalog, masonry_calc, site_calc
from app.services.calc_models import (ConcreteCalcIn, CoursingCalcIn, HouseCostIn, MortarCalcIn, PaintCalcIn, PaversCalcIn, PlasterCalcIn,
                                      SteelCalcIn, TilesCalcIn, WallCalcIn)

router = APIRouter(tags=["projects"])


class ProjectIn(BaseModel):
    """Create/update job body."""
    name: str = Field(min_length=1, max_length=200)
    client_name: str | None = Field(default=None, max_length=200)
    client_phone: str | None = Field(default=None, max_length=50)
    client_email: str | None = Field(default=None, max_length=200)
    site_address: str | None = Field(default=None, max_length=400)
    status_code: str = "lead"
    start_date: dt.date | None = None
    notes: str | None = None


class TakeoffIn(BaseModel):
    """Save-a-calculator-run body; the server recomputes the results from `inputs`."""
    project_id: str | None = None
    tool: Literal["wall", "concrete", "mortar", "coursing", "pavers", "plaster", "tiles", "paint", "steel", "house-cost"]
    title: str = Field(min_length=1, max_length=200)
    inputs: dict[str, Any]


def project_id_of(public_id: str | None) -> int | None:
    """Internal id of a job from its public id (None for None); 404 when it does not exist."""
    if not public_id:
        return None
    project_id = db.scalar("SELECT id FROM brisk.projects WHERE public_id = ? AND is_archived = 0", (public_id,))
    if project_id is None:
        raise NotFound("Job")
    return project_id


def _project(public_id: str) -> dict:
    """Full job row with its counts, or 404."""
    row = db.query_one(f"SELECT {PROJECT_ROW_SELECT}, p.client_phone, p.client_email, p.notes, p.created_at FROM brisk.projects p "
                       "WHERE p.public_id = ? AND p.is_archived = 0", (public_id,))
    if not row:
        raise NotFound("Job")
    return row


@router.get("/projects")
def list_projects(_: Reader, search: str | None = None, status: str | None = None,
                  page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=200)) -> dict:
    """Jobs, newest activity first, filtered by text and status, one page at a time."""
    conditions, params = ["p.is_archived = 0"], []
    if search:
        conditions.append("(p.name LIKE ? OR p.client_name LIKE ? OR p.site_address LIKE ?)")
        params += [f"%{search}%"] * 3
    if status:
        conditions.append("p.status_code = ?")
        params.append(status)
    where = " AND ".join(conditions)
    total = db.scalar(f"SELECT COUNT(*) FROM brisk.projects p WHERE {where}", params)
    items = db.query(f"SELECT {PROJECT_ROW_SELECT} FROM brisk.projects p WHERE {where} ORDER BY p.updated_at DESC {page_clause(page, page_size)}", params)
    return {"items": items, "total": total}


@router.post("/projects")
def create_project(body: ProjectIn, user: ProjectWriter) -> dict:
    """Create a job."""
    public_id = db.scalar("INSERT INTO brisk.projects (name, client_name, client_phone, client_email, site_address, status_code, start_date, notes, created_by) "
                          " VALUES (?,?,?,?,?,?,?,?,?) RETURNING public_id",
                          (body.name, body.client_name, body.client_phone, body.client_email, body.site_address, body.status_code,
                           body.start_date, body.notes, user.id))
    audit.log_action("project_created", user_id=user.id, entity="project", entity_id=public_id)
    return _project(public_id)


@router.get("/projects/{public_id}")
def get_project(public_id: str, _: Reader) -> dict:
    """A job with its designs, estimates and saved take-offs."""
    project = _project(public_id)
    project_id = project_id_of(public_id)
    project["designs"] = db.query("SELECT d.public_id, d.name, p.public_id AS project_id, p.name AS project_name, d.wall_count, d.unit_count, d.updated_at "
                                  "FROM brisk.home_designs d JOIN brisk.projects p ON p.id = d.project_id "
                                  "WHERE d.project_id = ? AND d.is_archived = 0 ORDER BY d.updated_at DESC", (project_id,))
    project["estimates"] = db.query(f"SELECT {ESTIMATE_ROW_SELECT} {ESTIMATE_ROW_FROM} WHERE e.project_id = ? AND e.is_archived = 0 "
                                    "ORDER BY e.updated_at DESC", (project_id,))
    project["takeoffs"] = db.query("SELECT t.public_id, t.tool, t.title, t.created_at, ? AS project_id FROM brisk.takeoffs t "
                                   "WHERE t.project_id = ? AND t.is_archived = 0 ORDER BY t.created_at DESC", (public_id, project_id))
    return project


@router.put("/projects/{public_id}")
def update_project(public_id: str, body: ProjectIn, user: ProjectWriter) -> dict:
    """Edit a job's details and status."""
    project_id = project_id_of(public_id)
    db.execute("UPDATE brisk.projects SET name = ?, client_name = ?, client_phone = ?, client_email = ?, site_address = ?, status_code = ?, "
               "start_date = ?, notes = ?, updated_at = SYSUTCDATETIME() WHERE id = ?",
               (body.name, body.client_name, body.client_phone, body.client_email, body.site_address, body.status_code,
                body.start_date, body.notes, project_id))
    audit.log_action("project_updated", user_id=user.id, entity="project", entity_id=public_id, detail={"status": body.status_code})
    return _project(public_id)


@router.post("/projects/{public_id}/archive")
def archive_project(public_id: str, user: ProjectWriter) -> dict:
    """Hide a job from lists (its designs and estimates stay, unlinked lists still show them)."""
    project_id = project_id_of(public_id)
    db.execute("UPDATE brisk.projects SET is_archived = 1, updated_at = SYSUTCDATETIME() WHERE id = ?", (project_id,))
    audit.log_action("project_archived", user_id=user.id, entity="project", entity_id=public_id)
    return {"ok": True}


# ---------------------------------------------------------------- saved take-offs
CALCULATORS = {
    "wall": (WallCalcIn, lambda body, context: masonry_calc.wall(body, context)),
    "concrete": (ConcreteCalcIn, lambda body, context: masonry_calc.concrete(body, context)),
    "mortar": (MortarCalcIn, lambda body, context: masonry_calc.mortar_batch(body, context)),
    "coursing": (CoursingCalcIn, lambda body, _context: masonry_calc.coursing(body)),
    "pavers": (PaversCalcIn, lambda body, context: masonry_calc.pavers(body, context)),
    "plaster": (PlasterCalcIn, lambda body, context: site_calc.plaster(body, context)),
    "tiles": (TilesCalcIn, lambda body, context: site_calc.tiles(body, context)),
    "paint": (PaintCalcIn, lambda body, context: site_calc.paint(body, context)),
    "steel": (SteelCalcIn, lambda body, context: site_calc.steel(body, context)),
    "house-cost": (HouseCostIn, lambda body, context: site_calc.house_cost(body, context)),
}


@router.post("/takeoffs")
def save_takeoff(body: TakeoffIn, user: ProjectWriter) -> dict:
    """Re-run the calculator on the given inputs and store inputs + results (optionally on a job)."""
    model, calculate = CALCULATORS[body.tool]
    try:
        request = model.model_validate(body.inputs)
    except ValueError as error:
        raise BadRequest(f"Inputs are not valid for the {body.tool} calculator: {error}")
    results = calculate(request, catalog.load_context())
    project_id = project_id_of(body.project_id)
    public_id = db.scalar("INSERT INTO brisk.takeoffs (project_id, tool, title, inputs_json, results_json, created_by) "
                          "VALUES (?,?,?,?,?,?) RETURNING public_id",
                          (project_id, body.tool, body.title, request.model_dump_json(), json.dumps(results, default=str), user.id))
    if project_id:
        db.execute("UPDATE brisk.projects SET updated_at = SYSUTCDATETIME() WHERE id = ?", (project_id,))
    audit.log_action("takeoff_saved", user_id=user.id, entity="takeoff", entity_id=public_id, detail={"tool": body.tool})
    return {"public_id": public_id, "tool": body.tool, "title": body.title, "project_id": body.project_id,
            "created_at": db.scalar("SELECT created_at FROM brisk.takeoffs WHERE public_id = ?", (public_id,))}


@router.get("/takeoffs/{public_id}")
def get_takeoff(public_id: str, _: Reader) -> dict:
    """A saved take-off with its inputs and results."""
    row = db.query_one("SELECT t.public_id, t.tool, t.title, t.created_at, p.public_id AS project_id, t.inputs_json, t.results_json "
                       "FROM brisk.takeoffs t LEFT JOIN brisk.projects p ON p.id = t.project_id "
                       "WHERE t.public_id = ? AND t.is_archived = 0", (public_id,))
    if not row:
        raise NotFound("Take-off")
    row["inputs"], row["results"] = json.loads(row.pop("inputs_json")), json.loads(row.pop("results_json"))
    return row


@router.post("/takeoffs/{public_id}/archive")
def archive_takeoff(public_id: str, user: ProjectWriter) -> dict:
    """Hide a saved take-off."""
    if not db.execute("UPDATE brisk.takeoffs SET is_archived = 1 WHERE public_id = ?", (public_id,)):
        raise NotFound("Take-off")
    audit.log_action("takeoff_archived", user_id=user.id, entity="takeoff", entity_id=public_id)
    return {"ok": True}
