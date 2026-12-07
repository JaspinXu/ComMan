from __future__ import annotations

import logging
import math
import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _number(name: str, default: str, convert):
    try:
        return convert(os.getenv(name, default))
    except ValueError as exc:
        raise ValueError(f"{name} must be numeric") from exc


def _optional_number(name: str, convert):
    """Unset or empty means the feature is off, never zero."""
    return _number(name, "", convert) if os.getenv(name) else None


def load_local_env(path: Path | None = None) -> None:
    """Load a small .env file without replacing already configured variables."""
    env_path = path or PROJECT_ROOT / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


@dataclass(frozen=True)
class Settings:
    database_path: Path
    soclaas_base_url: str
    soclaas_api_key: str | None
    soclaas_model: str
    request_timeout_seconds: float
    imagegen_base_url: str
    imagegen_api_key: str | None
    imagegen_model: str
    agent_image_path: Path

    cors_origins: tuple[str, ...] = ("http://localhost:3000", "http://127.0.0.1:3000")
    cors_origin_regex: str | None = r"http://[A-Za-z0-9._\-]+:3000"
    api_token: str | None = None
    default_portrait_url: str = "/agent-images/linxi.webp"
    image_size: str = "1024x1536"
    image_quality: str = "medium"
    image_min_timeout: float = 180
    group_reply_tokens: int = 2048
    direct_reply_tokens: int = 2048
    run_timeout_seconds: float | None = None
    run_retention_days: int | None = None
    rate_limit_per_minute: int | None = None

    def __post_init__(self) -> None:
        for field, env in (
            ("request_timeout_seconds", "SOCLAAS_TIMEOUT"),
            ("image_min_timeout", "IMAGEGEN_MIN_TIMEOUT"),
            ("group_reply_tokens", "SOCLAAS_GROUP_TOKENS"),
            ("direct_reply_tokens", "SOCLAAS_DIRECT_TOKENS"),
            ("run_timeout_seconds", "COMMAN_RUN_TIMEOUT"),
            ("run_retention_days", "COMMAN_RUN_RETENTION_DAYS"),
            ("rate_limit_per_minute", "COMMAN_RATE_LIMIT_PER_MINUTE"),
        ):
            value = getattr(self, field)
            if value is not None and (not math.isfinite(value) or value <= 0):
                raise ValueError(f"{env} must be positive and finite")
        for field, env in (("soclaas_base_url", "SOCLAAS_BASE_URL"), ("imagegen_base_url", "IMAGEGEN_BASE_URL")):
            if field == "imagegen_base_url" and not getattr(self, field):
                continue
            url = urlparse(getattr(self, field))
            if url.scheme not in ("http", "https") or not url.netloc:
                raise ValueError(f"{env} must be an absolute HTTP(S) URL")
        if self.cors_origin_regex:
            try:
                re.compile(self.cors_origin_regex)
            except re.error as exc:
                raise ValueError("COMMAN_CORS_ORIGIN_REGEX must be a valid regex") from exc
        for origin in self.cors_origins:
            if urlparse(origin).scheme not in ("http", "https") or not urlparse(origin).netloc:
                raise ValueError("COMMAN_CORS_ORIGINS must contain absolute HTTP(S) origins")

    @classmethod
    def from_env(cls) -> "Settings":
        load_local_env()
        soclaas_base_url = os.getenv("SOCLAAS_BASE_URL", "https://soclaas-api.comp.nus.edu.sg/v1").rstrip("/")
        soclaas_api_key = os.getenv("SOCLAAS_API_KEY") or None
        # Reuse existing databases after the rename instead of creating an empty workspace.
        database_candidates = ("data/ComMan.db", "data/persona_lab.db", "data/comman_agents.db")
        default_database = next(
            (name for name in database_candidates if (PROJECT_ROOT / name).is_file()),
            database_candidates[0],
        )
        database_value = (
            os.getenv("COMMAN_DB") or os.getenv("COMMAN_AGENTS_DB") or os.getenv("PERSONA_LAB_DB") or default_database
        )
        database_path = Path(database_value)
        if not database_path.is_absolute():
            database_path = PROJECT_ROOT / database_path
        image_path_value = os.getenv("AGENT_IMAGE_PATH", "data/agent_images")
        agent_image_path = Path(image_path_value)
        if not agent_image_path.is_absolute():
            agent_image_path = PROJECT_ROOT / agent_image_path
        if soclaas_api_key and (not os.getenv("SOCLAAS_BASE_URL") or not os.getenv("SOCLAAS_MODEL")):
            logging.getLogger(__name__).warning(
                "SOCLAAS_API_KEY uses institution defaults; explicitly configure SOCLAAS_BASE_URL and SOCLAAS_MODEL"
            )
        return cls(
            database_path=database_path,
            soclaas_base_url=soclaas_base_url,
            soclaas_api_key=soclaas_api_key,
            soclaas_model=os.getenv("SOCLAAS_MODEL", "qwen4:35b"),
            request_timeout_seconds=_number("SOCLAAS_TIMEOUT", "90", float),
            imagegen_base_url=(os.getenv("IMAGEGEN_BASE_URL") or soclaas_base_url).rstrip("/"),
            imagegen_api_key=os.getenv("IMAGEGEN_API_KEY") or soclaas_api_key,
            imagegen_model=os.getenv("IMAGEGEN_MODEL", "").strip(),
            agent_image_path=agent_image_path,
            cors_origins=tuple(
                v.strip()
                for v in os.getenv("COMMAN_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
                if v.strip()
            ),
            cors_origin_regex=os.getenv("COMMAN_CORS_ORIGIN_REGEX", r"http://[A-Za-z0-9._\-]+:3000") or None,
            api_token=os.getenv("COMMAN_API_TOKEN") or None,
            default_portrait_url=os.getenv("COMMAN_DEFAULT_PORTRAIT_URL", "/agent-images/linxi.webp"),
            image_size=os.getenv("IMAGEGEN_SIZE", "1024x1536"),
            image_quality=os.getenv("IMAGEGEN_QUALITY", "medium"),
            image_min_timeout=_number("IMAGEGEN_MIN_TIMEOUT", "180", float),
            group_reply_tokens=_number("SOCLAAS_GROUP_TOKENS", "2048", int),
            direct_reply_tokens=_number("SOCLAAS_DIRECT_TOKENS", "2048", int),
            run_timeout_seconds=_optional_number("COMMAN_RUN_TIMEOUT", float),
            run_retention_days=_optional_number("COMMAN_RUN_RETENTION_DAYS", int),
            rate_limit_per_minute=_optional_number("COMMAN_RATE_LIMIT_PER_MINUTE", int),
        )
