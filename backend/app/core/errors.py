"""Small HTTPException subclasses for the common API error responses.

Raise these from routers/services instead of building HTTPException by hand.
"""
from __future__ import annotations

from fastapi import HTTPException, status


class NotFound(HTTPException):
    """404 - "<what> not found"."""
    def __init__(self, what: str = "Resource"):
        """Build the 404 with a message naming the missing thing."""
        super().__init__(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found")


class BadRequest(HTTPException):
    """400 - invalid input."""
    def __init__(self, detail: str):
        """Build the 400 with the given message."""
        super().__init__(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


class Conflict(HTTPException):
    """409 - the request clashes with the current state."""
    def __init__(self, detail: str):
        """Build the 409 with the given message."""
        super().__init__(status_code=status.HTTP_409_CONFLICT, detail=detail)
