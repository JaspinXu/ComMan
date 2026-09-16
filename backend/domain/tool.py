from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from ..core.limits import LIMITS


class ToolExecuteRequest(BaseModel):
    agent_id: str = Field(min_length=1, max_length=LIMITS.agent.id_max)
    arguments: dict[str, Any] = Field(default_factory=dict)


class ToolExecuteResponse(BaseModel):
    agent_id: str
    tool: str
    result: str
