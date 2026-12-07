"""Streamed replies: SSE parsing, the tool-call loop, reply cleanup, recall and the chat stream route."""

from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from backend.application.run_service import tool_summary
from backend.config import Settings
from backend.core.errors import UpstreamError
from backend.domain.reply import ReplyDelta, ToolUse
from backend.domain.run import RunEvent
from backend.infrastructure.llm.soclaas import ReplyCleaner
from backend.main import create_app
from backend.providers import SoCLaaSProvider
from backend.repository import Repository
from backend.runtime import build_runtime
from backend.seed import SEED_AGENTS
from backend.tools import ToolRegistry

LINXI = SEED_AGENTS[0]  # has the calculator
SHENZHI = SEED_AGENTS[2]  # does not


def sse(*chunks: dict) -> httpx.Response:
    body = "".join(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n" for chunk in chunks) + "data: [DONE]\n\n"
    return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body.encode("utf-8"))


def delta(**fields) -> dict:
    finish = fields.pop("finish", None)
    return {"choices": [{"delta": fields, "finish_reason": finish}]}


def settings(root: str, **overrides) -> Settings:
    values = dict(
        database_path=Path(root) / "stream.db",
        soclaas_base_url="https://provider.example/v1",
        soclaas_api_key="test",
        soclaas_model="test-model",
        request_timeout_seconds=5,
        imagegen_base_url="",
        imagegen_api_key=None,
        imagegen_model="",
        agent_image_path=Path(root) / "images",
    )
    values.update(overrides)
    return Settings(**values)


class ReplyCleanerTest(unittest.TestCase):
    def clean(self, name: str, pieces: list[str]) -> str:
        cleaner = ReplyCleaner(name)
        return "".join(cleaner.feed(piece) for piece in pieces) + cleaner.flush()

    def test_strips_think_blocks_split_across_chunks(self) -> None:
        self.assertEqual(self.clean("林溪", ["<thi", "nk>先想想</th", "ink>结论是", "先访谈。"]), "结论是先访谈。")

    def test_strips_a_leading_name_label_in_any_common_form(self) -> None:
        for pieces in (["林", "溪：", "先访谈"], ["**林溪**: 先访谈"], ["【林溪】：先访谈"]):
            with self.subTest(pieces=pieces):
                self.assertEqual(self.clean("林溪", pieces), "先访谈")

    def test_keeps_the_name_when_it_is_not_a_label(self) -> None:
        self.assertEqual(self.clean("林溪", ["林溪觉得", "可以"]), "林溪觉得可以")

    def test_short_reply_survives_the_prefix_hold(self) -> None:
        self.assertEqual(self.clean("林溪", ["好"]), "好")


class ToolLoopTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.sent: list[dict] = []

    def tearDown(self) -> None:
        self.temp.cleanup()

    def collect(self, provider: SoCLaaSProvider, agent=LINXI) -> list:
        async def run() -> list:
            async with httpx.AsyncClient(transport=httpx.MockTransport(self.respond)) as client:
                provider.client = client
                return [chunk async for chunk in provider.stream_group_reply(agent, "背景", "算一下", [])]

        return asyncio.run(run())

    def respond(self, request: httpx.Request) -> httpx.Response:
        self.sent.append(json.loads(request.content))
        return self.replies.pop(0)

    def test_calls_a_tool_then_answers_with_its_result(self) -> None:
        # Tool-call arguments arrive in fragments that must be joined by index.
        self.replies = [
            sse(
                delta(tool_calls=[{"index": 0, "id": "c1", "function": {"name": "calculator", "arguments": '{"expr'}}]),
                delta(tool_calls=[{"index": 0, "function": {"arguments": 'ession": "12*5"}'}}], finish="tool_calls"),
            ),
            sse(delta(content="一共 "), delta(content="60。", finish="stop")),
        ]
        chunks = self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry()))
        self.assertEqual(chunks[0], ToolUse(name="calculator", arguments={"expression": "12*5"}, result="60", label="计算器"))
        self.assertEqual("".join(c.text for c in chunks if isinstance(c, ReplyDelta)), "一共 60。")
        first, second = self.sent
        self.assertTrue(first["stream"])
        self.assertIn("calculator", [spec["function"]["name"] for spec in first["tools"]])
        self.assertEqual(first["tool_choice"], "auto")
        self.assertEqual(second["messages"][-2]["tool_calls"][0]["function"]["arguments"], '{"expression": "12*5"}')
        self.assertEqual(second["messages"][-1], {"role": "tool", "tool_call_id": "c1", "content": "60"})

    def test_refuses_a_tool_the_agent_was_not_given(self) -> None:
        self.replies = [
            sse(delta(tool_calls=[{"index": 0, "id": "c1", "function": {"name": "calculator", "arguments": "{}"}}])),
            sse(delta(content="我不算了。")),
        ]
        chunks = self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry()), agent=SHENZHI)
        self.assertFalse(chunks[0].ok)
        self.assertIn("没有这个工具的权限", chunks[0].result)
        self.assertNotIn("calculator", [spec["function"]["name"] for spec in self.sent[0]["tools"]])

    def test_a_reasoning_model_out_of_tokens_gets_a_clear_error(self) -> None:
        self.replies = [sse(delta(reasoning_content="想了很久", finish="length"))]
        with self.assertRaisesRegex(UpstreamError, "输出上限"):
            self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry()))

    def test_accepts_a_gateway_that_ignores_stream(self) -> None:
        self.replies = [httpx.Response(200, json={"choices": [{"message": {"content": "林溪：完整回复"}, "finish_reason": "stop"}]})]
        chunks = self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry()))
        self.assertEqual("".join(c.text for c in chunks), "完整回复")

    def test_a_model_that_rejects_tools_answers_without_them_from_then_on(self) -> None:
        provider = SoCLaaSProvider(settings(self.temp.name), ToolRegistry())
        self.replies = [httpx.Response(400, json={"error": "model does not support tools"}), sse(delta(content="直接回答。"))]
        self.assertEqual("".join(c.text for c in self.collect(provider)), "直接回答。")
        self.replies = [sse(delta(content="还是直接回答。"))]
        self.collect(provider)
        self.assertEqual(["tools" in sent for sent in self.sent], [True, False, False])

    def test_calls_without_index_are_split_by_id_and_bad_arguments_are_not_echoed(self) -> None:
        self.replies = [
            sse(
                delta(tool_calls=[{"id": "a", "function": {"name": "calculator", "arguments": '{"expression": '}}]),
                delta(tool_calls=[{"function": {"arguments": '"1+1"}'}}]),
                delta(tool_calls=[{"id": "b", "function": {"name": "current_time", "arguments": "{oops"}}]),
            ),
            sse(delta(content="好了。")),
        ]
        chunks = self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry()))
        tools = [c for c in chunks if isinstance(c, ToolUse)]
        self.assertEqual([(t.name, t.ok) for t in tools], [("calculator", True), ("current_time", False)])
        echoed = [call["function"]["arguments"] for call in self.sent[1]["messages"][-3]["tool_calls"]]
        self.assertEqual(echoed, ['{"expression": "1+1"}', "{}"])

    def test_a_crashing_tool_becomes_a_failed_tool_result(self) -> None:
        def broken(_query: str, _limit: int) -> list:
            raise RuntimeError("disk on fire")

        self.replies = [
            sse(delta(tool_calls=[{"index": 0, "id": "m", "function": {"name": "memory", "arguments": '{"query": "留存"}'}}])),
            sse(delta(content="想不起来了。")),
        ]
        chunks = self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry(recall=broken)), agent=SHENZHI)
        self.assertEqual((chunks[0].ok, chunks[0].result), (False, "工具调用失败：内部错误"))
        self.assertNotIn("disk on fire", self.sent[1]["messages"][-1]["content"])

    def test_a_null_message_is_an_upstream_error_not_a_crash(self) -> None:
        self.replies = [httpx.Response(200, json={"choices": [{"message": None, "finish_reason": "stop"}]})]
        with self.assertRaisesRegex(UpstreamError, "没有返回任何内容"):
            self.collect(SoCLaaSProvider(settings(self.temp.name), ToolRegistry()))


class RecallAndSummaryTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.repository = Repository(Path(self.temp.name) / "recall.db")
        self.repository.initialize()
        self.repository.create_run("r1", "背景", "怎么定价？", "local-demo", "m")
        now = datetime.now(timezone.utc)
        for sequence, (name, content) in enumerate(
            [("林溪", "定价要看留存"), ("程野", "留存先于增长"), ("沈知", "100% 的人都说贵")], start=1
        ):
            self.repository.add_event(
                RunEvent(run_id="r1", sequence=sequence, type="message", agent_id=name, agent_name=name, content=content, created_at=now)
            )

    def tearDown(self) -> None:
        self.repository.close()
        self.temp.cleanup()

    def test_ranks_replies_matching_more_keywords_first(self) -> None:
        hits = self.repository.search_messages("定价，留存")
        self.assertEqual([hit["content"] for hit in hits], ["定价要看留存", "留存先于增长"])
        self.assertEqual(hits[0]["prompt"], "怎么定价？")

    def test_like_wildcards_in_the_query_are_literal(self) -> None:
        self.assertEqual([hit["agent_name"] for hit in self.repository.search_messages("100%")], ["沈知"])
        self.assertEqual(self.repository.search_messages("_"), [])

    def test_memory_tool_reports_hits_and_misses(self) -> None:
        tools = ToolRegistry(recall=self.repository.search_messages)
        self.assertTrue(tools.execute("memory", {"query": "留存"}).startswith("找到 2 条相关的过去发言"))
        self.assertIn("没有找到", tools.execute("memory", {"query": "融资"}))

    def test_tool_summary_is_one_readable_line(self) -> None:
        use = ToolUse(name="memory", arguments={"query": "留存"}, result="找到 2 条相关的过去发言：\n- …", label="翻看记录")
        self.assertEqual(tool_summary(use), "翻看记录（留存） → 找到 2 条相关的过去发言")
        self.assertEqual(tool_summary(ToolUse(name="current_time", result="x" * 80, label="查看时间")), "查看时间 → " + "x" * 59 + "…")


class ChatStreamRouteTest(unittest.TestCase):
    def test_streams_deltas_then_the_full_reply(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            local = settings(root, soclaas_api_key=None)
            with TestClient(create_app(build_runtime(local))) as client:
                response = client.post("/api/agents/linxi/chat/stream", json={"message": "先验证什么？", "history": []})
                self.assertEqual(response.headers["content-type"], "application/x-ndjson")
                events = [json.loads(line) for line in response.text.splitlines()]
                self.assertEqual(events[-1]["type"], "reply")
                self.assertEqual(events[-1]["metadata"]["agent_name"], "林溪")
                streamed = "".join(event["content"] for event in events if event["type"] == "delta")
                self.assertEqual(streamed.strip(), events[-1]["content"])
                self.assertEqual(client.post("/api/agents/nobody/chat/stream", json={"message": "hi"}).status_code, 404)


if __name__ == "__main__":
    unittest.main()
