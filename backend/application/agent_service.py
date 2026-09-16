from ..core.errors import InvalidInputError, NotFoundError
from ..domain.agent import AgentConfig
from ..ports.images import ImageStore
from ..ports.repositories import AgentRepository


class AgentService:
    def __init__(self, repository: AgentRepository, images: ImageStore, default_portrait_url: str):
        self.repository = repository
        self.images = images
        self.default_portrait_url = default_portrait_url

    def require(self, agent_id: str) -> AgentConfig:
        agent = self.repository.get_agent(agent_id)
        if agent is None:
            raise NotFoundError("Agent not found")
        return agent

    def create(self, agent: AgentConfig) -> AgentConfig:
        if not agent.portrait_url:
            agent = agent.model_copy(update={"portrait_url": self.default_portrait_url})
        return self.repository.create_agent(agent)

    def update(self, agent_id: str, agent: AgentConfig) -> AgentConfig:
        if agent_id != agent.id:
            raise InvalidInputError("Path and payload agent IDs differ")
        return self.repository.update_agent(agent)

    def delete(self, agent_id: str) -> None:
        agent = self.require(agent_id)
        self.repository.delete_agent(agent_id)
        if agent.portrait_url:
            self.images.delete(agent.portrait_url)
