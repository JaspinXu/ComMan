"""Compatibility exports; prefer backend.infrastructure.prompts."""

from .infrastructure.prompts.direct_prompt import direct_chat_system_prompt
from .infrastructure.prompts.group_prompt import system_prompt

__all__ = ["system_prompt", "direct_chat_system_prompt"]
