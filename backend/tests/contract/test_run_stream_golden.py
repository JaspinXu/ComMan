import json
from unittest.mock import patch

from backend.providers import ProviderError
from backend.tests.contract.support import (
    FIXED_TIME,
    GOLDEN,
    RUN_REQUEST,
    ContractTestCase,
    persisted,
    raising_stream,
    run_response,
    stable_events,
)


class RunStreamGoldenTest(ContractTestCase):
    def test_three_agent_stream_matches_golden_and_persisted_history(self) -> None:
        response = run_response(self.client)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "application/x-ndjson")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertTrue(response.content.endswith(b"\n"))
        streamed = [json.loads(line) for line in response.content.splitlines()]
        events = persisted(streamed)
        # Live deltas preview each reply and concatenate to exactly the persisted message.
        for message in (event for event in events if event["type"] == "message"):
            deltas = [e["content"] for e in streamed if e["type"] == "delta" and e["agent_id"] == message["agent_id"]]
            self.assertEqual("".join(deltas).strip(), message["content"])
        actual = "".join(
            json.dumps(event, ensure_ascii=False, sort_keys=True) + "\n" for event in stable_events(events)
        )
        self.assertEqual(actual.encode("utf-8"), (GOLDEN / "run_three_agents.ndjson").read_bytes())
        self.assertEqual([event["type"] for event in events], ["status", "message", "message", "message", "complete"])
        self.assertEqual([event["sequence"] for event in events], [1, 2, 3, 4, 5])
        self.assertTrue(all(event["created_at"] == FIXED_TIME.isoformat().replace("+00:00", "Z") for event in events))
        run = self.client.get(f"/api/runs/{events[0]['run_id']}").json()
        self.assertEqual(run["status"], "completed")
        self.assertEqual(run["background"], RUN_REQUEST["background"])
        self.assertEqual(run["events"], events)

    def test_provider_failure_emits_one_terminal_error_and_persists_failure(self) -> None:
        with patch.object(
            self.runtime.provider, "stream_group_reply", side_effect=raising_stream(ProviderError("provider unavailable"))
        ):
            response = run_response(self.client)
        events = [json.loads(line) for line in response.content.splitlines()]
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            stable_events(events),
            [
                {
                    "type": "status",
                    "sequence": 1,
                    "agent_id": None,
                    "content": "收到新的提问，3 名 Agent 将依次回答。",
                    "metadata": {"provider": "local-demo", "model": "persona-rule-engine"},
                },
                {"type": "error", "sequence": 2, "agent_id": None, "content": "provider unavailable", "metadata": {}},
            ],
        )
        run = self.client.get(f"/api/runs/{events[0]['run_id']}").json()
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["events"], events)

    def test_unknown_agent_is_stream_error_without_creating_run(self) -> None:
        response = self.client.post("/api/runs", json={**RUN_REQUEST, "agent_ids": ["missing"]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"type": "error", "content": "Unknown agent: missing"})
        self.assertEqual(self.client.get("/api/runs").json(), [])
