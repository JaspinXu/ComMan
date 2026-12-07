from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from ..core.errors import InvalidInputError, UpstreamError, public_message
from ..core.limits import LIMITS
from ..core.logging import request_id
from ..domain.reply import ReplyDelta, ToolUse
from ..domain.run import RunEvent, RunEventType, RunRequest
from ..ports.llm import LLMProvider
from ..ports.repositories import Repository
from .sync import run_sync


def tool_summary(use: ToolUse) -> str:
    """One readable line for the transcript and archive, e.g. `计算器（18/(1-0.7)） → 60`."""
    label = use.label or use.name
    arguments = "，".join(str(value) for value in use.arguments.values() if str(value).strip())
    head = f"{label}（{arguments}）" if arguments else label
    first_line = use.result.strip().splitlines()[0].rstrip("：:") if use.result.strip() else ""
    if len(first_line) > 60:
        first_line = first_line[:59] + "…"
    return f"{head} → {first_line}" if first_line else head


class Orchestrator:
    def __init__(self, repository: Repository, provider: LLMProvider, timeout_seconds: float | None = None):
        self.repository = repository
        self.provider = provider
        self.timeout_seconds = timeout_seconds

    async def run(self, request: RunRequest) -> AsyncIterator[RunEvent]:
        agents = []
        for agent_id in request.agent_ids:
            agent = await run_sync(self.repository.get_agent, agent_id)
            if not agent:
                raise InvalidInputError(f"Unknown agent: {agent_id}")
            agents.append(agent)

        run_id = uuid4().hex
        model = request.model or self.provider.model
        if self.provider.name == "local-demo" and model != self.provider.model:
            raise InvalidInputError("The offline provider does not support model overrides")
        creation = asyncio.create_task(
            run_sync(self.repository.create_run, run_id, request.background, request.prompt, self.provider.name, model)
        )
        try:
            await asyncio.shield(creation)
        except asyncio.CancelledError:
            # A running thread cannot cancel its INSERT. Wait before updating it.
            try:
                await creation
            except Exception:
                logging.getLogger(__name__).exception("Cancelled run creation failed")
            else:
                await asyncio.shield(run_sync(self.repository.finish_run, run_id, "cancelled"))
            raise
        sequence = 0

        async def event(event_type: RunEventType, content: str, **kwargs: Any) -> RunEvent:
            nonlocal sequence
            sequence += 1
            item = RunEvent(
                run_id=run_id,
                sequence=sequence,
                type=event_type,
                content=content,
                created_at=datetime.now(timezone.utc),
                **kwargs,
            )
            return await run_sync(self.repository.add_event, item)

        deadline = asyncio.get_running_loop().time() + self.timeout_seconds if self.timeout_seconds else None
        finished = False
        try:
            yield await event(
                "status",
                f"收到新的提问，{len(agents)} 名 Agent 将依次回答。",
                metadata={"provider": self.provider.name, "model": model},
            )
            transcript = [
                {"agent_id": item.agent_id or "", "name": item.name, "content": item.content}
                for item in request.history[-LIMITS.run.history_orchestrator_keep :]
            ]
            transcript.append({"agent_id": "", "name": "用户", "content": request.prompt})
            generated_count = 0
            for order, agent in enumerate(agents, start=1):
                parts: list[str] = []
                chunks = self.provider.stream_group_reply(
                    agent, request.background, request.prompt, transcript, model=model
                )
                try:
                    while True:
                        remaining = max(0.0, deadline - asyncio.get_running_loop().time()) if deadline else None
                        try:
                            # In-task timeout: wait_for would run each step in its own task,
                            # which races with stream cancellation when the client disconnects.
                            async with asyncio.timeout(remaining):
                                chunk = await anext(chunks)
                        except StopAsyncIteration:
                            break
                        except TimeoutError as exc:
                            raise UpstreamError("Run exceeded its configured time budget") from exc
                        if isinstance(chunk, ReplyDelta):
                            parts.append(chunk.text)
                            # Deltas are a live preview; only the final message is persisted.
                            yield RunEvent(
                                run_id=run_id,
                                sequence=sequence + 1,
                                type="delta",
                                agent_id=agent.id,
                                agent_name=agent.name,
                                content=chunk.text,
                                created_at=datetime.now(timezone.utc),
                            )
                        else:
                            yield await event(
                                "tool",
                                tool_summary(chunk),
                                agent_id=agent.id,
                                agent_name=agent.name,
                                metadata={
                                    "tool": chunk.name,
                                    "arguments": chunk.arguments,
                                    "result": chunk.result,
                                    "ok": chunk.ok,
                                },
                            )
                finally:
                    await chunks.aclose()
                content = "".join(parts).strip()
                if not content:
                    raise UpstreamError("模型没有返回任何内容")
                transcript.append({"agent_id": agent.id, "name": agent.name, "content": content})
                generated_count += 1
                yield await event(
                    "message",
                    content,
                    agent_id=agent.id,
                    agent_name=agent.name,
                    metadata={"order": order, "role": agent.role, "can_respond_to_previous": order > 1},
                )
            await run_sync(self.repository.finish_run, run_id, "completed")
            finished = True
            yield await event("complete", "所有 Agent 已依次回答。", metadata={"message_count": generated_count})
        except Exception as exc:
            await run_sync(self.repository.finish_run, run_id, "failed")
            finished = True
            logging.getLogger(__name__).exception(
                "Run failed", extra={"run_id": run_id, "request_id": request_id.get()}
            )
            yield await event("error", public_message(exc))
        finally:
            if not finished:
                # Also covers cancellation and closing the stream between yields.
                await asyncio.shield(run_sync(self.repository.finish_run, run_id, "cancelled"))
