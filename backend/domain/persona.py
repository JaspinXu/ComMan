from __future__ import annotations

from dataclasses import dataclass

from .agent import AgentConfig, Sliders


@dataclass(frozen=True)
class PersonaFacts:
    """One extraction of persona fields, independent of prompt language and layout."""

    name: str
    role: str
    outfit: str
    traits: tuple[str, ...]
    worldview: str
    quote: str
    custom_attributes: tuple[tuple[str, str], ...]
    sliders: Sliders
    color: str

    @classmethod
    def from_agent(cls, agent: AgentConfig) -> PersonaFacts:
        attributes = tuple((item.name.strip(), item.content.strip()) for item in agent.custom_attributes)
        return cls(
            name=agent.name,
            role=agent.role,
            outfit=agent.outfit,
            traits=tuple(agent.traits),
            worldview=agent.worldview,
            quote=agent.quote,
            custom_attributes=tuple((name, content) for name, content in attributes if name or content),
            sliders=agent.sliders.model_copy(deep=True),
            color=agent.color,
        )
