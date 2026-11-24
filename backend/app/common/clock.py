"""Time helpers: the current UTC time and elapsed milliseconds since a perf_counter start."""
from __future__ import annotations

import datetime as dt
import time


def utc_now() -> dt.datetime:
    """Current time as a timezone-aware UTC datetime."""
    return dt.datetime.now(dt.timezone.utc)


def elapsed_ms(started: float) -> int:
    """Whole milliseconds elapsed since `started` (a time.perf_counter() value)."""
    return int((time.perf_counter() - started) * 1000)
