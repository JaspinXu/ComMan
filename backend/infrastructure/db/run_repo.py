from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from typing import Any

from ...domain.run import RunEvent, RunSummary
from .connection import utc_now


class SqliteRunRepository:
    def create_run(self, run_id: str, background: str, prompt: str, provider: str, model: str) -> None:
        with self.database.write() as db:
            if self.legacy_scene_column:
                # Older local databases retain this required column; it is no longer exposed or used as product state.
                db.execute(
                    "INSERT INTO runs (id, scene_id, story_background, prompt, provider, model, status, created_at, completed_at) VALUES (?, 'custom-story', ?, ?, ?, ?, 'running', ?, NULL)",
                    (run_id, background, prompt, provider, model, utc_now().isoformat()),
                )
            else:
                db.execute(
                    "INSERT INTO runs (id, story_background, prompt, provider, model, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, 'running', ?, NULL)",
                    (run_id, background, prompt, provider, model, utc_now().isoformat()),
                )

    def add_event(self, event: RunEvent) -> RunEvent:
        with self.database.write() as db:
            cursor = db.execute(
                "INSERT INTO run_events (run_id, sequence, type, agent_id, agent_name, content, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    event.run_id,
                    event.sequence,
                    event.type,
                    event.agent_id,
                    event.agent_name,
                    event.content,
                    json.dumps(event.metadata, ensure_ascii=False),
                    event.created_at.isoformat(),
                ),
            )
            return event.model_copy(update={"id": cursor.lastrowid})

    def finish_run(self, run_id: str, status: str) -> None:
        with self.database.write() as db:
            db.execute(
                "UPDATE runs SET status = ?, completed_at = ? WHERE id = ?", (status, utc_now().isoformat(), run_id)
            )

    def list_runs(self, limit: int = 20) -> list[RunSummary]:
        with self.database.read() as db:
            rows = db.execute("SELECT * FROM runs ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
        return [self._row_to_run(row, []) for row in rows]

    def get_run(self, run_id: str, after_sequence: int | None = None, limit: int | None = None) -> RunSummary | None:
        with self.database.read() as db:
            run = db.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
            if not run:
                return None
            event_rows = db.execute(
                "SELECT * FROM run_events WHERE run_id = ? AND sequence > ? ORDER BY sequence LIMIT ?",
                (run_id, after_sequence or 0, limit if limit is not None else -1),
            ).fetchall()
        events = [
            RunEvent(
                id=row["id"],
                run_id=row["run_id"],
                sequence=row["sequence"],
                type=row["type"],
                agent_id=row["agent_id"],
                agent_name=row["agent_name"],
                content=row["content"],
                metadata=json.loads(row["metadata_json"]),
                created_at=datetime.fromisoformat(row["created_at"]),
            )
            for row in event_rows
        ]
        return self._row_to_run(run, events)

    @staticmethod
    def _row_to_run(row: sqlite3.Row, events: list[RunEvent]) -> RunSummary:
        return RunSummary(
            id=row["id"],
            background=row["story_background"],
            prompt=row["prompt"],
            provider=row["provider"],
            model=row["model"],
            status=row["status"],
            created_at=datetime.fromisoformat(row["created_at"]),
            completed_at=datetime.fromisoformat(row["completed_at"]) if row["completed_at"] else None,
            events=events,
        )

    def search_messages(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        """Recent agent replies matching any keyword of `query`, most keywords matched first (memory tool)."""
        keywords = [word for word in query.replace("，", " ").replace(",", " ").split() if word][:6]
        if not keywords:
            return []
        escaped = ["%" + word.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%" for word in keywords]
        score = " + ".join("(e.content LIKE ? ESCAPE '!')" for _ in escaped)
        with self.database.read() as db:
            rows = db.execute(
                f"SELECT e.agent_name, e.content, e.created_at, r.prompt, ({score}) AS hits "
                "FROM run_events e JOIN runs r ON r.id = e.run_id "
                f"WHERE e.type = 'message' AND ({score.replace(' + ', ' OR ')}) "
                "ORDER BY hits DESC, e.id DESC LIMIT ?",
                (*escaped, *escaped, limit),
            ).fetchall()
        return [{key: row[key] for key in ("agent_name", "content", "created_at", "prompt")} for row in rows]

    def delete_runs_before(self, cutoff: datetime) -> int:
        with self.database.write() as db:
            return db.execute(
                "DELETE FROM runs WHERE created_at < ? AND status != 'running'", (cutoff.isoformat(),)
            ).rowcount
