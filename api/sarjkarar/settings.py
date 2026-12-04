"""Runtime settings: environment variables + config/*.yaml (outside the pure core)."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import yaml

from .core.params import CoreParams

ROOT = Path(os.environ.get("SARJKARAR_ROOT", Path(__file__).resolve().parents[2]))
CONFIG_DIR = Path(os.environ.get("SARJKARAR_CONFIG", ROOT / "config"))


class Settings:
    database_url: str = os.environ.get("DATABASE_URL", "postgresql+psycopg://sarjkarar:sarjkarar@localhost:5432/sarjkarar")
    jwt_secret: str = os.environ.get("JWT_SECRET", "change-me-local-only-0123456789abcdef")
    jobs_inline: bool = os.environ.get("JOBS_INLINE", "1") == "1"
    cors_origins: list[str] = os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    data_dir: Path = Path(os.environ.get("DATA_DIR", ROOT / "data"))
    reference_html: Path = Path(os.environ.get("REFERENCE_HTML", ROOT / "reference" / "demo-v10.html"))
    layer_source: str = os.environ.get("LAYER_SOURCE", "db")   # db | demo (demo = decode reference html, no DB)


settings = Settings()


@lru_cache
def config() -> dict:
    with open(CONFIG_DIR / "defaults.yaml", encoding="utf-8") as f:
        return yaml.safe_load(f)


@lru_cache
def district_config(slug: str) -> dict:
    p = CONFIG_DIR / "districts" / f"{slug}.yaml"
    if not p.exists():
        return {}
    with open(p, encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


@lru_cache
def licences() -> dict:
    with open(CONFIG_DIR / "licences.yaml", encoding="utf-8") as f:
        return yaml.safe_load(f)


def core_params(overrides: dict | None = None) -> CoreParams:
    cfg = dict(config())
    if overrides:
        cfg.update(overrides)
    return CoreParams.from_config(cfg)


def attribution_line() -> str:
    return " · ".join(v["attribution"] + f" ({v['licence']})" for v in licences().values())
