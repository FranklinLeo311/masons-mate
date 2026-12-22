"""Labour register (/labour/*): workers, daily attendance, advances / wage payments and the weekly wage sheet.

Like the site apps contractors use in Tamil Nadu: mark each worker present / half day / absent with overtime, give
advances during the week, and settle the balance on pay day. Nothing is deleted: workers are made inactive and
payments archived; attendance for a day is overwritten when marked again.
"""
from __future__ import annotations

import datetime as dt
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import ProjectWriter, Reader
from app.common.clock import site_today
from app.core import db
from app.core.errors import BadRequest, NotFound
from app.services import audit, catalog, labour

router = APIRouter(prefix="/labour", tags=["labour"])

WORKER_SELECT = """
    w.id, w.public_id, w.full_name, w.phone, w.role_code, w.daily_wage, w.notes, w.is_active, w.updated_at,
    p.public_id AS project_id, p.name AS project_name"""
WORKER_FROM = "FROM brisk.workers w LEFT JOIN brisk.projects p ON p.id = w.project_id"


class WorkerIn(BaseModel):
    """Create/update worker body."""
    full_name: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(default=None, max_length=50)
    role_code: str = Field(default="helper", max_length=60)
    daily_wage: float = Field(ge=0, le=100000)
    project_id: str | None = None
    notes: str | None = Field(default=None, max_length=1000)
    is_active: bool = True


class AttendanceEntry(BaseModel):
    """One worker's attendance on the day."""
    worker_id: str
    status_code: Literal["present", "half", "absent"]
    ot_hours: float = Field(ge=0, le=16, default=0)
    note: str | None = Field(default=None, max_length=400)


class AttendanceIn(BaseModel):
    """Mark attendance for a day (any number of workers)."""
    work_date: dt.date
    project_id: str | None = None
    entries: list[AttendanceEntry] = Field(min_length=1)


class PaymentIn(BaseModel):
    """Advance, wage or bonus paid to a worker."""
    worker_id: str
    pay_date: dt.date
    amount: float = Field(gt=0, le=10_000_000)
    kind: Literal["advance", "wage", "bonus"] = "advance"
    note: str | None = Field(default=None, max_length=400)


class SettleIn(BaseModel):
    """Pay every positive balance of a wage period."""
    date_from: dt.date
    date_to: dt.date
    pay_date: dt.date | None = None
    worker_ids: list[str] | None = None          # only these workers (default: everyone with a balance)


def project_db_id(public_id: str | None, conn=None) -> int | None:
    """Internal job id, or None; 404 for an unknown job."""
    if not public_id:
        return None
    project_id = db.scalar("SELECT id FROM brisk.projects WHERE public_id = ? AND is_archived = 0", (public_id,), conn)
    if project_id is None:
        raise NotFound("Job")
    return project_id


def worker_row(public_id: str, conn=None) -> dict:
    """Worker by public id, or 404."""
    row = db.query_one(f"SELECT {WORKER_SELECT} {WORKER_FROM} WHERE w.public_id = ? AND w.is_archived = 0", (public_id,), conn)
    if not row:
        raise NotFound("Worker")
    return row


def public(row: dict) -> dict:
    """A worker row without the internal id."""
    return {key: value for key, value in row.items() if key != "id"}


# ---------------------------------------------------------------- workers
@router.get("/workers")
def list_workers(_: Reader, include_inactive: bool = False) -> list[dict]:
    """Workers by name (active only unless asked)."""
    rows = db.query(f"SELECT {WORKER_SELECT} {WORKER_FROM} WHERE w.is_archived = 0 {'' if include_inactive else 'AND w.is_active = 1'} "
                    "ORDER BY w.full_name")
    return [public(row) for row in rows]


@router.post("/workers")
def create_worker(body: WorkerIn, user: ProjectWriter) -> dict:
    """Add a worker."""
    public_id = db.scalar("INSERT INTO brisk.workers (full_name, phone, role_code, daily_wage, project_id, notes, is_active, created_by) "
                          "VALUES (?,?,?,?,?,?,?,?) RETURNING public_id",
                          (body.full_name.strip(), body.phone, body.role_code, body.daily_wage, project_db_id(body.project_id), body.notes,
                           body.is_active, user.id))
    audit.log_action("worker_created", user_id=user.id, entity="worker", entity_id=public_id)
    return public(worker_row(public_id))


