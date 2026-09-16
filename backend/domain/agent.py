from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from ..core.limits import LIMITS


class Sliders(BaseModel):
    autonomy: int = Field(ge=0, le=100)
    empathy: int = Field(ge=0, le=100)
    creativity: int = Field(ge=0, le=100)
    rigor: int = Field(ge=0, le=100)


class CustomAttribute(BaseModel):
    name: str = Field(max_length=LIMITS.agent.attribute_name_max)
    content: str = Field(max_length=LIMITS.agent.attribute_content_max)


class AgentConfig(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(min_length=1, max_length=LIMITS.agent.id_max, pattern=r"^[a-zA-Z0-9_-]+$")
    name: str = Field(min_length=1, max_length=LIMITS.agent.name_max)
    english_name: str = Field(alias="englishName", min_length=1, max_length=LIMITS.agent.name_max)
    role: str = Field(min_length=1, max_length=LIMITS.agent.role_max)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    initials: str = Field(min_length=1, max_length=LIMITS.agent.initials_max)
    quote: str = Field(max_length=LIMITS.agent.quote_max)
    outfit: str = Field(max_length=LIMITS.agent.outfit_max)
    worldview: str = Field(max_length=LIMITS.agent.worldview_max)
    traits: list[str] = Field(default_factory=list, max_length=LIMITS.agent.traits_max)
    sliders: Sliders
    tools: list[str] = Field(default_factory=list, max_length=LIMITS.agent.tools_max)
    custom_attributes: list[CustomAttribute] = Field(
        default_factory=list, alias="customAttributes", max_length=LIMITS.agent.custom_attributes_max
    )
    portrait_url: str | None = Field(default=None, alias="portraitUrl", max_length=LIMITS.agent.portrait_url_max)
    portrait_prompt: str | None = Field(
        default=None, alias="portraitPrompt", max_length=LIMITS.agent.portrait_prompt_max
    )
