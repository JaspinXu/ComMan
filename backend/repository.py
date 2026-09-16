"""Compatibility exports; prefer backend.infrastructure.db."""

from .infrastructure.db import SqliteRepository as Repository
from .infrastructure.db.connection import utc_now

__all__ = ["Repository", "utc_now"]
