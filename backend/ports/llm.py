from collections.abc import AsyncGenerator
from typing import Any, Protocol

from ..domain.agent import AgentConfig
from ..domain.chat import ChatMessage
from ..domain.reply import ReplyChunk


class LLMProvider(Protocol):
    name: str
    model: str
    is_live: bool

    def stream_group_reply(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[dict[str, str]],
        *,
        model: str | None = None,
    ) -> AsyncGenerator[ReplyChunk, None]:
        """Stream one agent's turn; `transcript` holds earlier turns and this round's replies so far."""
        ...

    def stream_direct_reply(
        self, agent: AgentConfig, message: str, history: list[ChatMessage], *, model: str | None = None
    ) -> AsyncGenerator[ReplyChunk, None]: ...

    async def generate(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[dict[str, str]],
        *,
        model: str | None = None,
    ) -> str: ...
    async def direct_chat(
        self, agent: AgentConfig, message: str, history: list[ChatMessage], *, model: str | None = None
    ) -> str: ...
    async def list_models(self) -> list[dict[str, Any]]: ...
