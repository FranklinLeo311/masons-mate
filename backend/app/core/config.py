"""Static configuration (environment / .env).

Only deployment concerns live here: connection strings, secrets, ports. Everything a business user may want
to change (prices, waste %, productivity, densities, estimate defaults...) is in brisk.app_settings / brisk.materials
and is edited on the Settings and Bricks & Prices screens.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Deployment settings read from environment variables / backend/.env."""
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Mason's Mate"
    environment: str = "local"
    api_prefix: str = "/api"
    cors_origins: list[str] = ["http://localhost:5175", "http://127.0.0.1:5175"]

    # Database: PostgreSQL connection URL (schema brisk), e.g. postgresql://user:pass@host/db?sslmode=require
    database_url: str = ""

    # JWT
    jwt_secret: str = Field(default="change-me", min_length=8)
    jwt_algorithm: str = "HS256"
    jwt_access_minutes: int = 120
    jwt_refresh_days: int = 14
    jwt_issuer: str = "masons-mate"

    # How long catalog/settings used by the calculators are cached in memory (seconds)
    catalog_cache_seconds: int = 30


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide Settings instance (loaded once, then cached)."""
    return Settings()