@router.put("/workers/{worker_id}")
def update_worker(worker_id: str, body: WorkerIn, user: ProjectWriter) -> dict:
    """Edit a worker (a wage change applies from the next day marked; past days keep their wage)."""
    worker_row(worker_id)
    db.execute("UPDATE brisk.workers SET full_name = ?, phone = ?, role_code = ?, daily_wage = ?, project_id = ?, notes = ?, is_active = ?, "
               "updated_at = SYSUTCDATETIME() WHERE public_id = ?",
               (body.full_name.strip(), body.phone, body.role_code, body.daily_wage, project_db_id(body.project_id), body.notes, body.is_active, worker_id))
    audit.log_action("worker_updated", user_id=user.id, entity="worker", entity_id=worker_id)
    return public(worker_row(worker_id))


@router.delete("/workers/{worker_id}")
def archive_worker(worker_id: str, user: ProjectWriter) -> dict:
    """Remove a worker added by mistake (archived with their attendance kept; they drop out of lists and wage sheets)."""
    worker_row(worker_id)
    db.execute("UPDATE brisk.workers SET is_archived = 1, is_active = 0, updated_at = SYSUTCDATETIME() WHERE public_id = ?", (worker_id,))
    audit.log_action("worker_archived", user_id=user.id, entity="worker", entity_id=worker_id)
    return {"archived": True}


# ---------------------------------------------------------------- attendance
def today() -> dt.date:
    """Today on site (region.timezone setting)."""
    return site_today(str(catalog.load_context().setting("region.timezone", "Asia/Kolkata")))


@router.get("/attendance")
def day_attendance(_: Reader, work_date: dt.date | None = None, project_id: str | None = None) -> dict:
    """Active workers (of the job, when given) with what is marked for the day (default today on site)."""
    work_date = work_date or today()
    project = project_db_id(project_id)
    rows = db.query(f"SELECT {WORKER_SELECT}, a.status_code, a.ot_hours, a.wage_amount, a.note AS attendance_note, "
                    "ap.public_id AS marked_project_id "
                    f"{WORKER_FROM} LEFT JOIN brisk.attendance a ON a.worker_id = w.id AND a.work_date = ? "
                    "LEFT JOIN brisk.projects ap ON ap.id = a.project_id "
                    "WHERE w.is_archived = 0 AND (w.is_active = 1 OR a.id IS NOT NULL) AND (?::int IS NULL OR w.project_id = ? OR a.project_id = ?) "
                    "ORDER BY w.full_name", (work_date, project, project, project))
    marked = [row for row in rows if row["status_code"]]
    return {"work_date": work_date.isoformat(), "workers": [public(row) for row in rows],
            "summary": {"marked": len(marked), "present": sum(1 for row in marked if row["status_code"] == "present"),
                        "half": sum(1 for row in marked if row["status_code"] == "half"),
                        "absent": sum(1 for row in marked if row["status_code"] == "absent"),
                        "wages": round(sum(float(row["wage_amount"] or 0) for row in marked), 2)}}


@router.put("/attendance")
def mark_attendance(body: AttendanceIn, user: ProjectWriter) -> dict:
    """Mark (or re-mark) attendance for a day; the day's wage is worked out from the worker's current daily wage."""
    if body.work_date > today():
        raise BadRequest("Attendance cannot be marked for a future date")
    context = catalog.load_context()
    hours, multiplier = context.number("labour.hours_per_day", 8), context.number("labour.ot_multiplier", 1)
    with db.connection() as conn:
        project = project_db_id(body.project_id, conn)
        for entry in body.entries:
            worker = worker_row(entry.worker_id, conn)
            wage = float(worker["daily_wage"])
            amount = labour.day_wage(wage, entry.status_code, entry.ot_hours, hours, multiplier)
            db.execute("INSERT INTO brisk.attendance (worker_id, work_date, project_id, status_code, ot_hours, daily_wage, wage_amount, note, updated_by) "
                       "VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (worker_id, work_date) DO UPDATE SET project_id = EXCLUDED.project_id, "
                       "status_code = EXCLUDED.status_code, ot_hours = EXCLUDED.ot_hours, daily_wage = EXCLUDED.daily_wage, "
                       "wage_amount = EXCLUDED.wage_amount, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = SYSUTCDATETIME()",
                       (worker["id"], body.work_date, project, entry.status_code, entry.ot_hours, wage, amount, entry.note, user.id), conn)
        audit.log_action("attendance_marked", user_id=user.id, entity="attendance", entity_id=body.work_date.isoformat(),
                         detail={"workers": len(body.entries)}, conn=conn)
    return day_attendance(user, body.work_date, body.project_id)


