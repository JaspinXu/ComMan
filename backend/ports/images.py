from typing import Protocol

from ..domain.agent import AgentConfig


class PortraitGenerator(Protocol):
    name: str

    @property
    def configured(self) -> bool: ...
    async def generate(self, agent: AgentConfig) -> AgentConfig: ...


class ImageStore(Protocol):
    def delete(self, url: str) -> None: ...
