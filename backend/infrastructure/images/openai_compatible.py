from __future__ import annotations

import asyncio
import base64
import logging
from pathlib import Path
from urllib.parse import urlparse
from uuid import uuid4

import httpx

from ...core.config import Settings
from ...core.errors import ServiceUnavailableError
from ...domain.agent import AgentConfig
from ..llm.http import client_scope
from ..prompts.portrait_prompt import portrait_prompt
from .file_store import FileImageStore

logger = logging.getLogger(__name__)


class PortraitGenerator:
    name = "environment-image-provider"

    def __init__(self, settings: Settings, *, client: httpx.AsyncClient | None = None):
        self.settings = settings
        self.client = client
        self.store = FileImageStore(settings.agent_image_path)

    @property
    def configured(self) -> bool:
        return bool(self.settings.imagegen_base_url and self.settings.imagegen_api_key and self.settings.imagegen_model)

    async def _validate_model_capability(self, client: httpx.AsyncClient, headers: dict[str, str]) -> None:
        """Reject a model when its provider explicitly declares no image capability."""
        try:
            response = await client.get(
                f"{self.settings.imagegen_base_url}/models",
                headers=headers,
                timeout=self.settings.request_timeout_seconds,
            )
            if not response.is_success:
                return
            payload = response.json()
            models = payload.get("data", payload) if isinstance(payload, dict) else payload
            if not isinstance(models, list):
                return
            model = next(
                (item for item in models if isinstance(item, dict) and item.get("id") == self.settings.imagegen_model),
                None,
            )
            if not model:
                return
            provider_metadata = model.get("soclaas")
            capabilities = provider_metadata.get("capabilities") if isinstance(provider_metadata, dict) else None
            image_capabilities = {"image", "images", "image_generation"}
            if isinstance(capabilities, list) and not any(
                capability in image_capabilities for capability in capabilities
            ):
                capability_text = ", ".join(str(item) for item in capabilities) or "none"
                raise ServiceUnavailableError(
                    f"环境变量中的模型 {self.settings.imagegen_model} 不支持生图；"
                    f"服务端声明的能力为: {capability_text}。"
                    "请设置具备 image 能力的 IMAGEGEN_MODEL。"
                )
        except ServiceUnavailableError:
            raise
        except (httpx.HTTPError, TypeError, ValueError):
            # Some compatible image providers do not expose model metadata.
            return

    async def generate(self, agent: AgentConfig) -> AgentConfig:
        try:
            return await self._generate(agent)
        except ServiceUnavailableError:
            raise
        except (httpx.HTTPError, OSError, ValueError, TypeError) as exc:
            # The public message stays generic; operators still need the cause.
            logger.warning("Portrait generation failed for agent %s", agent.id, exc_info=True)
            raise ServiceUnavailableError("Unable to generate portrait") from exc

    async def _generate(self, agent: AgentConfig) -> AgentConfig:
        if not self.configured:
            raise ServiceUnavailableError(
                "生图配置不完整，请设置 IMAGEGEN_MODEL；地址和密钥默认复用 SOCLAAS_BASE_URL 与 SOCLAAS_API_KEY。"
            )

        prompt = portrait_prompt(agent)
        payload = {
            "model": self.settings.imagegen_model,
            "prompt": prompt,
            "size": self.settings.image_size,
            "quality": self.settings.image_quality,
        }
        headers = {
            "Authorization": f"Bearer {self.settings.imagegen_api_key}",
            "Content-Type": "application/json",
        }
        timeout = max(self.settings.request_timeout_seconds, self.settings.image_min_timeout)
        async with client_scope(self.client, timeout) as client:
            await self._validate_model_capability(client, headers)
            response = await client.post(
                f"{self.settings.imagegen_base_url}/images/generations", headers=headers, json=payload, timeout=timeout
            )
            if not response.is_success:
                logger.warning("ImageGen returned HTTP %s: %s", response.status_code, response.text[:500])
                raise ServiceUnavailableError(f"ImageGen returned HTTP {response.status_code}")
            try:
                item = response.json()["data"][0]
            except (KeyError, IndexError, TypeError, ValueError) as exc:
                raise ServiceUnavailableError("ImageGen 返回了无法识别的数据结构") from exc

            if not isinstance(item, dict):
                raise ServiceUnavailableError("ImageGen 返回了无法识别的数据结构")

            if item.get("b64_json"):
                # Some providers wrap base64 lines; strip whitespace, then decode strictly.
                image_bytes = base64.b64decode("".join(str(item["b64_json"]).split()), validate=True)
                suffix = ".png"
            elif item.get("url"):
                image_response = await client.get(item["url"], timeout=timeout)
                image_response.raise_for_status()
                image_bytes = image_response.content
                suffix = Path(urlparse(item["url"]).path).suffix or ".png"
            else:
                raise ServiceUnavailableError("ImageGen 未返回图片数据")

        portrait_url = await asyncio.to_thread(self.store.save, f"{agent.id}-{uuid4().hex}{suffix}", image_bytes)
        return agent.model_copy(update={"portrait_url": portrait_url, "portrait_prompt": prompt})
