"""Composition root: assembles concrete implementations and manages lifecycle."""

import asyncio
import logging
from contextlib import suppress
from dataclasses import dataclass
from datetime import timedelta

import httpx

from .application.agent_service import AgentService
from .application.chat_service import ChatService
from .application.portrait_service import PortraitService
from .application.run_service import Orchestrator
from .application.tool_service import ToolService
from .core.config import Settings
from .infrastructure.db import SqliteRepository
from .infrastructure.db.connection import utc_now
from .infrastructure.images.file_store import FileImageStore
from .infrastructure.images.openai_compatible import PortraitGenerator
from .infrastructure.llm.factory import build_provider
from .infrastructure.llm.http import create_http_client
from .infrastructure.tools.registry import ToolRegistry
from .ports.llm import LLMProvider


@dataclass
class Runtime:
    settings: Settings
    repository: SqliteRepository
    tools: ToolRegistry
    provider: LLMProvider
    orchestrator: Orchestrator
    portrait_generator: PortraitGenerator
    agents: AgentService
    chat: ChatService
    portraits: PortraitService
    tool_service: ToolService
    http_client: httpx.AsyncClient | None = None
    retention_task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        await asyncio.to_thread(self.repository.initialize)
        self.http_client = create_http_client()
        if self.provider.is_live:
            self.provider.client = self.http_client
        self.portrait_generator.client = self.http_client
        if self.settings.run_retention_days is not None:
            await self.prune_runs()
            self.retention_task = asyncio.create_task(self._retention_loop())

    async def prune_runs(self) -> None:
        if self.settings.run_retention_days is not None:
            cutoff = utc_now() - timedelta(days=self.settings.run_retention_days)
            await asyncio.to_thread(self.repository.delete_runs_before, cutoff)

    async def _retention_loop(self) -> None:
        while True:
            await asyncio.sleep(86400)
            try:
                await self.prune_runs()
            except Exception:
                logging.getLogger(__name__).exception("Scheduled retention failed")

    async def close(self) -> None:
        if self.retention_task:
            self.retention_task.cancel()
            with suppress(asyncio.CancelledError):
                await self.retention_task
            self.retention_task = None
        if self.http_client:
            await self.http_client.aclose()
            self.http_client = None
        if self.provider.is_live:
            self.provider.client = None
        self.portrait_generator.client = None
        await asyncio.to_thread(self.repository.close)


def build_runtime(settings: Settings | None = None) -> Runtime:
    resolved = settings or Settings.from_env()
    repository = SqliteRepository(resolved.database_path)
    tools = ToolRegistry(recall=repository.search_messages)
    provider = build_provider(resolved, tools)
    generator = PortraitGenerator(resolved)
    agents = AgentService(repository, FileImageStore(resolved.agent_image_path), resolved.default_portrait_url)
    return Runtime(
        settings=resolved,
        repository=repository,
        tools=tools,
        provider=provider,
        orchestrator=Orchestrator(repository, provider, resolved.run_timeout_seconds),
        portrait_generator=generator,
        agents=agents,
        chat=ChatService(agents, provider),
        portraits=PortraitService(agents, generator),
        tool_service=ToolService(agents, tools),
    )
