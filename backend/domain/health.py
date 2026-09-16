from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: Literal["ok"]
    provider: str
    live_provider_configured: bool
    model: str
    database: str
    tools: list[dict[str, Any]]
    image_provider: str
    image_generation_configured: bool
