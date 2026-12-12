"""Shared fixture for the DB-backed API tests (skips when PostGIS is not reachable or not seeded)."""
import os

import pytest


@pytest.fixture(scope="module")
def client():
    os.environ.setdefault("JOBS_INLINE", "1")
    from sqlalchemy import text

    from sarjkarar.db import engine
    try:
        with engine().connect() as c:
            if not c.execute(text("select count(*) from district")).scalar():
                pytest.skip("database not seeded (make seed)")
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"database not reachable: {e.__class__.__name__}")
    from fastapi.testclient import TestClient

    from sarjkarar.main import app
    return TestClient(app)
