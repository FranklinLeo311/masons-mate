"""Shared SQL fragments (constants only - never built from user input) and the paging clause.

PROJECT_ROW_SELECT: job grid columns with design/estimate counts (alias p = brisk.projects).
ESTIMATE_ROW_SELECT / ESTIMATE_ROW_FROM: estimate grid columns with the job name (alias e = brisk.estimates).
"""
from __future__ import annotations

PROJECT_ROW_SELECT = """
    p.public_id, p.name, p.client_name, p.site_address, p.status_code, p.start_date, p.updated_at,
    (SELECT COUNT(*) FROM brisk.home_designs d WHERE d.project_id = p.id AND d.is_archived = 0) AS design_count,
    (SELECT COUNT(*) FROM brisk.estimates e WHERE e.project_id = p.id AND e.is_archived = 0) AS estimate_count,
    (SELECT COALESCE(SUM(e.total_amount), 0) FROM brisk.estimates e WHERE e.project_id = p.id AND e.is_archived = 0) AS estimate_total"""

ESTIMATE_ROW_SELECT = """
    e.public_id, e.estimate_number, e.title, e.client_name, p.public_id AS project_id, p.name AS project_name,
    e.estimate_date, e.status_code, e.total_amount, e.currency, e.updated_at"""

ESTIMATE_ROW_FROM = "FROM brisk.estimates e LEFT JOIN brisk.projects p ON p.id = e.project_id"


def page_clause(page: int, page_size: int) -> str:
    """OFFSET/FETCH clause for a 1-based page (both values are validated ints, never user text)."""
    return f"OFFSET {(int(page) - 1) * int(page_size)} ROWS FETCH NEXT {int(page_size)} ROWS ONLY"
