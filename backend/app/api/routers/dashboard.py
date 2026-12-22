"""Dashboard figures: active jobs, open and accepted estimate value, design count, pipeline by job status and recent work."""
from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import Reader
from app.common.sql import ESTIMATE_ROW_FROM, ESTIMATE_ROW_SELECT, PROJECT_ROW_SELECT
from app.common.clock import site_today
from app.core import db
from app.services import catalog

router = APIRouter(tags=["dashboard"])

CLOSED_PROJECT_STATUSES = ("completed", "lost")
OPEN_ESTIMATE_STATUSES = ("draft", "sent")


@router.get("/dashboard")
def dashboard(_: Reader) -> dict:
    """All dashboard numbers in one round trip."""
    today = site_today(str(catalog.load_context().setting("region.timezone", "Asia/Kolkata")))
    with db.connection() as conn:
        counts = db.query_one(
            "SELECT "
            "(SELECT COUNT(*) FROM brisk.projects WHERE is_archived = 0 AND status_code NOT IN (?, ?)) AS active_projects, "
            "(SELECT COUNT(*) FROM brisk.estimates WHERE is_archived = 0 AND status_code IN (?, ?)) AS open_estimates, "
            "(SELECT COALESCE(SUM(total_amount), 0) FROM brisk.estimates WHERE is_archived = 0 AND status_code IN (?, ?)) AS open_estimate_value, "
            "(SELECT COALESCE(SUM(total_amount), 0) FROM brisk.estimates WHERE is_archived = 0 AND status_code = 'accepted') AS accepted_value, "
            "(SELECT COUNT(*) FROM brisk.home_designs WHERE is_archived = 0) AS design_count, "
            "(SELECT COUNT(*) FROM brisk.unit_types WHERE is_active = 1) AS unit_type_count, "
            "(SELECT COUNT(*) FROM brisk.workers WHERE is_archived = 0 AND is_active = 1) AS worker_count, "
            "(SELECT COUNT(*) FROM brisk.attendance a JOIN brisk.workers w ON w.id = a.worker_id AND w.is_archived = 0 "
            "WHERE a.work_date = ? AND a.status_code <> 'absent') AS on_site_today, "
            "(SELECT COALESCE(SUM(a.wage_amount), 0) FROM brisk.attendance a JOIN brisk.workers w ON w.id = a.worker_id AND w.is_archived = 0 "
            "WHERE a.work_date = ?) AS wages_today",
            (*CLOSED_PROJECT_STATUSES, *OPEN_ESTIMATE_STATUSES, *OPEN_ESTIMATE_STATUSES, today, today), conn)
        pipeline = db.query(
            "SELECT l.code AS status_code, l.name, l.color, COUNT(p.id) AS count, COALESCE(SUM(job_totals.total), 0) AS value "
            "FROM brisk.lookups l LEFT JOIN brisk.projects p ON p.status_code = l.code AND p.is_archived = 0 "
            "LEFT JOIN (SELECT project_id, SUM(total_amount) AS total FROM brisk.estimates WHERE is_archived = 0 GROUP BY project_id) job_totals "
            "ON job_totals.project_id = p.id "
            "WHERE l.lookup_type = 'project_status' AND l.is_active = 1 GROUP BY l.code, l.name, l.color, l.sort_order ORDER BY l.sort_order", conn=conn)
        recent_projects = db.query(f"SELECT {PROJECT_ROW_SELECT} FROM brisk.projects p WHERE p.is_archived = 0 ORDER BY p.updated_at DESC LIMIT 6", conn=conn)
        recent_estimates = db.query(f"SELECT {ESTIMATE_ROW_SELECT} {ESTIMATE_ROW_FROM} WHERE e.is_archived = 0 ORDER BY e.updated_at DESC LIMIT 6", conn=conn)
    return {**counts, "pipeline": pipeline, "recent_projects": recent_projects, "recent_estimates": recent_estimates}
