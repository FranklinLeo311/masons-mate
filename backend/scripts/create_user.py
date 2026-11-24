"""Create (or reset) a Mason's Mate user from the command line.

Usage:  .venv\\Scripts\\python scripts\\create_user.py <email> "<full name>" <role> <password>
Roles:  admin | estimator | viewer
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.common.text import normalize_email  # noqa: E402
from app.core import db  # noqa: E402
from app.core.security import ROLE_PERMISSIONS, hash_password  # noqa: E402


def main(arguments: list[str]) -> None:
    """Insert the user, or update name/role/password when the e-mail already exists."""
    if len(arguments) < 4:
        raise SystemExit(__doc__)
    email, full_name, role, password = normalize_email(arguments[0]), arguments[1], arguments[2], arguments[3]
    if role not in ROLE_PERMISSIONS:
        raise SystemExit(f"Unknown role '{role}'. Roles: {', '.join(ROLE_PERMISSIONS)}")
    if len(password) < 8:
        raise SystemExit("Password must be at least 8 characters")
    if db.scalar("SELECT 1 FROM brisk.users WHERE email = ?", (email,)):
        db.execute("UPDATE brisk.users SET full_name = ?, role = ?, password_hash = ?, is_active = 1 WHERE email = ?",
                   (full_name, role, hash_password(password), email))
        print(f"Updated {email} ({role})")
    else:
        db.execute("INSERT INTO brisk.users (email, full_name, password_hash, role) VALUES (?,?,?,?)",
                   (email, full_name, hash_password(password), role))
        print(f"Created {email} ({role})")


if __name__ == "__main__":
    main(sys.argv[1:])
