from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Any

from ...domain.agent import AgentConfig
from ...domain.chat import ChatMessage
from ...domain.reply import ReplyChunk, ReplyDelta, collect_text
from ...ports.tools import ToolCatalog

CHUNK = 12


class LocalDemoProvider:
    """Deterministic offline provider for demos and tests; never presented as live AI."""

    name = "local-demo"
    is_live = False
    model = "persona-rule-engine"

    def __init__(self, tools: ToolCatalog):
        self.tools = tools

    @staticmethod
    def _lead_trait(agent: AgentConfig) -> str:
        return agent.traits[0] if agent.traits else "审慎"

    @staticmethod
    async def _chunks(text: str) -> AsyncGenerator[ReplyChunk, None]:
        for start in range(0, len(text), CHUNK):
            yield ReplyDelta(text[start : start + CHUNK])

    async def list_models(self) -> list[dict[str, Any]]:
        return [
            {"id": self.model, "owned_by": "ComMan", "description": "离线规则演示；配置 API Key 后自动切换 SoC LaaS。"}
        ]

    def stream_group_reply(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[dict[str, str]],
        *,
        model: str | None = None,
    ) -> AsyncGenerator[ReplyChunk, None]:
        previous_agent = next((item for item in reversed(transcript) if item.get("agent_id")), None)
        previous = (
            f"我想接着回应{previous_agent['name']}：{previous_agent['content'][:42]}……"
            if previous_agent
            else "这是我在这一轮首先关注的事情。"
        )
        trait = self._lead_trait(agent)
        return self._chunks(
            f"{previous} 作为{agent.role}，我会以“{trait}”为起点处理“{prompt}”。"
            f"结合共同背景“{background[:80]}”，我建议先建立一个可验证的判断，"
            f"再明确证据、负责人和下一步。我的原则是：{agent.worldview}"
        )

    def stream_direct_reply(
        self, agent: AgentConfig, message: str, history: list[ChatMessage], *, model: str | None = None
    ) -> AsyncGenerator[ReplyChunk, None]:
        context = f"你刚才提到“{history[-1].content[:36]}”，" if history else ""
        trait = self._lead_trait(agent)
        return self._chunks(
            f"{context}我会以{agent.role}的经验和“{trait}”的方式理解你的问题。"
            f"对于“{message}”，我目前最重要的判断是：{agent.worldview} "
            "如果你愿意，我们可以继续把目标、证据和下一步拆得更具体。"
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
