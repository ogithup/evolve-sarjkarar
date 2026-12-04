"""SQLAlchemy 2 engine and session."""
from __future__ import annotations

from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from .settings import settings


@lru_cache
def engine():
    return create_engine(settings.database_url, pool_pre_ping=True, future=True)


@lru_cache
def _factory():
    return sessionmaker(bind=engine(), expire_on_commit=False)


def get_session():
    s: Session = _factory()()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()


def session() -> Session:
    return _factory()()
