import asyncio
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend.config import Settings
from backend.imagegen import ImageGenerationError, PortraitGenerator
from backend.infrastructure.db.connection import utc_now
from backend.main import create_app
from backend.models import RunEvent, RunRequest
from backend.orchestrator import Orchestrator
from backend.providers import ProviderError, SoCLaaSProvider
from backend.runtime import build_runtime
from backend.tests.contract.support import RUN_REQUEST, ContractTestCase, persisted, raising_stream, slow_stream
from backend.tools import ToolRegistry


class HardeningTest(ContractTestCase):
    def test_calculator_rejects_syntax_and_bounded_power(self):
        for expression in ["1+", "2**65", "1000001**2", "1e101", "9**65", "+".join(["1"] * 40)]:
            with self.subTest(expression=expression), self.assertRaises(ValueError):
                ToolRegistry().execute("calculator", {"expression": expression})

    def test_delete_succeeds_when_portrait_cleanup_fails(self):
        agent = self.runtime.repository.get_agent("linxi")
        self.runtime.repository.save_agent(agent.model_copy(update={"portrait_url": "/api/agent-images/linxi.png"}))
        self.runtime.settings.agent_image_path.mkdir(parents=True)
        (self.runtime.settings.agent_image_path / "linxi.png").write_bytes(b"image")
        with patch.object(Path, "unlink", side_effect=PermissionError("private path")):
            response = self.client.delete("/api/agents/linxi")
        self.assertEqual(response.status_code, 204)
        self.assertIsNone(self.runtime.repository.get_agent("linxi"))

    def test_stream_sanitizes_programming_and_database_errors(self):
        for method in ["stream_group_reply", "create_run"]:
            target = self.runtime.provider if method == "stream_group_reply" else self.runtime.repository
            failure = RuntimeError("SECRET server path")
            effect = raising_stream(failure) if method == "stream_group_reply" else failure
            with patch.object(target, method, side_effect=effect):
                response = self.client.post("/api/runs", json=RUN_REQUEST)
            events = [json.loads(line) for line in response.content.splitlines()]
            self.assertEqual(events[-1]["type"], "error")
            self.assertNotIn("SECRET", response.text)

    def test_http_internal_errors_are_not_upstream_or_exposed(self):
        with TestClient(self.app, raise_server_exceptions=False) as client:
            with patch.object(self.runtime.provider, "direct_chat", side_effect=RuntimeError("SECRET")):
                response = client.post("/api/agents/linxi/chat", json={"message": "hi"})
            self.assertEqual(response.status_code, 500)
            self.assertEqual(response.json()["detail"], "Internal server error")
            self.assertIn("request_id", response.json())

    def test_event_pagination_keeps_default_full_response(self):
        streamed = self.client.post("/api/runs", json=RUN_REQUEST).content.splitlines()
        events = persisted([json.loads(line) for line in streamed])
        url = "/api/runs/" + events[0]["run_id"]
        self.assertEqual(self.client.get(url).json()["events"], events)
        self.assertEqual(self.client.get(url + "?after_sequence=1&limit=2").json()["events"], events[1:3])

    def test_database_concurrent_writes_and_connection_reuse(self):
        repo = self.runtime.repository

        def update(index):
            agent = repo.get_agent("linxi")
            repo.save_agent(agent.model_copy(update={"quote": str(index)}))
            with repo.connect() as first:
                with repo.connect() as second:
                    self.assertIs(first, second)
                    self.assertEqual(first.execute("PRAGMA busy_timeout").fetchone()[0], 5000)

        with ThreadPoolExecutor(max_workers=20) as pool:
            list(pool.map(update, range(60)))

    def test_optional_token_and_rate_limit(self):
        settings = replace(self.runtime.settings, api_token="test-token", rate_limit_per_minute=1)
        with TestClient(create_app(build_runtime(settings))) as client:
            self.assertEqual(client.get("/api/agents").status_code, 200)
            self.assertEqual(client.post("/api/runs", json=RUN_REQUEST).status_code, 401)
            headers = {"Authorization": "Bearer test-token"}
            self.assertEqual(client.post("/api/runs", json=RUN_REQUEST, headers=headers).status_code, 200)
            self.assertEqual(client.post("/api/runs", json=RUN_REQUEST, headers=headers).status_code, 429)

    def test_seeds_and_tools_match_shared_contract(self):
        shared = Path(__file__).resolve().parents[2] / "shared"
        self.assertEqual(
            self.client.get("/api/agents").json(), json.loads((shared / "seed-agents.json").read_text(encoding="utf-8"))
        )
        self.assertEqual(
            self.runtime.tools.manifests(), json.loads((shared / "tools.json").read_text(encoding="utf-8"))
        )

    def test_twenty_thread_event_and_agent_writes_are_complete(self):
        repo = self.runtime.repository
        repo.create_run("concurrency", "b", "p", "local-demo", "model")
        barrier = threading.Barrier(20)

        def write(index):
            barrier.wait(timeout=10)
            repo.add_event(
                RunEvent(
                    run_id="concurrency", sequence=index + 1, type="message", content=str(index), created_at=utc_now()
                )
            )
            agent = repo.get_agent("linxi")
            repo.save_agent(agent.model_copy(update={"quote": str(index)}))

        with ThreadPoolExecutor(max_workers=20) as pool:
            list(pool.map(write, range(20)))
        self.assertEqual(len(repo.get_run("concurrency").events), 20)

    def test_run_repository_io_never_blocks_event_loop(self):
        original = self.runtime.repository.get_agent

        async def collect():
            ticks = []

            async def heartbeat():
                for _ in range(10):
                    await asyncio.sleep(0.005)
                    ticks.append(True)

            def slow_get(agent_id):
                time.sleep(0.1)
                return original(agent_id)

            task = asyncio.create_task(heartbeat())
            with patch.object(self.runtime.repository, "get_agent", side_effect=slow_get):
                stream = self.runtime.orchestrator.run(RunRequest(background="context", agent_ids=["linxi"]))
                await anext(stream)
                self.assertGreater(len(ticks), 0)
                await stream.aclose()
            await task

        asyncio.run(collect())

    def test_run_time_budget_persists_failure(self):
        async def collect():
            with patch.object(self.runtime.provider, "stream_group_reply", side_effect=slow_stream(seconds=1)):
                service = Orchestrator(self.runtime.repository, self.runtime.provider, timeout_seconds=0.01)
                return [event async for event in service.run(RunRequest(background="context", agent_ids=["linxi"]))]

        events = asyncio.run(collect())
        self.assertEqual([event.type for event in events], ["status", "error"])
        self.assertEqual(self.runtime.repository.get_run(events[0].run_id).status, "failed")

    def test_retention_cascades_events_and_preserves_active_runs(self):
        repo = self.runtime.repository
        for run_id in ["old", "active", "recent"]:
            repo.create_run(run_id, "b", "p", "demo", "demo")
            repo.add_event(RunEvent(run_id=run_id, sequence=1, type="status", content="x", created_at=utc_now()))
        repo.finish_run("old", "completed")
        repo.finish_run("recent", "completed")
        with repo.connect() as db:
            db.execute(
                "UPDATE runs SET created_at=? WHERE id IN ('old','active')",
                ((utc_now() - timedelta(days=10)).isoformat(),),
            )
        self.assertEqual(repo.delete_runs_before(utc_now() - timedelta(days=5)), 1)
        self.assertIsNone(repo.get_run("old"))
        self.assertIsNotNone(repo.get_run("active"))
        self.assertIsNotNone(repo.get_run("recent"))
        with repo.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM run_events WHERE run_id='old'").fetchone()[0], 0)

    def test_image_failures_are_typed_and_sanitized(self):
        settings = replace(self.runtime.settings, imagegen_api_key="key", imagegen_model="image")

        async def check(payload, *, download_error=False, write_error=False):
            def handler(request):
                if request.url.path.endswith("/models"):
                    return httpx.Response(200, json={"data": []})
                if request.url.path.endswith("/generations"):
                    return httpx.Response(200, json={"data": [payload]})
                if download_error:
                    return httpx.Response(500, text="SECRET")
                return httpx.Response(200, content=b"png")

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                generator = PortraitGenerator(settings, client=client)
                with self.assertRaises(ImageGenerationError) as error:
                    if write_error:
                        with patch.object(Path, "write_bytes", side_effect=OSError("SECRET")):
                            await generator.generate(self.runtime.repository.get_agent("linxi"))
                    else:
                        await generator.generate(self.runtime.repository.get_agent("linxi"))
                self.assertNotIn("SECRET", str(error.exception))

        asyncio.run(check({"b64_json": "!!!"}))
        asyncio.run(check(None))
        asyncio.run(check({"url": "https://images.invalid/fail.png"}, download_error=True))
        asyncio.run(check({"b64_json": "aW1hZ2U="}, write_error=True))

    def test_provider_models_transport_errors_are_typed(self):
        settings = replace(self.runtime.settings, soclaas_api_key="key")

        async def collect():
            def handler(request):
                raise httpx.ConnectError("SECRET", request=request)

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                provider = SoCLaaSProvider(settings, ToolRegistry(), client=client)
                with self.assertRaises(ProviderError) as error:
                    await provider.list_models()
                self.assertNotIn("SECRET", str(error.exception))

        asyncio.run(collect())

    def test_config_names_invalid_environment_variable(self):
        for variable, value in [
            ("SOCLAAS_TIMEOUT", "0"),
            ("COMMAN_RUN_TIMEOUT", "nan"),
            ("SOCLAAS_BASE_URL", "ftp://host"),
            ("COMMAN_RATE_LIMIT_PER_MINUTE", "0"),
        ]:
            with (
                self.subTest(variable=variable),
                patch.dict(os.environ, {variable: value}, clear=True),
                patch("backend.core.config.load_local_env"),
            ):
                with self.assertRaisesRegex(ValueError, variable):
                    Settings.from_env()

    def test_portrait_completion_preserves_edits_and_never_resurrects_deleted_agent(self):
        async def generate(original):
            latest = self.runtime.repository.get_agent(original.id)
            self.runtime.repository.save_agent(latest.model_copy(update={"quote": "edited during generation"}))
            return original.model_copy(
                update={"portrait_url": "/api/agent-images/new.png", "portrait_prompt": "new prompt"}
            )

        with patch.object(self.runtime.portrait_generator, "generate", side_effect=generate):
            response = self.client.post("/api/agents/linxi/portrait")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["quote"], "edited during generation")
        self.assertEqual(self.runtime.repository.get_agent("linxi").quote, "edited during generation")

        async def delete_during_generation(original):
            self.runtime.repository.delete_agent(original.id)
            return original.model_copy(update={"portrait_url": "/api/agent-images/new.png"})

        with patch.object(self.runtime.portrait_generator, "generate", side_effect=delete_during_generation):
            response = self.client.post("/api/agents/linxi/portrait")
        self.assertEqual(response.status_code, 404)
        self.assertIsNone(self.runtime.repository.get_agent("linxi"))

    def test_non_numeric_config_error_names_variable(self):
        with (
            patch.dict(os.environ, {"SOCLAAS_TIMEOUT": "abc"}, clear=True),
            patch("backend.core.config.load_local_env"),
        ):
            with self.assertRaisesRegex(ValueError, "SOCLAAS_TIMEOUT"):
                Settings.from_env()

    def test_runtime_reuses_and_closes_one_http_client(self):
        calls = []

        def handler(request):
            calls.append(request.url.path)
            return httpx.Response(200, json={"choices": [{"message": {"content": "hello"}}]})

        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        settings = replace(self.runtime.settings, soclaas_api_key="key")
        runtime = build_runtime(settings)
        with patch("backend.runtime.create_http_client", return_value=client) as factory:
            with TestClient(create_app(runtime)) as api:
                for _ in range(2):
                    response = api.post("/api/runs", json=RUN_REQUEST)
                    self.assertEqual(json.loads(response.content.splitlines()[-1])["type"], "complete")
                self.assertIs(runtime.provider.client, runtime.portrait_generator.client)
            self.assertEqual(factory.call_count, 1)
        self.assertEqual(len(calls), 6)
        self.assertTrue(client.is_closed)
        self.assertEqual(runtime.repository.database._connections, [])

    def test_legacy_router_runtime_argument_still_works(self):
        from fastapi import FastAPI

        from backend.api import create_router

        app = FastAPI()
        app.include_router(create_router(self.runtime))
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/agents").status_code, 200)

    def test_stream_error_logs_carry_request_id(self):
        with self.assertLogs("backend.application.run_service", level="ERROR") as captured:
            with patch.object(self.runtime.provider, "stream_group_reply", side_effect=raising_stream(RuntimeError("private"))):
                response = self.client.post("/api/runs", json=RUN_REQUEST, headers={"X-Request-ID": "test-correlation"})
        self.assertEqual(response.headers["X-Request-ID"], "test-correlation")
        self.assertEqual(captured.records[0].request_id, "test-correlation")

    def test_concurrent_create_has_exactly_one_winner(self):
        from backend.core.errors import ConflictError

        repo = self.runtime.repository
        agent = repo.get_agent("linxi").model_copy(update={"id": "race"})
        original = repo.get_agent
        barrier = threading.Barrier(2)

        def simultaneous_read(agent_id):
            current = original(agent_id)
            if agent_id == "race":
                barrier.wait(timeout=5)
            return current

        def create():
            try:
                self.runtime.agents.create(agent)
                return "created"
            except ConflictError:
                return "conflict"

        with patch.object(repo, "get_agent", side_effect=simultaneous_read):
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(lambda _: create(), range(2)))
        self.assertEqual(sorted(results), ["conflict", "created"])

    def test_update_racing_delete_never_resurrects_agent(self):
        repo = self.runtime.repository
        agent = repo.get_agent("linxi")
        entered, release = threading.Event(), threading.Event()
        original_save = repo.save_agent

        def paused_save(value):
            entered.set()
            release.wait(timeout=5)
            return original_save(value)

        with patch.object(repo, "save_agent", side_effect=paused_save):
            with ThreadPoolExecutor(max_workers=1) as pool:
                pending = pool.submit(self.runtime.agents.update, agent.id, agent)
                entered.wait(timeout=0.2)
                repo.delete_agent(agent.id)
                release.set()
                pending.result(timeout=5)
        self.assertIsNone(repo.get_agent(agent.id))

    def test_cancellation_during_run_creation_is_persisted(self):
        repo = self.runtime.repository
        original = repo.create_run
        entered, release = threading.Event(), threading.Event()

        def paused_create(*args):
            entered.set()
            release.wait(timeout=5)
            original(*args)

        async def cancel():
            stream = self.runtime.orchestrator.run(RunRequest(background="context", agent_ids=["linxi"]))
            task = asyncio.create_task(anext(stream))
            await asyncio.to_thread(entered.wait, 5)
            task.cancel()
            release.set()
            with self.assertRaises(asyncio.CancelledError):
                await task
            await stream.aclose()

        with patch.object(repo, "create_run", side_effect=paused_create):
            asyncio.run(cancel())
        self.assertEqual(repo.list_runs()[0].status, "cancelled")

    def test_failed_portrait_save_removes_only_new_unique_file(self):
        from backend.application.portrait_service import PortraitService
        from backend.core.errors import NotFoundError

        directory = self.runtime.settings.agent_image_path
        directory.mkdir(parents=True, exist_ok=True)
        previous = directory / "linxi.png"
        previous.write_bytes(b"previous image")
        agent = self.runtime.repository.get_agent("linxi")
        settings = replace(self.runtime.settings, imagegen_api_key="key", imagegen_model="image")
        generated = []

        def failed_save(agent_id, url, prompt):
            generated.append(url)
            self.assertTrue((directory / Path(url).name).exists())
            raise NotFoundError("Agent not found")

        async def collect():
            def handler(request):
                return httpx.Response(
                    200,
                    json={"data": []}
                    if request.url.path.endswith("/models")
                    else {"data": [{"b64_json": "bmV3IGltYWdl"}]},
                )

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                generator = PortraitGenerator(settings, client=client)
                service = PortraitService(self.runtime.agents, generator)
                with patch.object(self.runtime.repository, "save_portrait", side_effect=failed_save):
                    for _ in range(2):
                        with self.assertRaises(NotFoundError):
                            await service.generate(agent.id)

        asyncio.run(collect())
        self.assertEqual(previous.read_bytes(), b"previous image")
        self.assertNotEqual(generated[0], generated[1])
        self.assertEqual(list(directory.iterdir()), [previous])

    def test_successful_portrait_replacement_cleans_superseded_file(self):
        from backend.application.portrait_service import PortraitService

        settings = replace(self.runtime.settings, imagegen_api_key="key", imagegen_model="image")

        async def collect():
            def handler(request):
                return httpx.Response(
                    200,
                    json={"data": []} if request.url.path.endswith("/models") else {"data": [{"b64_json": "aW1hZ2U="}]},
                )

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                service = PortraitService(self.runtime.agents, PortraitGenerator(settings, client=client))
                first = await service.generate("linxi")
                second = await service.generate("linxi")
                self.assertNotEqual(first.portrait_url, second.portrait_url)
                self.assertEqual(
                    [path.name for path in settings.agent_image_path.iterdir()], [Path(second.portrait_url).name]
                )

        asyncio.run(collect())

    def test_stale_editor_put_cannot_restore_a_superseded_portrait(self):
        stale = self.client.get("/api/agents").json()[0]
        self.runtime.repository.save_portrait("linxi", "/api/agent-images/new.png", "new prompt")
        response = self.client.put("/api/agents/linxi", json={**stale, "quote": "edited in an old tab"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["portraitUrl"], "/api/agent-images/new.png")
        saved = self.runtime.repository.get_agent("linxi")
        self.assertEqual(saved.quote, "edited in an old tab")
        self.assertEqual(saved.portrait_url, "/api/agent-images/new.png")
        self.assertEqual(saved.portrait_prompt, "new prompt")

    def test_internal_error_response_keeps_cors_headers(self):
        origin = {"Origin": "http://localhost:3000"}
        with TestClient(self.app, raise_server_exceptions=False) as client:
            with patch.object(self.runtime.provider, "direct_chat", side_effect=RuntimeError("SECRET")):
                response = client.post("/api/agents/linxi/chat", json={"message": "hi"}, headers=origin)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.headers["access-control-allow-origin"], "http://localhost:3000")
        self.assertEqual(response.json()["request_id"], response.headers["X-Request-ID"])
        self.assertNotIn("SECRET", response.text)

    def test_line_wrapped_base64_portraits_are_accepted(self):
        settings = replace(self.runtime.settings, imagegen_api_key="key", imagegen_model="image")

        async def collect():
            def handler(request):
                if request.url.path.endswith("/models"):
                    return httpx.Response(200, json={"data": []})
                return httpx.Response(200, json={"data": [{"b64_json": "aW1h\nZ2U=\n"}]})

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                return await PortraitGenerator(settings, client=client).generate(
                    self.runtime.repository.get_agent("linxi")
                )

        updated = asyncio.run(collect())
        self.assertEqual((settings.agent_image_path / Path(updated.portrait_url).name).read_bytes(), b"image")

    def test_upstream_failure_details_are_logged_not_returned(self):
        settings = replace(self.runtime.settings, soclaas_api_key="key")

        async def collect():
            def handler(request):
                return httpx.Response(401, json={"error": "invalid key for account 42"})

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                provider = SoCLaaSProvider(settings, ToolRegistry(), client=client)
                with self.assertRaises(ProviderError) as error:
                    await provider.direct_chat(self.runtime.repository.get_agent("linxi"), "hi", [])
                self.assertNotIn("account 42", str(error.exception))

        with self.assertLogs("backend.infrastructure.llm.soclaas", level="WARNING") as captured:
            asyncio.run(collect())
        self.assertIn("account 42", captured.output[0])

    def test_reads_do_not_wait_for_an_open_write_transaction(self):
        repo = self.runtime.repository
        entered, release = threading.Event(), threading.Event()

        def hold_write():
            with repo.database.write() as db:
                db.execute("UPDATE studio_settings SET updated_at = updated_at")
                entered.set()
                release.wait(timeout=5)

        with ThreadPoolExecutor(max_workers=2) as pool:
            writer = pool.submit(hold_write)
            self.assertTrue(entered.wait(timeout=5))
            try:
                reader = pool.submit(repo.list_agents)
                self.assertEqual(len(reader.result(timeout=2)), 3)
            finally:
                release.set()
            writer.result(timeout=5)

    def test_shared_limits_reject_unknown_keys(self):
        from backend.core.limits import SHARED, load_limits

        raw = json.loads((SHARED / "limits.json").read_text(encoding="utf-8"))
        raw["agent"]["unexpectedMax"] = 1
        with self.assertRaises(TypeError):
            load_limits(raw)
