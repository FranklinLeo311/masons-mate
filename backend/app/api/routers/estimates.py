"""Estimates (quotes): list, create with defaults from settings, edit header + lines, append take-off items,
plain-text export and archive."""
from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.api.deps import EstimateWriter, Reader
from app.api.routers.projects import project_id_of
from app.common.sql import ESTIMATE_ROW_FROM, ESTIMATE_ROW_SELECT, page_clause
from app.core import db
from app.core.errors import NotFound
from app.services import audit, catalog, estimates

router = APIRouter(prefix="/estimates", tags=["estimates"])


class EstimateCreateIn(BaseModel):
    """New estimate body."""
    title: str = Field(min_length=1, max_length=200)
    project_id: str | None = None
    client_name: str | None = Field(default=None, max_length=200)


class LineIn(BaseModel):
    """One estimate line (id present for an existing line)."""
    id: int | None = None
    item_code: str | None = None
    description: str = Field(min_length=1, max_length=400)
    quantity: float = Field(ge=0)
    unit_code: str = "ea"
    unit_price: float = Field(ge=0)
    source: str = "manual"


class EstimateSaveIn(BaseModel):
    """Save estimate body: header and the full list of lines."""
    title: str = Field(min_length=1, max_length=200)
    client_name: str | None = None
    project_id: str | None = None
    estimate_date: dt.date
    valid_until: dt.date | None = None
    currency: str = Field(default="₹", max_length=5)
    markup_pct: float = Field(ge=0, le=500, default=0)
    tax_pct: float = Field(ge=0, le=100, default=0)
    status_code: str = "draft"
    notes: str | None = None
    lines: list[LineIn] = []
    remember_prices: bool = False


class ItemsIn(BaseModel):
    """Append take-off items body."""
    items: list[LineIn]


@router.get("")
def list_estimates(_: Reader, project_id: str | None = None, status: str | None = None, search: str | None = None,
                   page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=200)) -> dict:
    """Estimates, newest activity first, filtered by job, status and text, one page at a time."""
    conditions, params = ["e.is_archived = 0"], []
    if project_id:
        conditions.append("e.project_id = ?")
        params.append(project_id_of(project_id))
    if status:
        conditions.append("e.status_code = ?")
        params.append(status)
    if search:
        conditions.append("(e.title LIKE ? OR e.estimate_number LIKE ? OR e.client_name LIKE ? OR p.name LIKE ?)")
        params += [f"%{search}%"] * 4
    where = " AND ".join(conditions)
    total = db.scalar(f"SELECT COUNT(*) {ESTIMATE_ROW_FROM} WHERE {where}", params)
    items = db.query(f"SELECT {ESTIMATE_ROW_SELECT} {ESTIMATE_ROW_FROM} WHERE {where} ORDER BY e.updated_at DESC {page_clause(page, page_size)}", params)
    return {"items": items, "total": total}


@router.post("")
def create_estimate(body: EstimateCreateIn, user: EstimateWriter) -> dict:
    """Create an empty estimate with currency, markup, tax, notes and validity from settings."""
    context = catalog.load_context()
    project_id = project_id_of(body.project_id)
    client_name = body.client_name
    if project_id and not client_name:
        client_name = db.scalar("SELECT client_name FROM brisk.projects WHERE id = ?", (project_id,))
    with db.connection() as conn:
        public_id = db.scalar("INSERT INTO brisk.estimates (estimate_number, project_id, title, client_name, valid_until, currency, markup_pct, tax_pct, notes, created_by) "
                              " VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING public_id",
                              (estimates.next_number(conn), project_id, body.title, client_name, estimates.default_valid_until(),
                               str(context.setting("estimate.currency", "$")), context.number("estimate.markup_pct", 15),
                               context.number("estimate.tax_pct", 0), context.setting("estimate.notes"), user.id), conn)
        audit.log_action("estimate_created", user_id=user.id, entity="estimate", entity_id=public_id, conn=conn)
    return estimates.detail(public_id)


@router.get("/{public_id}")
def get_estimate(public_id: str, _: Reader) -> dict:
    """Estimate with lines, totals and company block."""
    return estimates.detail(public_id)


@router.put("/{public_id}")
def save_estimate(public_id: str, body: EstimateSaveIn, user: EstimateWriter) -> dict:
    """Save header and lines; optionally remember typed prices in the price book."""
    project_id = project_id_of(body.project_id)
    lines = [line.model_dump() for line in body.lines]
    with db.connection() as conn:
        estimate_id = estimates.estimate_id_of(public_id, conn)
        db.execute("UPDATE brisk.estimates SET title = ?, client_name = ?, project_id = ?, estimate_date = ?, valid_until = ?, currency = ?, "
                   "markup_pct = ?, tax_pct = ?, status_code = ?, notes = ? WHERE id = ?",
                   (body.title, body.client_name, project_id, body.estimate_date, body.valid_until, body.currency, body.markup_pct,
                    body.tax_pct, body.status_code, body.notes, estimate_id), conn)
        estimates.save_lines(estimate_id, lines, conn)
        estimates.refresh_total(estimate_id, conn)
        remembered = estimates.remember_prices(lines, conn) if body.remember_prices else 0
        audit.log_action("estimate_saved", user_id=user.id, entity="estimate", entity_id=public_id,
                         detail={"lines": len(lines), "status": body.status_code, "prices_remembered": remembered}, conn=conn)
    return estimates.detail(public_id)


@router.post("/{public_id}/items")
def add_items(public_id: str, body: ItemsIn, user: EstimateWriter) -> dict:
    """Append take-off items to the estimate."""
    estimates.append_items(public_id, [item.model_dump() for item in body.items])
    audit.log_action("estimate_items_added", user_id=user.id, entity="estimate", entity_id=public_id, detail={"items": len(body.items)})
    return estimates.detail(public_id)


@router.get("/{public_id}/text")
def estimate_text(public_id: str, _: Reader) -> dict:
    """Plain-text quote for e-mail / WhatsApp."""
    return {"text": estimates.plain_text(estimates.detail(public_id))}


@router.post("/{public_id}/archive")
def archive_estimate(public_id: str, user: EstimateWriter) -> dict:
    """Hide an estimate from lists."""
    if not db.execute("UPDATE brisk.estimates SET is_archived = 1 WHERE public_id = ?", (public_id,)):
        raise NotFound("Estimate")
    audit.log_action("estimate_archived", user_id=user.id, entity="estimate", entity_id=public_id)
    return {"ok": True}
