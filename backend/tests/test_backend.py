from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from backend.config import Settings
from backend.imagegen import ImageGenerationError, PortraitGenerator, portrait_prompt
from backend.main import create_app
from backend.models import ChatMessage, CustomAttribute, EnsembleMessage, RunRequest, StudioSettings
from backend.orchestrator import Orchestrator
from backend.providers import LocalDemoProvider, ProviderError, SoCLaaSProvider
from backend.repository import Repository
from backend.runtime import build_runtime
from backend.tools import ToolRegistry


class BackendTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.repository = Repository(Path(self.temp.name) / "test.db")
        self.repository.initialize()

    def tearDown(self) -> None:
        self.repository.close()
        self.temp.cleanup()

    def test_seed_and_agent_persistence(self) -> None:
        agents = self.repository.list_agents()
        self.assertEqual([agent.id for agent in agents], ["linxi", "chengye", "shenzhi"])
        self.assertEqual(agents[0].portrait_url, "/agent-images/linxi.webp")
        self.assertEqual(agents[0].custom_attributes[0].name, "沟通方式")
        updated = agents[0].model_copy(update={"role": "首席用户研究员"})
        self.repository.save_agent(updated)
        self.assertEqual(self.repository.get_agent("linxi").role, "首席用户研究员")

    def test_new_agent_can_be_created_and_listed(self) -> None:
        source = self.repository.get_agent("linxi")
        newcomer = source.model_copy(
            update={
                "id": "newcomer",
                "name": "新成员",
                "english_name": "NEWCOMER",
                "initials": "新",
                "role": "产品策略师",
            }
        )
        self.repository.save_agent(newcomer)
        self.assertEqual(self.repository.get_agent("newcomer").name, "新成员")
        self.assertEqual(len(self.repository.list_agents()), 4)

    def test_group_name_is_persisted(self) -> None:
        self.assertEqual(self.repository.get_studio_settings().group_name, "产品共创小组")
        self.repository.save_studio_settings(StudioSettings(groupName="跨学科研究团"))
        self.repository.initialize()
        self.assertEqual(self.repository.get_studio_settings().group_name, "跨学科研究团")

    def test_database_rename_preserves_existing_workspaces(self) -> None:
        root = Path(self.temp.name)
        with patch("backend.core.config.PROJECT_ROOT", root), patch.dict(os.environ, {}, clear=True):
            self.assertEqual(Settings.from_env().database_path, root / "data/ComMan.db")
            legacy = root / "data/comman_agents.db"
            repository = Repository(legacy)
            repository.initialize()
            repository.save_studio_settings(StudioSettings(groupName="Existing team"))
            selected = Settings.from_env().database_path
            self.assertEqual(selected, legacy)
            self.assertEqual(Repository(selected).get_studio_settings().group_name, "Existing team")
            (root / "data/persona_lab.db").touch()
            self.assertEqual(Settings.from_env().database_path, root / "data/persona_lab.db")
            (root / "data/ComMan.db").touch()
            self.assertEqual(Settings.from_env().database_path, root / "data/ComMan.db")

    def test_database_environment_aliases_and_precedence(self) -> None:
        root = Path(self.temp.name)
        with patch("backend.core.config.PROJECT_ROOT", root), patch.dict(os.environ, {}, clear=True):
            os.environ["PERSONA_LAB_DB"] = "old.db"
            self.assertEqual(Settings.from_env().database_path, root / "old.db")
            os.environ["COMMAN_AGENTS_DB"] = "previous.db"
            self.assertEqual(Settings.from_env().database_path, root / "previous.db")
            os.environ["COMMAN_DB"] = "current.db"
            self.assertEqual(Settings.from_env().database_path, root / "current.db")

    def test_agent_deletion_survives_restart_and_keeps_one_agent(self) -> None:
        self.assertTrue(self.repository.delete_agent("linxi"))
        self.assertIsNone(self.repository.get_agent("linxi"))
        self.repository.initialize()
        self.assertIsNone(self.repository.get_agent("linxi"))
        self.assertTrue(self.repository.delete_agent("chengye"))
        with self.assertRaises(ValueError):
            self.repository.delete_agent("shenzhi")
        self.assertIsNotNone(self.repository.get_agent("shenzhi"))

    def test_safe_calculator(self) -> None:
        tools = ToolRegistry()
        self.assertEqual(tools.execute("calculator", {"expression": "(12 + 3) * 2"}), "30")
        with self.assertRaises(ValueError):
            tools.execute("calculator", {"expression": "__import__('os').getcwd()"})

    def test_tool_permission_is_explicit(self) -> None:
        linxi = self.repository.get_agent("linxi")
        shenzhi = self.repository.get_agent("shenzhi")
        self.assertIn("calculator", linxi.tools)
        self.assertNotIn("calculator", shenzhi.tools)

    def test_application_factory_exposes_core_routes(self) -> None:
        settings = Settings(
            database_path=Path(self.temp.name) / "api.db",
            soclaas_base_url="https://soclaas-api.comp.nus.edu.sg/v1",
            soclaas_api_key=None,
            soclaas_model="qwen3.6:35b",
            request_timeout_seconds=5,
            imagegen_base_url="https://soclaas-api.comp.nus.edu.sg/v1",
            imagegen_api_key=None,
            imagegen_model="",
            agent_image_path=Path(self.temp.name) / "images",
        )
        with TestClient(create_app(build_runtime(settings))) as client:
            self.assertEqual(client.get("/api/health").status_code, 200)
            agents = client.get("/api/agents").json()
            self.assertEqual(len(agents), 3)
            self.assertEqual(client.get("/api/models").json()["provider"], "local-demo")
            self.assertEqual(client.get("/api/settings").json()["groupName"], "产品共创小组")
            saved_settings = client.put("/api/settings", json={"groupName": "用户自定义团队"})
            self.assertEqual(saved_settings.status_code, 200)
            self.assertEqual(saved_settings.json()["groupName"], "用户自定义团队")
            newcomer = {
                **agents[0],
                "id": "default-portrait-agent",
                "name": "默认头像人物",
                "portraitUrl": None,
                "portraitPrompt": None,
            }
            created = client.post("/api/agents", json=newcomer)
            self.assertEqual(created.status_code, 201)
            self.assertEqual(created.json()["portraitUrl"], "/agent-images/linxi.webp")

    def test_image_settings_reuse_soclaas_without_gpt_fallback(self) -> None:
        configured = {
            "SOCLAAS_API_KEY": "soc-key",
            "SOCLAAS_BASE_URL": "https://soc.example/v1",
            "SOCLAAS_MODEL": "qwen3.6:35b",
            "IMAGEGEN_MODEL": "qwen3.6:27b",
        }
        with patch.dict(os.environ, configured, clear=True):
            settings = Settings.from_env()
        self.assertEqual(settings.imagegen_api_key, "soc-key")
        self.assertEqual(settings.imagegen_base_url, "https://soc.example/v1")
        self.assertEqual(settings.imagegen_model, "qwen3.6:27b")

    def test_multi_agent_run_is_persisted(self) -> None:
        async def collect():
            orchestrator = Orchestrator(self.repository, LocalDemoProvider(ToolRegistry()))
            request = RunRequest(
                background="三位成员正在讨论一个尚未验证的新产品。",
                prompt="怎样验证需求？",
                agent_ids=["linxi", "chengye", "shenzhi"],
                history=[EnsembleMessage(speaker_type="user", name="用户", content="先从真实问题出发")],
            )
            return [event async for event in orchestrator.run(request)]

        events = asyncio.run(collect())
        self.assertEqual([event.type for event in events], ["status", "message", "message", "message", "complete"])
        run = self.repository.get_run(events[0].run_id)
        self.assertIsNotNone(run)
        self.assertEqual(run.status, "completed")
        self.assertEqual(run.background, "三位成员正在讨论一个尚未验证的新产品。")
        self.assertEqual(len(run.events), 5)
        self.assertIn("林溪", events[2].content)

    def test_model_override_reaches_provider_and_run_history(self) -> None:
        import httpx

        settings = Settings(
            database_path=Path(self.temp.name) / "provider.db",
            soclaas_base_url="https://provider.example/v1",
            soclaas_api_key="test",
            soclaas_model="default-model",
            request_timeout_seconds=5,
            imagegen_base_url="",
            imagegen_api_key=None,
            imagegen_model="",
            agent_image_path=Path(self.temp.name) / "images",
        )
        provider = SoCLaaSProvider(settings, ToolRegistry())
        client = AsyncMock()
        client.post.return_value = httpx.Response(200, json={"choices": [{"message": {"content": "reply"}}]})
        client.__aenter__.return_value = client

        async def collect(model):
            request = RunRequest(background="context", agent_ids=["linxi"], model=model)
            return [event async for event in Orchestrator(self.repository, provider).run(request)]

        import json

        with patch("backend.infrastructure.llm.http.httpx.AsyncClient", return_value=client):
            events = asyncio.run(collect("selected-model"))
            self.assertEqual(json.loads(client.post.call_args.kwargs["content"])["model"], "selected-model")
            self.assertEqual(self.repository.get_run(events[0].run_id).model, "selected-model")
            asyncio.run(collect(None))
            self.assertEqual(json.loads(client.post.call_args.kwargs["content"])["model"], "default-model")
        self.assertEqual(provider.model, "default-model")

    def test_closing_run_stream_marks_it_cancelled(self) -> None:
        async def close_stream():
            stream = Orchestrator(self.repository, LocalDemoProvider(ToolRegistry())).run(
                RunRequest(background="context", agent_ids=["linxi"])
            )
            first = await anext(stream)
            await stream.aclose()
            return first.run_id

        run = self.repository.get_run(asyncio.run(close_stream()))
        self.assertEqual(run.status, "cancelled")
        self.assertIsNotNone(run.completed_at)

    def test_cancelling_generation_marks_run_cancelled(self) -> None:
        async def cancel_generation():
            provider = LocalDemoProvider(ToolRegistry())
            started = asyncio.Event()

            async def slow_generate(*args, **kwargs):
                started.set()
                await asyncio.Event().wait()

            provider.generate = slow_generate
            stream = Orchestrator(self.repository, provider).run(RunRequest(background="context", agent_ids=["linxi"]))
            first = await anext(stream)
            task = asyncio.create_task(anext(stream))
            await started.wait()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            return first.run_id

        run = self.repository.get_run(asyncio.run(cancel_generation()))
        self.assertEqual(run.status, "cancelled")
        self.assertIsNotNone(run.completed_at)

    def test_provider_failure_is_persisted(self) -> None:
        async def collect():
            provider = LocalDemoProvider(ToolRegistry())
            provider.generate = AsyncMock(side_effect=ProviderError("provider unavailable"))
            request = RunRequest(background="context", agent_ids=["linxi"])
            return [event async for event in Orchestrator(self.repository, provider).run(request)]

        events = asyncio.run(collect())
        self.assertEqual([event.type for event in events], ["status", "error"])
        self.assertEqual(self.repository.get_run(events[0].run_id).status, "failed")

    def test_offline_model_override_is_rejected_without_creating_a_run(self) -> None:
        async def collect():
            request = RunRequest(background="context", agent_ids=["linxi"], model="live-model")
            return [
                event async for event in Orchestrator(self.repository, LocalDemoProvider(ToolRegistry())).run(request)
            ]

        with self.assertRaisesRegex(ValueError, "offline provider"):
            asyncio.run(collect())
        self.assertEqual(self.repository.list_runs(), [])

    def test_portrait_prompt_uses_full_persona(self) -> None:
        agent = self.repository.get_agent("linxi")
        agent = agent.model_copy(update={"custom_attributes": [CustomAttribute(name="语气", content="温和但直接")]})
        self.repository.save_agent(agent)
        prompt = portrait_prompt(agent)
        self.assertIn(agent.role, prompt)
        self.assertIn(agent.outfit, prompt)
        self.assertIn(agent.worldview, prompt)
        self.assertIn(agent.quote, prompt)
        self.assertIn(agent.traits[0], prompt)
        self.assertIn("语气: 温和但直接", prompt)
        loaded = self.repository.get_agent("linxi")
        self.assertEqual(loaded.custom_attributes, agent.custom_attributes)

    def test_image_generator_rejects_explicit_chat_only_model(self) -> None:
        settings = Settings(
            database_path=Path(self.temp.name) / "image.db",
            soclaas_base_url="https://soclaas-api.comp.nus.edu.sg/v1",
            soclaas_api_key="test-key",
            soclaas_model="qwen3.6:35b",
            request_timeout_seconds=5,
            imagegen_base_url="https://soclaas-api.comp.nus.edu.sg/v1",
            imagegen_api_key="test-key",
            imagegen_model="qwen3.6:27b",
            agent_image_path=Path(self.temp.name) / "images",
        )

        class FakeResponse:
            is_success = True

            @staticmethod
            def json():
                return {
                    "data": [
                        {
                            "id": "qwen3.6:27b",
                            "soclaas": {"capabilities": ["chat"]},
                        }
                    ]
                }

        class FakeClient:
            async def get(self, *_args, **_kwargs):
                return FakeResponse()

        generator = PortraitGenerator(settings)
        with self.assertRaisesRegex(ImageGenerationError, "不支持生图"):
            asyncio.run(generator._validate_model_capability(FakeClient(), {}))

    def test_direct_chat_stays_in_character(self) -> None:
        agent = self.repository.get_agent("chengye")
        provider = LocalDemoProvider(ToolRegistry())
        reply = asyncio.run(
            provider.direct_chat(agent, "这个方案可靠吗？", [ChatMessage(role="user", content="先看边界条件")])
        )
        self.assertIn(agent.role, reply)
        self.assertIn(agent.worldview, reply)


if __name__ == "__main__":
    unittest.main()
