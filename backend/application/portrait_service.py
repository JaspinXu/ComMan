from ..domain.agent import AgentConfig
from ..ports.images import PortraitGenerator
from .agent_service import AgentService
from .sync import run_sync


class PortraitService:
    def __init__(self, agents: AgentService, generator: PortraitGenerator):
        self.agents = agents
        self.generator = generator

    async def generate(self, agent_id: str) -> AgentConfig:
        agent = await run_sync(self.agents.require, agent_id)
        updated = await self.generator.generate(agent)
        try:
            saved, previous_url = await run_sync(
                self.agents.repository.save_portrait, agent_id, updated.portrait_url, updated.portrait_prompt
            )
        except Exception:
            # Each generation has a unique file, so a failed save can remove its
            # own output without deleting another concurrent request's portrait.
            if updated.portrait_url and updated.portrait_url != agent.portrait_url:
                await run_sync(self.agents.images.delete, updated.portrait_url)
            raise
        if previous_url and previous_url != saved.portrait_url:
            await run_sync(self.agents.images.delete, previous_url)
        return saved
