import asyncio
from unittest.mock import patch

from fastapi.responses import JSONResponse

from app.api.v1.health import readiness_check


def test_database_failure_is_reported_as_not_ready():
    with patch("app.api.v1.health.engine.connect", side_effect=RuntimeError("database unavailable")):
        response = asyncio.run(readiness_check())

    assert isinstance(response, JSONResponse)
    assert response.status_code == 503
    assert response.body.find(b'"not_ready"') >= 0
    assert response.body.find(b'"unavailable"') >= 0
