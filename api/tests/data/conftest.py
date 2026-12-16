"""Data tests: transforms run everywhere; tests on loaded layers skip when PostGIS is missing or not seeded."""
import sys

import pytest

from tests.api.conftest import client  # noqa: F401
from tests.conftest import ROOT

if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


@pytest.fixture(scope="module")
def conn(client):  # noqa: F811
    from pipeline.common import db
    with db.connect() as c:
        yield c


def loaded(conn, source: str) -> bool:
    return bool(conn.execute("SELECT count(*) FROM source_run WHERE source=%s", (source,)).fetchone()[0])
