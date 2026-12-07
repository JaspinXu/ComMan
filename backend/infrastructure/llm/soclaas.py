from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import AsyncGenerator, AsyncIterator
from typing import Any

import httpx

from ...core.config import Settings
from ...core.errors import UpstreamError
from ...core.limits import LIMITS
from ...domain.agent import AgentConfig
from ...domain.chat import ChatMessage
from ...domain.reply import ReplyChunk, ReplyDelta, ToolUse, collect_text
from ...ports.tools import ToolCatalog
from ..prompts.direct_prompt import direct_chat_system_prompt
from ..prompts.group_prompt import group_turn_message, system_prompt
from .http import client_scope

logger = logging.getLogger(__name__)

# Rounds in which the model may call tools before it must answer in text.
MAX_TOOL_ROUNDS = 3
# Model ids that are not chat models (embeddings, speech, rerankers, test aliases).
NON_CHAT_MODEL = re.compile(r"embed|rerank|bge|whisper|asr|tts|^x-test", re.IGNORECASE)
THINK_OPEN, THINK_CLOSE = "<think>", "</think>"


class ToolsRejected(UpstreamError):
    """The gateway refused a request because it carried tool definitions (HTTP 400)."""


def _object_arguments(raw: str) -> str:
    """Arguments to echo back to the model: the model's own JSON object, or `{}` if it was malformed."""
    try:
        return raw if isinstance(json.loads(raw or "{}"), dict) else "{}"
    except ValueError:
        return "{}"


def _partial_suffix(text: str, marker: str) -> int:
    """Length of the longest suffix of `text` that could start `marker`."""
    for size in range(min(len(marker) - 1, len(text)), 0, -1):
        if marker.startswith(text[-size:]):
            return size
    return 0


class ReplyCleaner:
    """Removes inline <think> blocks and a leading "Name：" label from streamed text."""

    def __init__(self, name: str):
        self.prefix = re.compile(rf"^\s*(?:\*\*|【|\[)?\s*{re.escape(name)}\s*(?:\*\*|】|\])?\s*[：:]\s*")
        self.hold = len(name) + 6
        self.buffer = ""
        self.pending = ""
        self.started = False
        self.in_think = False

    def feed(self, text: str) -> str:
        self.buffer += text
        out = ""
        while True:
            if self.in_think:
                end = self.buffer.find(THINK_CLOSE)
                if end < 0:
                    self.buffer = self.buffer[-(len(THINK_CLOSE) - 1) :]
                    return out
                self.buffer = self.buffer[end + len(THINK_CLOSE) :]
                self.in_think = False
                continue
            start = self.buffer.find(THINK_OPEN)
            if start >= 0:
                out += self._visible(self.buffer[:start])
                self.buffer = self.buffer[start + len(THINK_OPEN) :]
                self.in_think = True
                continue
            keep = _partial_suffix(self.buffer, THINK_OPEN)
            ready, self.buffer = self.buffer[: len(self.buffer) - keep], self.buffer[len(self.buffer) - keep :]
            return out + self._visible(ready)

    def flush(self) -> str:
        rest = "" if self.in_think else self.buffer
        self.buffer = ""
        return self._visible(rest, final=True)

    def _visible(self, text: str, final: bool = False) -> str:
        if self.started:
            return text
        self.pending += text
        head = self.pending.lstrip()
        if not head or (len(head) < self.hold and "\n" not in head and not final):
            return ""
        self.started = True
        self.pending = ""
        return self.prefix.sub("", head, count=1)


