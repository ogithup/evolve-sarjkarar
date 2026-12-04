"""Database connection for pipeline scripts."""
from __future__ import annotations

import os

import psycopg


def dsn() -> str:
    url = os.environ.get("DATABASE_URL", "postgresql+psycopg://sarjkarar:sarjkarar@localhost:5432/sarjkarar")
    return url.replace("postgresql+psycopg://", "postgresql://")


def connect() -> psycopg.Connection:
    return psycopg.connect(dsn())
