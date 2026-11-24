"""Text helpers shared by routers and services: e-mail normalisation and short codes made from names."""
from __future__ import annotations

import re


def normalize_email(email: str) -> str:
    """Canonical form of an e-mail address as stored in brisk.users (trimmed, lowercase)."""
    return email.strip().lower()


def slug(text: str, max_length: int = 50) -> str:
    """Lower-case code made of letters, digits and dashes ('My Brick 9 x 3' -> 'my-brick-9-x-3')."""
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:max_length] or "item"