class SoCLaaSProvider:
    name = "soclaas"
    is_live = True

    def __init__(self, settings: Settings, tools: ToolCatalog, *, client: httpx.AsyncClient | None = None):
        if not settings.soclaas_api_key:
            raise ValueError("SOCLAAS_API_KEY is required")
        self.settings = settings
        self.client = client
        self.tools = tools
        self.model = settings.soclaas_model
        # Models whose gateway rejected tool definitions; they get plain completions.
        self._toolless_models: set[str] = set()

    @property
    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.settings.soclaas_api_key}", "Content-Type": "application/json"}

    async def list_models(self) -> list[dict[str, Any]]:
        try:
            async with client_scope(self.client, self.settings.request_timeout_seconds) as client:
                response = await client.get(
                    f"{self.settings.soclaas_base_url}/models",
                    headers=self._headers,
                    timeout=self.settings.request_timeout_seconds,
                )
                self._raise(response)
                data = response.json().get("data", [])
                if not isinstance(data, list) or any(not isinstance(item, dict) for item in data):
                    raise UpstreamError("SoC LaaS returned an unexpected response shape")
                return [item for item in data if not NON_CHAT_MODEL.search(str(item.get("id", "")))]
        except (httpx.HTTPError, ValueError, TypeError, AttributeError) as exc:
            logger.warning("Listing SoC LaaS models failed", exc_info=True)
            raise UpstreamError("Unable to list SoC LaaS models") from exc

    async def _stream_round(
        self, payload: dict[str, Any], cleaner: ReplyCleaner, calls: dict[int, dict[str, str]], state: dict[str, Any]
    ) -> AsyncIterator[ReplyDelta]:
        """One completion request; yields visible text and collects tool calls into `calls`."""
        async with client_scope(self.client, self.settings.request_timeout_seconds) as client:
            async with client.stream(
                "POST",
                f"{self.settings.soclaas_base_url}/chat/completions",
                headers=self._headers,
                timeout=self.settings.request_timeout_seconds,
                content=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            ) as response:
                if not response.is_success:
                    await response.aread()
                    if response.status_code == 400 and "tools" in payload:
                        logger.warning("SoC LaaS rejected tool definitions: %s", response.text[:300])
                        raise ToolsRejected("SoC LaaS returned HTTP 400")
                    self._raise(response)
                if "text/event-stream" not in response.headers.get("content-type", ""):
                    # Some gateways ignore `stream`; accept a complete JSON response.
                    await response.aread()
                    choice = response.json()["choices"][0]
                    message = choice.get("message") or {}
                    self._absorb(message, calls)
                    state["finish"] = choice.get("finish_reason")
                    text = cleaner.feed(message.get("content") or "")
                    if text:
                        yield ReplyDelta(text)
                    return
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    chunk = json.loads(data)
                    if not isinstance(chunk, dict):
                        continue
                    for choice in chunk.get("choices") or []:
                        delta = choice.get("delta") or {}
                        self._absorb(delta, calls)
                        if choice.get("finish_reason"):
                            state["finish"] = choice["finish_reason"]
                        text = cleaner.feed(delta.get("content") or "")
                        if text:
                            yield ReplyDelta(text)

    @staticmethod
    def _absorb(delta: dict[str, Any], calls: dict[int, dict[str, str]]) -> None:
        for call in delta.get("tool_calls") or []:
            if not isinstance(call, dict):
                continue
            # Calls are keyed by `index`. Gateways that omit it start a new call with a
            # new `id` and continue the latest call with fragments that carry no id.
            if isinstance(call.get("index"), int):
                key = call["index"]
            elif call.get("id"):
                key = next((k for k, slot in calls.items() if slot["id"] == call["id"]), len(calls))
            else:
                key = max(calls) if calls else 0
            slot = calls.setdefault(key, {"id": "", "name": "", "arguments": ""})
            function = call.get("function") or {}
            slot["id"] = call.get("id") or slot["id"]
            slot["name"] += function.get("name") or ""
            slot["arguments"] += function.get("arguments") or ""

    async def _run_tool(self, agent: AgentConfig, name: str, raw_arguments: str) -> ToolUse:
        label = self.tools.label(name)
        try:
            arguments = json.loads(raw_arguments or "{}")
            if not isinstance(arguments, dict):
                raise ValueError("arguments must be an object")
        except ValueError:
            return ToolUse(name=name, arguments={}, result="工具参数不是合法的 JSON 对象", ok=False, label=label)
        if name not in agent.tools:
            return ToolUse(name=name, arguments=arguments, result="该人物没有这个工具的权限", ok=False, label=label)
        try:
            result = await asyncio.to_thread(self.tools.execute, name, arguments)
        except (KeyError, ValueError, ArithmeticError) as exc:
            return ToolUse(name=name, arguments=arguments, result=f"工具调用失败：{exc}", ok=False, label=label)
        except Exception:
            # A failing tool must not sink the reply; the model is told and can answer without it.
            logger.warning("Tool %s failed", name, exc_info=True)
            return ToolUse(name=name, arguments=arguments, result="工具调用失败：内部错误", ok=False, label=label)
        return ToolUse(name=name, arguments=arguments, result=result, label=label)

    async def _stream_reply(
        self, agent: AgentConfig, messages: list[dict[str, Any]], *, model: str | None, temperature: float, max_tokens: int
    ) -> AsyncGenerator[ReplyChunk, None]:
        chosen = model or self.model
        specs = [] if chosen in self._toolless_models else self.tools.function_specs(agent.tools)
        cleaner = ReplyCleaner(agent.name)
        produced = False
        round_index = 0
        try:
            while True:
                payload: dict[str, Any] = {
                    "model": chosen,
                    "messages": messages,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "stream": True,
                }
                if specs:
                    payload["tools"] = specs
                    # The last round must answer in text.
                    payload["tool_choice"] = "auto" if round_index < MAX_TOOL_ROUNDS else "none"
                calls: dict[int, dict[str, str]] = {}
                state: dict[str, Any] = {}
                round_text = []
                try:
                    async for delta in self._stream_round(payload, cleaner, calls, state):
                        produced = True
                        round_text.append(delta.text)
                        yield delta
                except ToolsRejected:
                    if round_index > 0:
                        raise
                    # This model cannot take tools: answer without them from now on.
                    self._toolless_models.add(chosen)
                    specs = []
                    continue
                if not calls or round_index == MAX_TOOL_ROUNDS:
                    break
                ordered = [calls[index] for index in sorted(calls)]
                messages = [
                    *messages,
                    {
                        "role": "assistant",
                        "content": "".join(round_text) or None,
                        "tool_calls": [
                            {
                                "id": call["id"] or f"call_{position}",
                                "type": "function",
                                "function": {"name": call["name"], "arguments": _object_arguments(call["arguments"])},
                            }
                            for position, call in enumerate(ordered)
                        ],
                    },
                ]
                for position, call in enumerate(ordered):
                    use = await self._run_tool(agent, call["name"], call["arguments"])
                    yield use
                    messages.append(
                        {"role": "tool", "tool_call_id": call["id"] or f"call_{position}", "content": use.result}
                    )
                round_index += 1
            tail = cleaner.flush()
            if tail:
                produced = True
                yield ReplyDelta(tail)
        except httpx.TimeoutException as exc:
            raise UpstreamError(f"SoC LaaS 在 {self.settings.request_timeout_seconds:g} 秒内没有响应") from exc
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
            logger.warning("SoC LaaS completion failed", exc_info=True)
            raise UpstreamError("无法连接 SoC LaaS") from exc
        if not produced:
            if state.get("finish") == "length":
                raise UpstreamError("模型的思考过程用完了输出上限，没有给出回复；请调大 token 上限或换一个模型")
            raise UpstreamError("模型没有返回任何内容")

    def stream_group_reply(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[dict[str, str]],
        *,
        model: str | None = None,
    ) -> AsyncGenerator[ReplyChunk, None]:
        context = transcript[-LIMITS.run.history_provider_context :]
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": system_prompt(agent, background, self.tools)},
            {"role": "user", "content": group_turn_message(agent, prompt, context)},
        ]
        return self._stream_reply(
            agent, messages, model=model, temperature=0.8, max_tokens=self.settings.group_reply_tokens
        )

    def stream_direct_reply(
        self, agent: AgentConfig, message: str, history: list[ChatMessage], *, model: str | None = None
    ) -> AsyncGenerator[ReplyChunk, None]:
        messages: list[dict[str, Any]] = [{"role": "system", "content": direct_chat_system_prompt(agent, self.tools)}]
        messages.extend(
            {"role": item.role, "content": item.content} for item in history[-LIMITS.chat.history_provider_context :]
        )
        messages.append({"role": "user", "content": message})
        return self._stream_reply(
            agent, messages, model=model, temperature=0.8, max_tokens=self.settings.direct_reply_tokens
        )

    async def generate(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[dict[str, str]],
        *,
        model: str | None = None,
    ) -> str:
        return await collect_text(self.stream_group_reply(agent, background, prompt, transcript, model=model))

    async def direct_chat(
        self, agent: AgentConfig, message: str, history: list[ChatMessage], *, model: str | None = None
    ) -> str:
        return await collect_text(self.stream_direct_reply(agent, message, history, model=model))

    @staticmethod
    def _raise(response: httpx.Response) -> None:
        if response.is_success:
            return
        # Upstream bodies can contain account details, so they are logged, not returned.
        logger.warning("SoC LaaS returned HTTP %s: %s", response.status_code, response.text[:500])
        raise UpstreamError(f"SoC LaaS returned HTTP {response.status_code}")
