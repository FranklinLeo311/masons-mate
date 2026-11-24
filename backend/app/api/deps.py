"""Shared FastAPI dependencies for the API routers.

Resolves the signed-in user from a bearer token and enforces role permissions.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core import db
from app.core.security import ROLE_PERMISSIONS, decode_token

_bearer = HTTPBearer(auto_error=False)


@dataclass
class CurrentUser:
    """The authenticated user making the request."""
    id: int
    email: str
    full_name: str
    role: str

    @property
    def permissions(self) -> set[str]:
        """Permissions granted by this user's role."""
        return ROLE_PERMISSIONS.get(self.role, set())


def current_user(creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> CurrentUser:
    """Decode the bearer access token and load the matching active user, or raise 401."""
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = decode_token(creds.credentials, "access")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired", headers={"WWW-Authenticate": "Bearer"})
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token", headers={"WWW-Authenticate": "Bearer"})
    row = db.query_one("SELECT id, email, full_name, role, is_active FROM brisk.users WHERE id = ?", (int(payload["sub"]),))
    if not row or not row["is_active"]:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User disabled")
    return CurrentUser(id=row["id"], email=row["email"], full_name=row["full_name"], role=row["role"])


def require(permission: str):
    """Build a dependency that returns the current user only if they hold `permission` (else 403)."""
    def checker(user: Annotated[CurrentUser, Depends(current_user)]) -> CurrentUser:
        """Reject the request when the user's role lacks the required permission."""
        if permission not in user.permissions:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Missing permission: {permission}")
        return user
    return checker


User = Annotated[CurrentUser, Depends(current_user)]
Reader = Annotated[CurrentUser, Depends(require("projects:read"))]
ProjectWriter = Annotated[CurrentUser, Depends(require("projects:write"))]
EstimateWriter = Annotated[CurrentUser, Depends(require("estimates:write"))]
DesignWriter = Annotated[CurrentUser, Depends(require("designs:write"))]
CatalogWriter = Annotated[CurrentUser, Depends(require("catalog:write"))]
SettingsWriter = Annotated[CurrentUser, Depends(require("settings:write"))]
UsersWriter = Annotated[CurrentUser, Depends(require("users:write"))]
