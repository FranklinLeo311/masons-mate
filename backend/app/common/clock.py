"""Time helpers: the current UTC time, today's date on site (region.timezone setting) and elapsed milliseconds."""
from __future__ import annotations

import datetime as dt
import time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def utc_now() -> dt.datetime:
    """Current time as a timezone-aware UTC datetime."""
    return dt.datetime.now(dt.timezone.utc)


def elapsed_ms(started: float) -> int:
    """Whole milliseconds elapsed since `started` (a time.perf_counter() value)."""
    return int((time.perf_counter() - started) * 1000)


def site_today(timezone_name: str | None = "Asia/Kolkata") -> dt.date:
    """Today's date where the site is (servers run in UTC, which is still 'yesterday' before 5:30 am in India)."""
    try:
        return dt.datetime.now(ZoneInfo(timezone_name or "UTC")).date()
    except (ZoneInfoNotFoundError, ValueError):
        return utc_now().date()
