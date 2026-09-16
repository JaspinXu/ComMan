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
