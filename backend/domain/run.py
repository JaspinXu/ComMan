from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, get_args

from pydantic import BaseModel, Field

from ..core.limits import ENUMS, LIMITS

RunEventType = Literal["status", "message", "tool", "error", "complete", "delta"]
RUN_STATUSES: tuple[str, ...] = tuple(ENUMS["runStatus"])
TERMINAL_EVENT_TYPES = frozenset({"complete", "error"})
# Keep static type checking while fail-fast detecting cross-language enum drift.
# An explicit raise (not assert) so the check survives `python -O`.
if list(get_args(RunEventType)) != ENUMS["runEventType"]:
    raise RuntimeError("RunEventType is out of sync with shared/enums.json")


class EnsembleMessage(BaseModel):
    speaker_type: Literal["user", "agent"]
    name: str = Field(min_length=1, max_length=LIMITS.agent.name_max)
    content: str = Field(min_length=1, max_length=LIMITS.run.prompt_max)
    agent_id: str | None = Field(default=None, max_length=LIMITS.agent.id_max)


class RunRequest(BaseModel):
    background: str = Field(min_length=1, max_length=LIMITS.run.background_max)
    prompt: str = Field(default="请给出你最重要的判断。", min_length=1, max_length=LIMITS.run.prompt_max)
    agent_ids: list[str] = Field(min_length=1, max_length=LIMITS.run.agent_ids_max)
    history: list[EnsembleMessage] = Field(default_factory=list, max_length=LIMITS.run.history_accept_max)
    model: str | None = Field(default=None, max_length=200)


class RunEvent(BaseModel):
    id: int | None = None
    run_id: str
    sequence: int
    type: RunEventType
    agent_id: str | None = None
    agent_name: str | None = None
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class RunSummary(BaseModel):
    id: str
    background: str
    prompt: str
    provider: str
    model: str
    status: str
    created_at: datetime
    completed_at: datetime | None = None
    events: list[RunEvent] = Field(default_factory=list)