# ---------------------------------------------------------------- payments
@router.get("/payments")
def list_payments(_: Reader, date_from: dt.date | None = None, date_to: dt.date | None = None, worker_id: str | None = None) -> list[dict]:
    """Payments (newest first), optionally for a period and / or one worker."""
    return db.query("SELECT pm.public_id, pm.pay_date, pm.amount, pm.kind, pm.note, pm.created_at, w.public_id AS worker_id, w.full_name "
                    "FROM brisk.worker_payments pm JOIN brisk.workers w ON w.id = pm.worker_id WHERE pm.is_archived = 0 "
                    "AND (?::date IS NULL OR pm.pay_date >= ?) AND (?::date IS NULL OR pm.pay_date <= ?) AND (?::text IS NULL OR w.public_id = ?) "
                    "ORDER BY pm.pay_date DESC, pm.id DESC LIMIT 500", (date_from, date_from, date_to, date_to, worker_id, worker_id))


@router.post("/payments")
def add_payment(body: PaymentIn, user: ProjectWriter) -> dict:
    """Record an advance, wage or bonus."""
    worker = worker_row(body.worker_id)
    public_id = db.scalar("INSERT INTO brisk.worker_payments (worker_id, pay_date, amount, kind, note, created_by) VALUES (?,?,?,?,?,?) RETURNING public_id",
                          (worker["id"], body.pay_date, body.amount, body.kind, body.note, user.id))
    audit.log_action("worker_payment", user_id=user.id, entity="worker", entity_id=body.worker_id, detail={"kind": body.kind, "amount": body.amount})
    return {"public_id": public_id, "worker_id": body.worker_id, "full_name": worker["full_name"], "pay_date": body.pay_date.isoformat(),
            "amount": body.amount, "kind": body.kind, "note": body.note}


@router.delete("/payments/{payment_id}")
def archive_payment(payment_id: str, user: ProjectWriter) -> dict:
    """Undo a payment entered by mistake (archived, not deleted)."""
    if not db.execute("UPDATE brisk.worker_payments SET is_archived = 1 WHERE public_id = ? AND is_archived = 0", (payment_id,)):
        raise NotFound("Payment")
    audit.log_action("worker_payment_archived", user_id=user.id, entity="payment", entity_id=payment_id)
    return {"archived": True}


# ---------------------------------------------------------------- wage sheet
def period(date_from: dt.date | None, date_to: dt.date | None) -> tuple[dt.date, dt.date]:
    """The requested period, or the current wage week (ending on the pay-day setting)."""
    if date_from and date_to:
        if date_to < date_from:
            raise BadRequest("The end date is before the start date")
        return date_from, date_to
    return labour.wage_week(date_from or date_to or today(), str(catalog.load_context().setting("labour.pay_day", "Saturday")))


def sheet(date_from: dt.date, date_to: dt.date, conn=None) -> dict:
    """Wage sheet rows and totals for a period."""
    workers = db.query("SELECT id, public_id, full_name, role_code, daily_wage FROM brisk.workers WHERE is_archived = 0", conn=conn)
    attendance = db.query("SELECT worker_id, status_code, ot_hours, wage_amount FROM brisk.attendance WHERE work_date BETWEEN ? AND ?",
                          (date_from, date_to), conn)
    payments = db.query("SELECT worker_id, amount, kind FROM brisk.worker_payments WHERE is_archived = 0 AND pay_date BETWEEN ? AND ?",
                        (date_from, date_to), conn)
    return {"date_from": date_from.isoformat(), "date_to": date_to.isoformat(), **labour.wage_sheet(workers, attendance, payments)}


@router.get("/wages")
def wages(_: Reader, date_from: dt.date | None = None, date_to: dt.date | None = None) -> dict:
    """Wage sheet: days, overtime, earned, advances, paid and balance per worker (default: this wage week)."""
    return sheet(*period(date_from, date_to))


@router.post("/wages/settle")
def settle(body: SettleIn, user: ProjectWriter) -> dict:
    """Pay every worker's positive balance for the period as one 'wage' payment each."""
    date_from, date_to = period(body.date_from, body.date_to)
    pay_date = body.pay_date or date_to
    with db.connection() as conn:
        rows = sheet(date_from, date_to, conn)["rows"]
        paid = [row for row in rows if row["balance"] > 0 and (body.worker_ids is None or row["worker_id"] in body.worker_ids)]
        for row in paid:
            db.execute("INSERT INTO brisk.worker_payments (worker_id, pay_date, amount, kind, note, created_by) "
                       "SELECT id, ?, ?, 'wage', ?, ? FROM brisk.workers WHERE public_id = ?",
                       (pay_date, row["balance"], f"Wages {date_from.isoformat()} to {date_to.isoformat()}", user.id, row["worker_id"]), conn)
        audit.log_action("wages_settled", user_id=user.id, entity="wages", entity_id=date_to.isoformat(),
                         detail={"workers": len(paid), "amount": sum(row["balance"] for row in paid)}, conn=conn)
    return {"settled_workers": len(paid), "amount": round(sum(row["balance"] for row in paid), 2), **sheet(date_from, date_to)}
