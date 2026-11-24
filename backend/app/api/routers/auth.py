"""Authentication and user administration.

`/auth/*` handles login, token refresh and "who am I"; the separate `users` router lets admins list, create
and update users.
"""
from __future__ import annotations

import jwt
from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import User, UsersWriter
from app.common.text import normalize_email
from app.core import db
from app.core.security import ROLE_PERMISSIONS, create_token, decode_token, hash_password, verify_password
from app.services import audit

router = APIRouter(prefix="/auth", tags=["auth"])
users = APIRouter(prefix="/users", tags=["users"])


class LoginIn(BaseModel):
    """Login request body."""
    email: str
    password: str


class RefreshIn(BaseModel):
    """Token refresh request body."""
    refresh_token: str


class UserIn(BaseModel):
    """Create/update user request body."""
    email: str
    full_name: str = Field(min_length=1, max_length=200)
    role: str = "estimator"
    password: str | None = Field(default=None, min_length=8)
    is_active: bool = True


def user_profile(user: dict) -> dict:
    """Public profile of a user row with the permissions of its role."""
    return {"id": user["id"], "email": user["email"], "full_name": user["full_name"], "role": user["role"],
            "permissions": sorted(ROLE_PERMISSIONS.get(user["role"], set()))}


def _tokens(user: dict) -> dict:
    """Login/refresh response: a fresh access + refresh token pair plus the user profile."""
    return {"access_token": create_token(user["id"], user["role"], "access"),
            "refresh_token": create_token(user["id"], user["role"], "refresh"),
            "token_type": "bearer", "user": user_profile(user)}


@router.post("/login")
def login(body: LoginIn) -> dict:
    """Check e-mail + password and return a token pair."""
    user = db.query_one("SELECT * FROM brisk.users WHERE email = ?", (normalize_email(body.email),))
    if not user or not user["is_active"] or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    db.execute("UPDATE brisk.users SET last_login_at = SYSUTCDATETIME() WHERE id = ?", (user["id"],))
    audit.log_action("login", user_id=user["id"])
    return _tokens(user)


@router.post("/refresh")
def refresh(body: RefreshIn) -> dict:
    """Exchange a valid refresh token for a new token pair."""
    try:
        payload = decode_token(body.refresh_token, "refresh")
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")
    user = db.query_one("SELECT * FROM brisk.users WHERE id = ? AND is_active = 1", (int(payload["sub"]),))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User disabled")
    return _tokens(user)


@router.get("/me")
def me(user: User) -> dict:
    """The signed-in user's profile and permissions."""
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "role": user.role, "permissions": sorted(user.permissions)}


def _check_role(body: UserIn) -> None:
    """Reject unknown roles."""
    if body.role not in ROLE_PERMISSIONS:
        raise HTTPException(400, f"Unknown role. Roles: {', '.join(ROLE_PERMISSIONS)}")


@users.get("")
def list_users(_: UsersWriter) -> list[dict]:
    """All users (admin screen)."""
    rows = db.query("SELECT id, email, full_name, role, is_active, last_login_at, created_at FROM brisk.users ORDER BY full_name")
    return [{**row, "permissions": sorted(ROLE_PERMISSIONS.get(row["role"], set()))} for row in rows]


@users.post("")
def create_user(body: UserIn, admin: UsersWriter) -> dict:
    """Create a user with a hashed password."""
    _check_role(body)
    if not body.password:
        raise HTTPException(400, "Password required (at least 8 characters)")
    if db.scalar("SELECT 1 FROM brisk.users WHERE email = ?", (normalize_email(body.email),)):
        raise HTTPException(409, "A user with this e-mail already exists")
    new_user_id = db.insert("INSERT INTO brisk.users(email, full_name, password_hash, role, is_active) VALUES (?,?,?,?,?) RETURNING id",
                            (normalize_email(body.email), body.full_name, hash_password(body.password), body.role, body.is_active))
    audit.log_action("user_created", user_id=admin.id, entity="user", entity_id=new_user_id, detail={"role": body.role})
    return {"id": new_user_id}


@users.put("/{user_id}")
def update_user(user_id: int, body: UserIn, admin: UsersWriter) -> dict:
    """Update a user's profile, role and active flag; reset the password when one is given."""
    _check_role(body)
    if user_id == admin.id and (not body.is_active or body.role != "admin"):
        raise HTTPException(400, "You cannot disable or demote your own account")
    db.execute("UPDATE brisk.users SET email = ?, full_name = ?, role = ?, is_active = ? WHERE id = ?",
               (normalize_email(body.email), body.full_name, body.role, body.is_active, user_id))
    if body.password:
        db.execute("UPDATE brisk.users SET password_hash = ? WHERE id = ?", (hash_password(body.password), user_id))
    audit.log_action("user_updated", user_id=admin.id, entity="user", entity_id=user_id)
    return {"ok": True}
