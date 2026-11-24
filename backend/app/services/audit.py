"""Audit trail: one row in brisk.audit_log per user action (logins, saves, archives, catalog and price changes).

Writes are best effort when no connection is passed (a failure is only logged), but inside a caller's
transaction a failure is raised so the whole unit rolls back.
"""
from __future__ import annotations

import json
import logging
from typing import Any

from app.core import db

log = logging.getLogger(__name__)


def log_action(action: str, *, user_id: int | None = None, entity: str | None = None, entity_id: str | int | None = None,
               detail: dict[str, Any] | None = None, conn=None) -> None:
    """Record an action (with optional JSON detail) in the audit log."""
    try:
        db.execute("INSERT INTO brisk.audit_log(user_id, action, entity, entity_id, detail_json) VALUES (?,?,?,?,?)",
                   (user_id, action, entity, None if entity_id is None else str(entity_id),
                    json.dumps(detail, default=str) if detail else None), conn)
    except Exception:
        if conn is not None:
            raise
        log.exception("audit log write failed")
