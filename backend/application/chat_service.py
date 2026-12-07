from collections.abc import AsyncIterator
from typing import Any

from ..core.errors import InvalidInputError, UpstreamError
from ..domain.agent import AgentConfig
from ..domain.chat import ChatStreamEvent, DirectChatRequest, DirectChatResponse
from ..domain.reply import ReplyDelta
from ..ports.llm import LLMProvider
from .agent_service import AgentService
from .run_service import tool_summary
from .sync import run_sync


class ChatService:
    def __init__(self, agents: AgentService, provider: LLMProvider):
        self.agents = agents
        self.provider = provider

    async def _prepare(self, agent_id: str, request: DirectChatRequest) -> AgentConfig:
        agent = await run_sync(self.agents.require, agent_id)
        if request.model and not self.provider.is_live and request.model != self.provider.model:
            raise InvalidInputError("The offline provider does not support model overrides")
        return agent

    async def chat(self, agent_id: str, request: DirectChatRequest) -> DirectChatResponse:
        agent = await self._prepare(agent_id, request)
        reply = await self.provider.direct_chat(agent, request.message, request.history, model=request.model)
        return DirectChatResponse(agent_id=agent.id, agent_name=agent.name, reply=reply)

    async def open_stream(self, agent_id: str, request: DirectChatRequest) -> AsyncIterator[ChatStreamEvent]:
        """Validate first, so a missing agent or bad model is an HTTP error rather than a stream line."""
        agent = await self._prepare(agent_id, request)
        return self._stream(agent, request)

    async def _stream(self, agent: AgentConfig, request: DirectChatRequest) -> AsyncIterator[ChatStreamEvent]:
        parts: list[str] = []
        chunks = self.provider.stream_direct_reply(agent, request.message, request.history, model=request.model)
        try:
            async for chunk in chunks:
                if isinstance(chunk, ReplyDelta):
                    parts.append(chunk.text)
                    yield ChatStreamEvent(type="delta", content=chunk.text)
                else:
                    yield ChatStreamEvent(
                        type="tool",
                        content=tool_summary(chunk),
                        metadata={"tool": chunk.name, "arguments": chunk.arguments, "result": chunk.result, "ok": chunk.ok},
                    )
        finally:
            await chunks.aclose()
        reply = "".join(parts).strip()
        if not reply:
            raise UpstreamError("模型没有返回任何内容")
        yield ChatStreamEvent(type="reply", content=reply, metadata={"agent_id": agent.id, "agent_name": agent.name})

    async def models(self) -> dict[str, Any]:
        return {"provider": self.provider.name, "data": await self.provider.list_models()}
