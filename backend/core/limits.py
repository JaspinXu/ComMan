"""Immutable named values loaded from the cross-language contract."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SHARED = Path(__file__).resolve().parents[2] / "shared"


@dataclass(frozen=True)
class AgentLimits:
    id_max: int
    name_max: int
    role_max: int
    initials_max: int
    quote_max: int
    outfit_max: int
    worldview_max: int
    traits_max: int
    tools_max: int
    custom_attributes_max: int
    attribute_name_max: int
    attribute_content_max: int
    portrait_url_max: int
    portrait_prompt_max: int


@dataclass(frozen=True)
class RunLimits:
    agent_ids_max: int
    background_max: int
    prompt_max: int
    history_accept_max: int
    history_client_send: int
    history_orchestrator_keep: int
    history_provider_context: int
    conversation_max: int


@dataclass(frozen=True)
class ChatLimits:
    message_max: int
    history_accept_max: int
    history_client_send: int
    history_provider_context: int


@dataclass(frozen=True)
class Limits:
    agent: AgentLimits
    run: RunLimits
    chat: ChatLimits
    runs_list_max: int


def _snake(values: dict[str, Any]) -> dict[str, Any]:
    # Unknown or missing keys fail the dataclass constructor, so JSON drift is loud.
    return {re.sub(r"(?<!^)(?=[A-Z])", "_", key).lower(): value for key, value in values.items()}


def load_limits(raw: dict[str, Any]) -> Limits:
    values = _snake(raw)
    return Limits(
        agent=AgentLimits(**_snake(values.pop("agent"))),
        run=RunLimits(**_snake(values.pop("run"))),
        chat=ChatLimits(**_snake(values.pop("chat"))),
        **values,
    )


LIMITS = load_limits(json.loads((SHARED / "limits.json").read_text(encoding="utf-8")))
ENUMS: dict[str, list[str]] = json.loads((SHARED / "enums.json").read_text(encoding="utf-8"))
