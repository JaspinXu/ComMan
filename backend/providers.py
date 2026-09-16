"""Compatibility exports for LLM providers."""

from .core.errors import UpstreamError as ProviderError
from .infrastructure.llm.factory import build_provider
from .infrastructure.llm.local_demo import LocalDemoProvider
from .infrastructure.llm.soclaas import SoCLaaSProvider
from .ports.llm import LLMProvider
