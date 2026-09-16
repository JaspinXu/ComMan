from __future__ import annotations

import json
import logging
from typing import Any

import httpx

from ...core.config import Settings
from ...core.errors import UpstreamError
from ...core.limits import LIMITS
from ...domain.agent import AgentConfig
from ...domain.chat import ChatMessage
from ...ports.tools import ToolCatalog
from ..prompts.direct_prompt import direct_chat_system_prompt
from ..prompts.group_prompt import system_prompt
from .http import client_scope

logger = logging.getLogger(__name__)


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
                return data
        except (httpx.HTTPError, ValueError, TypeError, AttributeError) as exc:
            logger.warning("Listing SoC LaaS models failed", exc_info=True)
            raise UpstreamError("Unable to list SoC LaaS models") from exc

    async def _complete(
        self, messages: list[dict[str, str]], *, model: str | None, temperature: float, max_tokens: int
    ) -> str:
        payload = {
            "model": model or self.model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        try:
            async with client_scope(self.client, self.settings.request_timeout_seconds) as client:
                response = await client.post(
                    f"{self.settings.soclaas_base_url}/chat/completions",
                    headers=self._headers,
                    timeout=self.settings.request_timeout_seconds,
                    content=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                )
                self._raise(response)
                data = response.json()
        except httpx.TimeoutException as exc:
            raise UpstreamError(f"SoC LaaS 在 {self.settings.request_timeout_seconds:g} 秒内没有响应") from exc
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("SoC LaaS completion failed", exc_info=True)
            raise UpstreamError("无法连接 SoC LaaS") from exc
        try:
            content = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise UpstreamError("SoC LaaS returned an unexpected response shape") from exc
        if not isinstance(content, str):
            raise UpstreamError("SoC LaaS returned an unexpected response shape")
        return content.strip()

    async def generate(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[dict[str, str]],
        *,
        model: str | None = None,
    ) -> str:
        messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt(agent, background, self.tools)}]
        if transcript:
            context = "\n".join(
                f"{item['name']}：{item['content']}" for item in transcript[-LIMITS.run.history_provider_context :]
            )
            messages.append({"role": "user", "content": f"此前的连续对话（包括用户与其他 Agent）：\n{context}"})
        messages.append({"role": "user", "content": prompt})
        return await self._complete(
            messages, model=model, temperature=0.75, max_tokens=self.settings.group_reply_tokens
        )

    async def direct_chat(
        self, agent: AgentConfig, message: str, history: list[ChatMessage], *, model: str | None = None
    ) -> str:
        messages: list[dict[str, str]] = [{"role": "system", "content": direct_chat_system_prompt(agent, self.tools)}]
        messages.extend(
            {"role": item.role, "content": item.content} for item in history[-LIMITS.chat.history_provider_context :]
        )
        messages.append({"role": "user", "content": message})
        return await self._complete(
            messages, model=model, temperature=0.8, max_tokens=self.settings.direct_reply_tokens
        )

    @staticmethod
    def _raise(response: httpx.Response) -> None:
        if response.is_success:
            return
        # Upstream bodies can contain account details, so they are logged, not returned.
        logger.warning("SoC LaaS returned HTTP %s: %s", response.status_code, response.text[:500])
        raise UpstreamError(f"SoC LaaS returned HTTP {response.status_code}")
