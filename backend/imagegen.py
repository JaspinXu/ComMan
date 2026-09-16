"""Compatibility exports for portraits; prefer backend.infrastructure.images."""

from .core.errors import ServiceUnavailableError as ImageGenerationError
from .infrastructure.images.openai_compatible import PortraitGenerator
from .infrastructure.prompts.portrait_prompt import portrait_prompt

__all__ = ["ImageGenerationError", "PortraitGenerator", "portrait_prompt"]
