from __future__ import annotations

import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from scripts.export_openapi import offline_app

GOLDEN = Path(__file__).parent / "golden"
FIXED_TIME = datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
RUN_REQUEST = {
    "background": "我们正在一起设计一个学习产品。",
    "prompt": "第一步应该验证什么？",
    "agent_ids": ["linxi", "chengye", "shenzhi"],
}


class ContractTestCase(unittest.TestCase):
    def setUp(self) -> None:
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(directory)
        self.app = offline_app(self.root)
        self.runtime = self.app.state.runtime
        self.client = self.enterContext(TestClient(self.app))


def run_response(client: TestClient):
    with patch("backend.application.run_service.datetime") as clock:
        clock.now.return_value = FIXED_TIME
        with patch("backend.infrastructure.db.connection.utc_now", return_value=FIXED_TIME):
            return client.post("/api/runs", json=RUN_REQUEST)


def stable_events(events: list[dict]) -> list[dict]:
    return [{key: event[key] for key in ("type", "sequence", "agent_id", "content", "metadata")} for event in events]


def persisted(events: list) -> list:
    """Drop live `delta` previews; everything else is stored and replayable from the archive."""
    return [event for event in events if (event["type"] if isinstance(event, dict) else event.type) != "delta"]


def raising_stream(error: BaseException):
    """A provider stream factory that fails before producing any text."""

    def factory(*args, **kwargs):
        async def stream():
            raise error
            yield  # pragma: no cover - makes this an async generator

        return stream()

    return factory


def slow_stream(started=None, seconds: float | None = None):
    """A provider stream factory that waits (forever by default) before producing text."""

    def factory(*args, **kwargs):
        async def stream():
            import asyncio

            if started is not None:
                started.set()
            if seconds is None:
                await asyncio.Event().wait()
            await asyncio.sleep(seconds)
            yield  # pragma: no cover

        return stream()

    return factory
