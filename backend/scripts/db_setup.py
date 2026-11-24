"""Create or upgrade the Mason's Mate database: runs every backend/sql/setup/*.sql file in name order.

Every file is idempotent (CREATE ... IF NOT EXISTS, INSERT ... WHERE NOT EXISTS), so this is safe to run on a new, empty
database and again on the live one after adding a file. Each file runs in its own transaction.

Usage:  .venv\\Scripts\\python scripts\\db_setup.py            (uses DATABASE_URL from the environment / backend/.env)
        .venv\\Scripts\\python scripts\\db_setup.py --list     (only show the files that would run)

Adding a database change: create the next numbered file (03_<what>.sql, 04_...) and write it so it can run more than once.
"""
from __future__ import annotations

import sys
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402

SETUP_DIR = Path(__file__).resolve().parents[1] / "sql" / "setup"

COUNT_SQL = """
SELECT table_name,
       (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM brisk.' || table_name, false, true, '')))[1]::text::int
FROM information_schema.tables WHERE table_schema = 'brisk' ORDER BY table_name"""


def main(arguments: list[str]) -> None:
    """Run the setup files, then print each brisk table with its row count."""
    files = sorted(SETUP_DIR.glob("*.sql"))
    if "--list" in arguments:
        print("\n".join(file.name for file in files))
        return
    url = get_settings().database_url
    if not url:
        raise SystemExit("DATABASE_URL is not set (environment or backend/.env)")
    with psycopg.connect(url) as conn:
        for file in files:
            conn.execute(file.read_text(encoding="utf-8-sig"))
            conn.commit()
            print(f"ran {file.name}")
        for table, rows in conn.execute(COUNT_SQL).fetchall():
            print(f"  brisk.{table:<18} {rows}")


if __name__ == "__main__":
    main(sys.argv[1:])
