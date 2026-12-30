"""ORM models for the decision side (layer tables are read with SQL in data/provider_db.py)."""
from __future__ import annotations

import datetime as dt
import uuid

from geoalchemy2 import Geometry
from sqlalchemy import REAL as Real
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, SmallInteger, Text, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class AppUser(Base):
    __tablename__ = "app_user"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pseudonym: Mapped[str] = mapped_column(Text, unique=True)
    role: Mapped[str] = mapped_column(Text)
    consent_read: Mapped[bool] = mapped_column(Boolean)
    consent_store: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    delete_after: Mapped[dt.date | None] = mapped_column(Date)


class Expert(Base):
    __tablename__ = "expert"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    label: Mapped[str | None] = mapped_column(Text)
    profile: Mapped[str | None] = mapped_column(Text)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    deleted_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))   # soft delete (sprint 1)


class AhpAnswer(Base):
    __tablename__ = "ahp_answer"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    expert_id: Mapped[int] = mapped_column(ForeignKey("expert.id", ondelete="CASCADE"))
    pairs: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger))
    cr: Mapped[float | None] = mapped_column(Real)
    weights: Mapped[list[float] | None] = mapped_column(ARRAY(Real))
    answered_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class WeightSet(Base):
    __tablename__ = "weight_set"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    method: Mapped[str] = mapped_column(Text)
    weights: Mapped[list[float]] = mapped_column(ARRAY(Float))
    cr: Mapped[float | None] = mapped_column(Real)
    alias: Mapped[str | None] = mapped_column(Text)
    consent_id: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    expert_ids: Mapped[list[int] | None] = mapped_column(ARRAY(Integer))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class DataSnapshot(Base):
    __tablename__ = "data_snapshot"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    runs: Mapped[list[int]] = mapped_column(ARRAY(Integer))
    note: Mapped[str | None] = mapped_column(Text)


class PlanRun(Base):
    __tablename__ = "plan_run"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str | None] = mapped_column(Text, unique=True)
    district_id: Mapped[int | None] = mapped_column(Integer)
    window_center = mapped_column(Geometry("POINT", srid=4326))
    cell_m: Mapped[int] = mapped_column(SmallInteger)
    snapshot_id: Mapped[int | None] = mapped_column(ForeignKey("data_snapshot.id"))
    weights: Mapped[list[float]] = mapped_column(ARRAY(Float))
    weight_src: Mapped[str | None] = mapped_column(Text)
    weight_set_id: Mapped[int | None] = mapped_column(ForeignKey("weight_set.id"))
    k: Mapped[int] = mapped_column(SmallInteger)
    d_min: Mapped[float] = mapped_column(Real)
    alpha: Mapped[float] = mapped_column(Real)
    phased: Mapped[bool | None] = mapped_column(Boolean)
    power_idx: Mapped[int | None] = mapped_column(SmallInteger)
    frame: Mapped[str | None] = mapped_column(Text)
    params: Mapped[dict | None] = mapped_column(JSONB)
    locks = mapped_column(Geometry("MULTIPOINT", srid=4326), nullable=True)
    bans = mapped_column(Geometry("MULTIPOINT", srid=4326), nullable=True)
    field_masks = mapped_column(Geometry("MULTIPOINT", srid=4326), nullable=True)
    coverage: Mapped[float | None] = mapped_column(Real)
    mean_score: Mapped[float | None] = mapped_column(Real)
    reason: Mapped[str | None] = mapped_column(Text)
    share_token: Mapped[str | None] = mapped_column(Text, unique=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PlanPick(Base):
    __tablename__ = "plan_pick"
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"), primary_key=True)
    seq: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    cell_index: Mapped[int] = mapped_column(Integer)
    geom = mapped_column(Geometry("POINT", srid=4326))
    score: Mapped[float] = mapped_column(Real)
    year: Mapped[int] = mapped_column(SmallInteger)
    charger: Mapped[str | None] = mapped_column(Text)
    kw: Mapped[int | None] = mapped_column(Integer)
    neighbourhood: Mapped[str | None] = mapped_column(Text)
    slope_ok: Mapped[bool] = mapped_column(Boolean)


class PlanGrid(Base):
    __tablename__ = "plan_grid"
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"), primary_key=True)
    path: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str | None] = mapped_column(Text)


class Assumption(Base):
    __tablename__ = "assumption"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(Text)
    value: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text)
    tr_validated: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(Text, default="varsayim")   # onayli | varsayim | dogrulanmadi | veri_yok
    literature: Mapped[str | None] = mapped_column(Text)


class Approval(Base):
    __tablename__ = "approval"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text)
    approved_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    snapshot_id: Mapped[int | None] = mapped_column(Integer)


class FieldCheck(Base):
    __tablename__ = "field_check"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"))
    seq: Mapped[int] = mapped_column(SmallInteger)
    site_ok: Mapped[bool | None] = mapped_column(Boolean)
    open_24_7: Mapped[bool | None] = mapped_column(Boolean)
    accessible_parking: Mapped[bool | None] = mapped_column(Boolean)
    panel_near: Mapped[bool | None] = mapped_column(Boolean)
    photo_path: Mapped[str | None] = mapped_column(Text)
    price_tl_m2: Mapped[float | None] = mapped_column(Real)
    observation: Mapped[str | None] = mapped_column(Text)
    client_uuid: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), unique=True)
    checked_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # field reports (#128): problem chips, the sender, and what the analyst did with the report
    issues: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, server_default="{}")
    status: Mapped[str] = mapped_column(Text, default="yeni", server_default="yeni")
    status_by: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    status_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    # #136: when the sender read the analyst's latest state; empty or older than status_at = unread
    sender_seen_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class FieldRequest(Base):
    """The analyst's "Saha kontrolü iste" for one suggestion (#133). A site can be asked more than once;
    at most one request of a site is open (istendi or acildi)."""
    __tablename__ = "field_request"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"))
    seq: Mapped[int] = mapped_column(SmallInteger)
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="istendi", server_default="istendi")
    requested_by: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    requested_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    opened_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    done_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    field_check_id: Mapped[int | None] = mapped_column(ForeignKey("field_check.id", ondelete="SET NULL"))


class Job(Base):
    __tablename__ = "job"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind: Mapped[str] = mapped_column(Text)
    params: Mapped[dict | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(Text, default="queued")
    progress: Mapped[float] = mapped_column(Real, default=0.0)
    result: Mapped[dict | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    started_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class SurveyResponse(Base):
    __tablename__ = "survey_response"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    respondent: Mapped[str | None] = mapped_column(Text)
    answers: Mapped[dict] = mapped_column(JSONB)
    consent: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class StationIgnore(Base):
    __tablename__ = "station_ignore"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    station_id: Mapped[int] = mapped_column(Integer)
    plan_id: Mapped[int | None] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"))
    reason: Mapped[str | None] = mapped_column(Text)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="SET NULL"))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PlanMark(Base):
    """What one user keeps about a plan for themselves (#121): ★, a private note, the first time they opened it."""
    __tablename__ = "plan_mark"
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("plan_run.id", ondelete="CASCADE"), primary_key=True)
    saved: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str | None] = mapped_column(Text)
    first_seen_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    saved_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class ParkingSite(Base):
    __tablename__ = "parking_site"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    name: Mapped[str | None] = mapped_column(Text)
    area_m2: Mapped[float | None] = mapped_column(Real)
    geom = mapped_column(Geometry("MULTIPOLYGON", srid=4326))
    source: Mapped[str] = mapped_column(Text)
    source_run_id: Mapped[int | None] = mapped_column(Integer)

