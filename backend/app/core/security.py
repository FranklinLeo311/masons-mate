"""JWT access/refresh tokens and password hashing.

Also holds the role -> permission map that the API dependencies use and that the UI receives with the user.
"""
from __future__ import annotations

import datetime as dt
import uuid
from typing import Any, Literal

import bcrypt
import jwt

from app.common.clock import utc_now
from app.core.config import get_settings

TokenType = Literal["access", "refresh"]

ALL_PERMISSIONS = {"projects:read", "projects:write", "estimates:write", "designs:write", "catalog:write", "settings:write", "users:write"}

# Role -> permissions. Kept in one place so the UI can mirror it (GET /auth/me).
ROLE_PERMISSIONS: dict[str, set[str]] = {
    "admin":     set(ALL_PERMISSIONS),
    "estimator": ALL_PERMISSIONS - {"settings:write", "users:write"},
    "viewer":    {"projects:read"},
}


def hash_password(password: str) -> str:
    """Hash a plain password with bcrypt (12 rounds)."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("ascii")


def verify_password(password: str, password_hash: str) -> bool:
    """Check a plain password against a stored bcrypt hash; False for a malformed hash."""
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("ascii"))
    except ValueError:
        return False


def create_token(user_id: int, role: str, token_type: TokenType, extra: dict[str, Any] | None = None) -> str:
    """Sign a JWT of the given type for a user; each token type has its own lifetime."""
    settings = get_settings()
    now = utc_now()
    lifetimes = {"access": dt.timedelta(minutes=settings.jwt_access_minutes), "refresh": dt.timedelta(days=settings.jwt_refresh_days)}
    payload = {"sub": str(user_id), "role": role, "typ": token_type, "iss": settings.jwt_issuer,
               "iat": now, "exp": now + lifetimes[token_type], "jti": uuid.uuid4().hex, **(extra or {})}
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str, expected_type: TokenType) -> dict[str, Any]:
    """Verify a JWT (signature, issuer, expiry) and check it is of `expected_type`; raises jwt errors."""
    settings = get_settings()
    payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm], issuer=settings.jwt_issuer,
                         options={"require": ["exp", "sub", "typ"]})
    if payload.get("typ") != expected_type:
        raise jwt.InvalidTokenError("wrong token type")
    return payload
