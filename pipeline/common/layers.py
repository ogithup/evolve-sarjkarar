"""Helpers for loading one real source next to the seed: layer metadata and district lookup."""
from __future__ import annotations

import json

import numpy as np

from sarjkarar.core.geom import in_rings
from sarjkarar.data.provider_db import _rings


def get_meta(conn) -> dict:
    row = conn.execute("SELECT meta FROM raster_grid WHERE name='meta'").fetchone()
    return dict(row[0]) if row else {}


def set_meta(conn, dates: dict | None = None, counts: dict | None = None, **extra) -> None:
    """Update the layer metadata row (raster_grid 'meta'): dates and counts are merged, other keys replaced."""
    m = get_meta(conn)
    m["dates"] = {**m.get("dates", {}), **(dates or {})}
    m["counts"] = {**m.get("counts", {}), **(counts or {})}
    m.update(extra)
    conn.execute("INSERT INTO raster_grid (name, meta, data) VALUES ('meta', %s, %s) "
                 "ON CONFLICT (name) DO UPDATE SET meta = EXCLUDED.meta", (json.dumps(m, ensure_ascii=False), b""))


class Districts:
    """District outlines from the database, with a point lookup (even-odd rule, like the core)."""

    def __init__(self, conn):
        rows = conn.execute("SELECT id, idx, name, ST_AsGeoJSON(geom, 15) FROM district ORDER BY idx").fetchall()
        if not rows:
            raise SystemExit("district table is empty: run the seed first (make seed)")
        self.items = []
        for did, idx, name, gj in rows:
            rings = _rings(gj)
            a = np.vstack(rings)
            self.items.append((did, idx, name, rings, (*a.min(axis=0), *a.max(axis=0))))

    def find(self, lon: float, lat: float) -> int | None:
        """Database id of the district that holds the point, None outside the province."""
        for did, _, _, rings, b in self.items:
            if b[0] <= lon <= b[2] and b[1] <= lat <= b[3] and in_rings(lon, lat, rings):
                return did
        return None

    def ids_by_name(self) -> dict[str, int]:
        return {tr_lower(name): did for did, _, name, _, _ in self.items}

    @property
    def box(self) -> tuple[float, float, float, float]:
        b = np.array([x[4] for x in self.items])
        return (*b[:, :2].min(axis=0), *b[:, 2:].max(axis=0))


def set_stats(conn, values: dict[int, dict]) -> None:
    """Merge per-district numbers (shown on the district screen) into district.stats."""
    for did, v in values.items():
        conn.execute("UPDATE district SET stats = coalesce(stats, '{}'::jsonb) || %s::jsonb WHERE id=%s",
                     (json.dumps(v, ensure_ascii=False), did))


def tr_lower(s: str) -> str:
    """Lower case with Turkish i/ı; circumflex letters folded, so 'KÂZIM' and 'Kazım' match."""
    s = (s or "").replace("İ", "i").replace("I", "ı").lower()
    return s.replace("â", "a").replace("î", "i").replace("û", "u").strip()


def tr_title(s: str) -> str:
    """'TURGUT ÖZAL' -> 'Turgut Özal', 'ILICA' -> 'Ilıca'."""
    low = lambda w: w.replace("I", "ı").replace("İ", "i").lower()
    return " ".join(w[:1] + low(w[1:]) for w in (s or "").split())
