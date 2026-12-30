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
    plan_id: int | None = None         # ONB-04: also apply the stations ignored for this plan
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


class YerSecIn(BaseModel):
    """#71: suggestions nearest to one chosen cell. `levels` (Az / Orta / Çok) or `weights`; levels win."""
    grid_id: str
    cell_id: str = Field(min_length=1, max_length=20)     # 'AY-14' or the cell index as text
    radius_m: int = Field(1000, ge=100, le=5000)
    count: int = Field(5, ge=1, le=15)
    levels: dict[str, str] | None = None
    weights: list[float] | None = Field(None, min_length=7, max_length=7)

    @field_validator("levels")
    @classmethod
    def _lv(cls, v):
        if v is not None:
            from ..core.levels import levels_of
            levels_of(v)          # ValueError -> 422
        return v

    @field_validator("weights")
    @classmethod
    def _w(cls, v):
        if v is not None and (any(x < 0 for x in v) or sum(v) <= 0):
            raise ValueError("weights must be >= 0 and not all zero")
        return v


class TrustIn(BaseModel):
    """#73: run every Güven test for a saved Yer seç plan."""
    plan_id: int
    a: str | None = None                # scenario preset keys (config scenarios); default trust.scenario_a / _b
    b: str | None = None
    source: str | None = Field(None, pattern=r"^(ocm2023|ocm2025|epdk)$")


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
    yer_sec: YerSecIn | None = None    # #71: save the 5 suggestions of the Yer seç screen as this plan's picks


class ParetoIn(ScoreIn):
    """The alpha sweep takes the plan's inputs except alpha."""
    k: int = Field(10, ge=1, le=20)
    d_min: float = Field(1.0, ge=0.3, le=3.0)
    locks: list[LonLat] = []
    bans: list[LonLat] = []
    step: float = Field(0.1, ge=0.05, le=0.5)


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


class SubmitIn(BaseModel):
    """"Onaya gönder": optional note to the decision maker + the money inputs typed on the reason card."""
    note: str = Field("", max_length=2000)
    money_inputs: dict[str, float] = Field(default_factory=dict, max_length=20)


class ReturnIn(BaseModel):
    reason: str = Field("", max_length=2000)


class MyNoteIn(BaseModel):
    """"Kendi notum": only the user who wrote it reads it (#121)."""
    note: str = Field("", max_length=2000)


class FieldRequestIn(BaseModel):
    seq: int = Field(..., ge=1, le=50)
    note: str | None = Field(None, max_length=300)     # what the field worker should look at (#133)


class FieldRequestPatch(BaseModel):
    """Analyst, while the request is open: a new note, or take the request back."""
    note: str | None = Field(None, max_length=300)
    cancel: bool = False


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
    site_ok: bool | None = None            # None = "Bilmiyorum" on any of the four answers (#128)
    open_24_7: bool | None = None
    accessible_parking: bool | None = None
    panel_near: bool | None = None
    issues: list[str] = Field(default_factory=list, max_length=10)   # keys of config field_issue_kinds
    note: str | None = Field(None, max_length=500)
    request_id: int | None = None          # the analyst's request this check answers (#133)
    checked_at: str | None = None
    photo_b64: str | None = Field(None, max_length=8_000_000)   # ~6 MB image (ASVS V12)

    @field_validator("issues")
    @classmethod
    def _known_issues(cls, v: list[str]) -> list[str]:
        from ..settings import config
        unknown = [k for k in v if k not in config()["field_issue_kinds"]]
        if unknown:
            raise ValueError(f"unknown issue kind: {', '.join(unknown)}")
        return list(dict.fromkeys(v))


class FieldStatusIn(BaseModel):
    status: str = Field(..., pattern="^(yeni|goruldu|cozuldu)$")


# ---------------------------------------------------------------- sprint 1 (docs/sprint/CONTRACTS.md)

