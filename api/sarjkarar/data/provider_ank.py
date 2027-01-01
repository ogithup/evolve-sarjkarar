"""LayerProvider backed by the decoded demo data (no database). Used by tests and as a fallback."""
from __future__ import annotations

import math

import numpy as np

from .ankdata import AnkData


def _bb(rings) -> tuple[float, float, float, float]:
    a = np.vstack(rings)
    return float(a[:, 0].min()), float(a[:, 1].min()), float(a[:, 0].max()), float(a[:, 1].max())


def _hit(bb, q) -> bool:
    return not (bb[2] < q[0] or bb[0] > q[2] or bb[3] < q[1] or bb[1] > q[3])


def _inb(lon, lat, q) -> bool:
    return q[0] <= lon <= q[2] and q[1] <= lat <= q[3]


class AnkProvider:
    def __init__(self, ank: AnkData):
        self.a = ank
        self._road_bb = [_bb([r["pts"]]) for r in ank.roads]
        self._mask_bb = [_bb(m["rings"]) for m in ank.masks]
        self._mah_bb = [_bb(m["rings"]) for m in ank.mah]
        self._mahs_bb = [_bb(m["rings"]) for m in ank.mahs]
        pg = ank.meta["pop_grid"]
        self.pg = pg
        # CSR rows for the population raster, like the demo's popRow
        self._prow = np.zeros(pg["nr"] + 1, np.int64)
        np.add.at(self._prow, ank.pop_rows + 1, 1)
        self._prow = np.cumsum(self._prow)

    # --- interface -------------------------------------------------------
    def district_names(self) -> list[str]:
        return [d["name"] for d in self.a.districts]

    def district(self, di: int) -> dict:
        d = dict(self.a.districts[di])
        d["rings"] = self.a.dist_rings[di]
        return d

    def roads(self, q):
        return [(r["cls"], r["acc"], r["pts"]) for r, bb in zip(self.a.roads, self._road_bb) if _hit(bb, q)]

    def road_lanes(self, q) -> list[int]:
        """Lane count of each road `roads(q)` returns, in the same order (0 = not labelled)."""
        return [int(r.get("lanes") or 0) for r, bb in zip(self.a.roads, self._road_bb) if _hit(bb, q)]

    def masks(self, q):
        return [(m["kind"], m["rings"]) for m, bb in zip(self.a.masks, self._mask_bb) if _hit(bb, q)]

    def neighbourhoods(self, di, q, src="seffaf"):
        use_s = src == "seffaf" and len(self.a.mahs) > 0
        L, B = (self.a.mahs, self._mahs_bb) if use_s else (self.a.mah, self._mah_bb)
        return [m for m, bb in zip(L, B) if m["d"] == di and _hit(bb, q)]

    def places(self, di, q):
        return [p for p in self.a.places if p["d"] == di and p["type"] >= 1 and _inb(p["lon"], p["lat"], q)]

    def poi(self, q):
        P = self.a.poi
        lo = np.searchsorted(P[:, 1], q[1], side="left")
        hi = np.searchsorted(P[:, 1], q[3], side="right")
        s = P[lo:hi]
        return s[(s[:, 0] >= q[0]) & (s[:, 0] <= q[2])]

    def trafo(self, q):
        T = self.a.trafo
        return T[(T[:, 0] >= q[0]) & (T[:, 0] <= q[2]) & (T[:, 1] >= q[1]) & (T[:, 1] <= q[3])]

    def sites(self, q):
        return [s for s in self.a.sites if _inb(s["lon"], s["lat"], q)]

    def ocm(self, q):
        O = self.a.ocm
        return O[(O[:, 0] >= q[0]) & (O[:, 0] <= q[2]) & (O[:, 1] >= q[1]) & (O[:, 1] <= q[3])]

    def pop_pixels(self, bp):
        pg = self.pg
        r0 = max(0, math.floor((pg["y0"] - bp[3]) / pg["sy"]))
        r1 = min(pg["nr"] - 1, math.floor((pg["y0"] - bp[1]) / pg["sy"]))
        c0 = math.floor((bp[0] - pg["x0"]) / pg["sx"])
        c1 = math.floor((bp[2] - pg["x0"]) / pg["sx"])
        s, e = self._prow[r0], self._prow[r1 + 1]
        rows, cols, vals = self.a.pop_rows[s:e], self.a.pop_cols[s:e], self.a.pop_vals[s:e]
        k = (cols >= c0) & (cols <= c1)
        rows, cols, vals = rows[k], cols[k], vals[k]
        return {"lon": pg["x0"] + (cols + 0.5) * pg["sx"], "lat": pg["y0"] - (rows + 0.5) * pg["sy"],
                "val": vals, "sx": pg["sx"], "sy": pg["sy"]}

    def has_slope(self) -> bool:
        return self.a.slope is not None

    def slope_at(self, lon, lat):
        sl = self.a.slope
        lon = np.asarray(lon); lat = np.asarray(lat)
        c = np.floor((lon - sl["x0"]) / sl["sx"]).astype(np.int64)
        r = np.floor((sl["y0"] - lat) / sl["sy"]).astype(np.int64)
        ok = (c >= 0) & (r >= 0) & (c < sl["nc"]) & (r < sl["nr"])
        out = np.zeros(len(lon), bool)
        out[ok] = sl["bits"][r[ok] * sl["nc"] + c[ok]] == 1
        return out

    def windows(self, di):
        return self.a.districts[di]["win"]
