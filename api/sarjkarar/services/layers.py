"""The process-wide layer provider (PostGIS by default, demo seed decoding as a DB-free fallback)."""
from __future__ import annotations

import threading

from ..settings import settings

_lock = threading.Lock()
_prov = None


def provider():
    global _prov
    with _lock:
        if _prov is None:
            if settings.layer_source == "demo":
                from ..data.ankdata import decode, load_ank_data
                from ..data.provider_ank import AnkProvider
                _prov = AnkProvider(decode(load_ank_data(settings.reference_html)))
            else:
                from ..data.provider_db import DbProvider
                from ..db import engine
                _prov = DbProvider(engine())
        return _prov


def reset() -> None:
    """Drop the cached layers (after an admin refresh)."""
    global _prov
    with _lock:
        _prov = None
    from . import grids
    grids.clear()
