from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from ..core.limits import LIMITS


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=LIMITS.chat.message_max)


class DirectChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=LIMITS.chat.message_max)
    history: list[ChatMessage] = Field(default_factory=list, max_length=LIMITS.chat.history_accept_max)
    model: str | None = Field(default=None, max_length=200)


class DirectChatResponse(BaseModel):
    agent_id: str
    agent_name: str
    reply: str


class ChatStreamEvent(BaseModel):
    """One NDJSON line of a streamed one-to-one reply: `delta`* and `tool`* then `reply` or `error`."""

    type: Literal["delta", "tool", "reply", "error"]
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
