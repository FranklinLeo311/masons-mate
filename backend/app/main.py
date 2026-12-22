"""FastAPI application entry point.

Creates the `app`, wires up middleware (gzip, CORS, Server-Timing), every API router under /api and `/api/health`.
"""
from __future__ import annotations

import logging
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.api.routers import auth, calc, catalog, dashboard, designs, estimates, labour, meta, projects
from app.core.config import get_settings
from app.core.logging import setup_logging

setup_logging()
log = logging.getLogger("app")

settings = get_settings()
app = FastAPI(title=settings.app_name, version="1.0.0", docs_url=f"{settings.api_prefix}/docs", openapi_url=f"{settings.api_prefix}/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def timing(request: Request, call_next):
    """Add a Server-Timing header with how long the app took to handle the request."""
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - started) * 1000:.1f}"
    return response


for api_router in (auth.router, auth.users, meta.router, catalog.router, calc.router, projects.router, designs.router,
                   estimates.router, dashboard.router, labour.router):
    app.include_router(api_router, prefix=settings.api_prefix)


@app.get(f"{settings.api_prefix}/health", tags=["health"])
def health() -> dict:
    """Check the database is reachable."""
    from app.core import db
    db.scalar("SELECT 1")
    return {"status": "ok", "database": "ok"}
