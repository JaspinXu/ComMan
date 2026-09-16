from ...core.config import Settings
from ...ports.llm import LLMProvider
from ...ports.tools import ToolCatalog
from .local_demo import LocalDemoProvider
from .soclaas import SoCLaaSProvider


def build_provider(settings: Settings, tools: ToolCatalog) -> LLMProvider:
    if settings.soclaas_api_key:
        return SoCLaaSProvider(settings, tools)
    return LocalDemoProvider(tools)
