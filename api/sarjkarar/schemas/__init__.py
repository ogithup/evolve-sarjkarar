"""Pydantic v2 request/response models (PDF section 6 contracts)."""
from __future__ import annotations

from pydantic import BaseModel, Field, field_validator

LonLat = list[float]


class LoginIn(BaseModel):
    pseudonym: str = Field(min_length=2, max_length=40, pattern=r"^[\w.\-]+$")
    role: str
    consent_read: bool
    consent_store: bool = False


class GridIn(BaseModel):
    district_id: int
    center: LonLat | None = None
    window_rank: int = 0
    cell_m: int = 100
    neighbourhood_src: str = "seffaf"
    frame: str | None = None
    missing: list[str] = []

    @field_validator("cell_m")
    @classmethod
    def _cell(cls, v):
        if v not in (50, 100, 250):
            raise ValueError("cell_m must be 50, 100 or 250")
        return v


class Weights(BaseModel):
    weights: list[float] = Field(min_length=7, max_length=7)

    @field_validator("weights")
    @classmethod
    def _norm(cls, v):
        if any(x < 0 for x in v) or sum(v) <= 0:
            raise ValueError("weights must be >= 0 and not all zero")
        s = sum(v)
        return v if abs(s - 1) < 1e-9 else [x / s for x in v]   # keep exact AHP weights (parity)


class ScoreIn(Weights):
    grid_id: str


class PlanIn(ScoreIn):
    k: int = Field(10, ge=1, le=20)
    d_min: float = Field(1.0, ge=0.3, le=3.0)
    alpha: float = Field(0.6, ge=0, le=1)
    locks: list[LonLat] = []
    bans: list[LonLat] = []
    phased: bool = True
    power_idx: int = Field(1, ge=0, le=2)
    weight_src: str = "ahp"           # ahp | slider | example
    reason: str | None = None          # OFR-06: required when locks or bans are used (checked on approve)


class AnswersIn(BaseModel):
    pairs: list[int] = Field(min_length=21, max_length=21)

    @field_validator("pairs")
    @classmethod
    def _rng(cls, v):
        if any(not -4 <= x <= 4 for x in v):
            raise ValueError("each answer must be in -4..4")
        return v


class ExpertIn(BaseModel):
    label: str = Field(min_length=1, max_length=60)
    profile: str | None = Field(None, max_length=400)


class ApproveIn(BaseModel):
    reason: str = ""


class CompareIn(BaseModel):
    grid_id: str
    a: list[float] = Field(min_length=7, max_length=7)
    b: list[float] = Field(min_length=7, max_length=7)
    k: int = 10
    d_min: float = 1.0
    alpha: float = 0.6


class BacktestIn(BaseModel):
    grid_id: str
    source: str = "ocm2023"           # ocm2023 | ocm2025 | epdk
    weights: list[float] = Field(min_length=7, max_length=7)
    d_min: float = 1.0
    alpha: float = 0.6


class LearnIn(BaseModel):
    grid_id: str
    choices: list[dict]                # [{"a": cell, "b": cell, "chosen": "a"|"b"}]


class FieldCheckIn(BaseModel):
    plan_id: int
    seq: int
    client_uuid: str
    site_ok: bool
    open_24_7: bool | None = None
    accessible_parking: bool | None = None
    panel_near: bool | None = None
    checked_at: str | None = None
    photo_b64: str | None = Field(None, max_length=8_000_000)   # ~6 MB image (ASVS V12)
