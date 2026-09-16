from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from ..core.limits import LIMITS


class StudioSettings(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    group_name: str = Field(default="产品共创小组", alias="groupName", min_length=1, max_length=LIMITS.agent.name_max)
