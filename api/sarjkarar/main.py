"""FastAPI app: uvicorn sarjkarar.main:app"""
from __future__ import annotations

import json

import numpy as np
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .routers import advise, areas, auth, decision, field, plans, sprint, yersec
from .settings import attribution_line, licences, settings


def _np(o):
    if isinstance(o, np.generic):
        return o.item()
    if isinstance(o, np.ndarray):
        return o.tolist()
    raise TypeError(type(o))


class NumpyJSON(JSONResponse):
    def render(self, content) -> bytes:
        return json.dumps(content, ensure_ascii=False, default=_np, allow_nan=False).encode("utf-8")


app = FastAPI(default_response_class=NumpyJSON, title="ŞarjKarar API", version="0.1.0",
              description="EV fast-charging site selection decision support (EVolve, GP1). " + attribution_line())
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])
for m in (auth, sprint, advise, areas, decision, plans, yersec, field):   # sprint first: /layers/parking_sites before /layers/{name}
    app.include_router(m.r)


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/licences")
def get_licences():
    return {"sources": licences(), "line": attribution_line(),
            "short": " · ".join(v["attribution"] for k, v in licences().items() if k in ("osm", "epdk", "worldpop", "ocm", "seffaf", "kgm"))
            + " · Copernicus DEM · " + licences()["openfreemap"]["attribution"] + " · Esri"}
