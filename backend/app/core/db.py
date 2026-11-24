"""Thin data-access helpers over psycopg 3 (PostgreSQL, schema brisk).

Queries are written with `?` placeholders and always use parameters - never string formatting of user input.
`_sql` turns them into psycopg's `%s` style (and doubles literal `%`), and turns `LIKE` into the case-insensitive
`ILIKE` so searches behave the same as before. Flag columns (is_*) are SMALLINT 0/1 in the database and come back
as true/false.
"""
from __future__ import annotations

import contextlib
import datetime as dt
import decimal
import re
import uuid
from collections.abc import Iterator, Sequence
from typing import Any

import psycopg

from app.core.config import get_settings

_LIKE = re.compile(r"\bLIKE\b")


def _sql(sql: str) -> str:
    """`?` placeholders -> `%s`, literal `%` -> `%%`, LIKE -> ILIKE."""
    return _LIKE.sub("ILIKE", sql.replace("%", "%%").replace("?", "%s"))


def _params(params: Sequence[Any]) -> list[Any]:
    """bool -> 0/1 for the SMALLINT flag columns."""
    return [int(value) if isinstance(value, bool) else value for value in params]


def _connect() -> psycopg.Connection:
    """Open a connection with explicit transactions (works through poolers such as Neon/pgBouncer)."""
    return psycopg.connect(get_settings().database_url, autocommit=False, connect_timeout=15,
                           prepare_threshold=None)


@contextlib.contextmanager
def connection() -> Iterator[psycopg.Connection]:
    """Unit of work: commits on success, rolls back on error."""
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _convert(column: str, value: Any) -> Any:
    """Turn a DB value into something JSON-friendly (Decimal->float, datetime->UTC ISO string, UUID->str, is_* -> bool)."""
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(value, dt.datetime):
        return value.replace(tzinfo=dt.timezone.utc).isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    if column.startswith("is_") and isinstance(value, int):
        return bool(value)
    return value


def rows_to_dicts(cursor: psycopg.Cursor) -> list[dict[str, Any]]:
    """Fetch all rows from `cursor` as a list of column-name -> value dicts."""
    if cursor.description is None:
        return []
    column_names = [column.name for column in cursor.description]
    return [{column: _convert(column, value) for column, value in zip(column_names, row)} for row in cursor.fetchall()]


def _run(sql: str, params: Sequence[Any], conn: psycopg.Connection | None, handle):
    """Execute on `conn` if given, else on a fresh unit of work, and return handle(cursor)."""
    if conn is not None:
        cursor = conn.cursor()
        cursor.execute(_sql(sql), _params(params))
        return handle(cursor)
    with connection() as new_conn:
        cursor = new_conn.cursor()
        cursor.execute(_sql(sql), _params(params))
        return handle(cursor)


def query(sql: str, params: Sequence[Any] = (), conn: psycopg.Connection | None = None) -> list[dict[str, Any]]:
    """Run a SELECT (or INSERT ... RETURNING) and return all rows as dicts."""
    return _run(sql, params, conn, rows_to_dicts)


def query_one(sql: str, params: Sequence[Any] = (), conn: psycopg.Connection | None = None) -> dict[str, Any] | None:
    """Run a SELECT and return the first row as a dict, or None."""
    rows = query(sql, params, conn)
    return rows[0] if rows else None


def scalar(sql: str, params: Sequence[Any] = (), conn: psycopg.Connection | None = None) -> Any:
    """Run a SELECT and return the first column of the first row, or None."""
    row = query_one(sql, params, conn)
    return next(iter(row.values())) if row else None


def execute(sql: str, params: Sequence[Any] = (), conn: psycopg.Connection | None = None) -> int:
    """Run a write statement; returns affected row count."""
    return _run(sql, params, conn, lambda cursor: cursor.rowcount)


def insert(sql: str, params: Sequence[Any] = (), conn: psycopg.Connection | None = None) -> int:
    """Run an INSERT that ends with `RETURNING id` and return the new id."""
    return _run(sql, params, conn, lambda cursor: int(cursor.fetchone()[0]))


def executemany(sql: str, rows: Sequence[Sequence[Any]], conn: psycopg.Connection) -> None:
    """Run one parameterised statement for many rows."""
    if not rows:
        return
    conn.cursor().executemany(_sql(sql), [_params(row) for row in rows])
