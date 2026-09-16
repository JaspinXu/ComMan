import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from fastapi.testclient import TestClient

from scripts.export_openapi import offline_app


class LegacyDatabaseBootTest(unittest.TestCase):
    def test_old_scene_database_survives_boot_and_accepts_new_runs(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with closing(sqlite3.connect(root / "contract.db")) as db:
                db.executescript("""
                    CREATE TABLE runs (
                        id TEXT PRIMARY KEY, scene_id TEXT NOT NULL, prompt TEXT NOT NULL,
                        provider TEXT NOT NULL, model TEXT NOT NULL, status TEXT NOT NULL,
                        created_at TEXT NOT NULL, completed_at TEXT
                    );
                    INSERT INTO runs VALUES (
                        'legacy', 'old-scene', '旧问题', 'local-demo', 'persona-rule-engine',
                        'completed', '2025-01-01T00:00:00+00:00', '2025-01-01T00:01:00+00:00'
                    );
                    CREATE TABLE run_events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL,
                        sequence INTEGER NOT NULL, type TEXT NOT NULL, agent_id TEXT,
                        agent_name TEXT, content TEXT NOT NULL, metadata_json TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE,
                        UNIQUE(run_id, sequence)
                    );
                    INSERT INTO run_events VALUES (
                        1, 'legacy', 1, 'message', 'linxi', '林溪', '保留的发言', '{}',
                        '2025-01-01T00:00:30+00:00'
                    );
                """)
            for _ in range(2):  # Repeated startup must be idempotent.
                with TestClient(offline_app(root)) as client:
                    legacy = client.get("/api/runs/legacy").json()
                    self.assertEqual(legacy["background"], "")
                    self.assertEqual(legacy["prompt"], "旧问题")
                    self.assertEqual(legacy["status"], "completed")
                    self.assertEqual(legacy["events"][0]["content"], "保留的发言")
                    response = client.post(
                        "/api/runs",
                        json={
                            "background": "新背景",
                            "prompt": "新问题",
                            "agent_ids": ["linxi"],
                        },
                    )
                    self.assertEqual(response.status_code, 200)
                    runs = client.get("/api/runs").json()
                    self.assertTrue(any(run["background"] == "新背景" and run["status"] == "completed" for run in runs))
            with closing(sqlite3.connect(root / "contract.db")) as db:
                self.assertEqual(db.execute("SELECT scene_id FROM runs WHERE id='legacy'").fetchone()[0], "old-scene")
                self.assertEqual(db.execute("SELECT COUNT(*) FROM runs").fetchone()[0], 3)
