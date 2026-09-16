"""Compatibility exports; prefer backend.core.config."""

from .core.config import PROJECT_ROOT, Settings, load_local_env

__all__ = ["PROJECT_ROOT", "Settings", "load_local_env"]