class FinanceOverrides(BaseModel):
    """Money inputs the user typed. Every field optional: what is missing stays None ("veri aranıyor")."""
    capex_per_kw_tl: float | None = Field(None, ge=0)
    grid_connection_tl: float | None = Field(None, ge=0)
    land_tl_per_m2: float | None = Field(None, ge=0)
    site_area_m2: float | None = Field(None, ge=0)
    tariff_tl_per_kwh: float | None = Field(None, ge=0)
    energy_cost_tl_per_kwh: float | None = Field(None, ge=0)
    opex_share_of_capex: float | None = Field(None, ge=0, le=1)
    sessions_per_day: float | None = Field(None, ge=0)
    kwh_per_session: float | None = Field(None, ge=0)
    years: int | None = Field(None, ge=1, le=40)
    discount_rate: float | None = Field(None, ge=0, lt=1)
    rent_tl_per_m2_year: float | None = Field(None, ge=0)


class FinanceIn(FinanceOverrides):
    kw: float = Field(gt=0, le=2000)


class FinanceBatchIn(BaseModel):
    """Live money panel: every suggestion of a saved Yer seç plan with the same typed inputs.
    sessions_per_day / rent_tl_per_m2_year left out = per cell / district median (Otomatik)."""
    plan_id: int
    inputs: FinanceOverrides = FinanceOverrides()
    ranks: list[int] | None = Field(None, max_length=20)
    per_rank: dict[int, FinanceOverrides] | None = Field(None, max_length=20)   # own values of one suggestion


class ThresholdsIn(BaseModel):
    """Money panel: "how much is enough" for each input of one suggestion. Empty inputs stand for the price list."""
    plan_id: int
    rank: int = Field(..., ge=1, le=50)
    inputs: FinanceOverrides = FinanceOverrides()


class MoneySaveIn(BaseModel):
    """Gerekçe kartı: the money values of ONE suggestion, saved with the plan (24 Dec)."""
    seq: int = Field(..., ge=1, le=50)
    inputs: FinanceOverrides = FinanceOverrides()
    scenario: str | None = Field(None, pattern=r"^(kotu|orta|iyi|elle)$")


class AdviseIn(BaseModel):
    """ONB-17/18: look for a site around a point or inside a drawn area."""
    grid_id: str
    center: LonLat | None = None
    radius_m: int | None = Field(None, ge=100, le=5000)
    polygon: list[LonLat] | None = None
    kw: float | None = Field(None, gt=0, le=2000)
    # investment inputs (ONB-07, 16, 19)
    count: int | None = Field(None, ge=1, le=20)
    site: str = Field("rent", pattern=r"^(rent|buy|have)$")
    type: str = Field("auto", pattern=r"^(ac|dc|auto)$")
    budget_min: float | None = Field(None, ge=0)
    budget_max: float | None = Field(None, ge=0)
    finance: FinanceOverrides | None = None
    # ranking: weights default to the group AHP weights; alpha 1 = score only
    weights: list[float] | None = Field(None, min_length=7, max_length=7)
    d_min: float | None = Field(None, ge=0.3, le=3.0)
    alpha: float = Field(1.0, ge=0, le=1)

    @field_validator("weights")
    @classmethod
    def _w(cls, v):
        if v is not None and (any(x < 0 for x in v) or sum(v) <= 0):
            raise ValueError("weights must be >= 0 and not all zero")
        return v


class IgnoreIn(BaseModel):
    plan_id: int | None = None
    reason: str | None = Field(None, max_length=300)


class AssumptionPatch(BaseModel):
    status: str = Field(pattern=r"^(onayli|varsayim|dogrulanmadi|veri_yok)$")
    literature: str | None = Field(None, max_length=500)


class AssumptionState(BaseModel):
    """ONB-01: checked in Turkey or not, with the evidence or the next step."""
    state: str = Field(pattern=r"^(dogrulandi|henuz|celisiyor)$")
    evidence: str = Field(min_length=1, max_length=500)


class SurveyIn(BaseModel):
    respondent: str | None = Field(None, max_length=40)
    consent: bool
    answers: dict = Field(max_length=40)
