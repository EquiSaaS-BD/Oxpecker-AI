from __future__ import annotations

"""
Oxpecker AI - Health Check API
"""

import asyncio
from datetime import datetime, timezone
from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.database import engine

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health_check():
    """Health check endpoint."""
    return {
        "status": "healthy",
        "service": "Oxpecker AI Backend",
        "version": "1.0.0",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/ready")
async def readiness_check():
    """Readiness check for routing traffic only when the configured database responds."""
    try:
        def check_database() -> None:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))

        await asyncio.to_thread(check_database)
        return {
            "status": "ready",
            "service": "Oxpecker AI Backend",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "services": {"database": "connected"},
        }
    except Exception:
        return JSONResponse(
            status_code=503,
            content={
                "status": "not_ready",
                "service": "Oxpecker AI Backend",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "services": {"database": "unavailable"},
            },
        )
