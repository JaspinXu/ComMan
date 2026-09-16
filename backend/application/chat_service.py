from typing import Any

from ..core.errors import InvalidInputError
from ..domain.chat import DirectChatRequest, DirectChatResponse
from ..ports.llm import LLMProvider
from .agent_service import AgentService
from .sync import run_sync


class ChatService:
    def __init__(self, agents: AgentService, provider: LLMProvider):
        self.agents = agents
        self.provider = provider

    async def chat(self, agent_id: str, request: DirectChatRequest) -> DirectChatResponse:
        agent = await run_sync(self.agents.require, agent_id)
        if request.model and not self.provider.is_live and request.model != self.provider.model:
            raise InvalidInputError("The offline provider does not support model overrides")
        reply = await self.provider.direct_chat(agent, request.message, request.history, model=request.model)
        return DirectChatResponse(agent_id=agent.id, agent_name=agent.name, reply=reply)

    async def models(self) -> dict[str, Any]:
        return {"provider": self.provider.name, "data": await self.provider.list_models()}
