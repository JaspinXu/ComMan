from __future__ import annotations

from ...core.errors import ConflictError, NotFoundError
from ...domain.agent import AgentConfig
from .connection import utc_now


class SqliteAgentRepository:
    def create_agent(self, agent: AgentConfig) -> AgentConfig:
        with self.database.write() as db:
            if db.execute("SELECT 1 FROM agents WHERE id = ?", (agent.id,)).fetchone():
                raise ConflictError("Agent ID already exists")
            db.execute(
                "INSERT INTO agents VALUES (?, ?, ?)",
                (agent.id, agent.model_dump_json(by_alias=True), utc_now().isoformat()),
            )
            db.execute("DELETE FROM agent_tombstones WHERE id = ?", (agent.id,))
        return agent

    def update_agent(self, agent: AgentConfig) -> AgentConfig:
        """Persist persona edits. Portrait fields belong to the portrait endpoint.

        Generated portraits get unique file names and the superseded file is
        removed, so a stale editor copy must never write an old portrait URL back.
        """
        with self.database.write() as db:
            row = db.execute("SELECT config_json FROM agents WHERE id = ?", (agent.id,)).fetchone()
            if row is None:
                raise NotFoundError("Agent not found")
            current = AgentConfig.model_validate_json(row["config_json"])
            updated = agent.model_copy(
                update={"portrait_url": current.portrait_url, "portrait_prompt": current.portrait_prompt}
            )
            db.execute(
                "UPDATE agents SET config_json = ?, updated_at = ? WHERE id = ?",
                (updated.model_dump_json(by_alias=True), utc_now().isoformat(), agent.id),
            )
        return updated

    def save_portrait(
        self, agent_id: str, portrait_url: str | None, portrait_prompt: str | None
    ) -> tuple[AgentConfig, str | None]:
        with self.database.write() as db:
            row = db.execute("SELECT config_json FROM agents WHERE id = ?", (agent_id,)).fetchone()
            if row is None:
                raise NotFoundError("Agent not found")
            current = AgentConfig.model_validate_json(row["config_json"])
            updated = current.model_copy(update={"portrait_url": portrait_url, "portrait_prompt": portrait_prompt})
            db.execute(
                "UPDATE agents SET config_json = ?, updated_at = ? WHERE id = ?",
                (updated.model_dump_json(by_alias=True), utc_now().isoformat(), agent_id),
            )
            return updated, current.portrait_url

    def list_agents(self) -> list[AgentConfig]:
        with self.database.read() as db:
            rows = db.execute("SELECT config_json FROM agents ORDER BY rowid").fetchall()
        return [AgentConfig.model_validate_json(row["config_json"]) for row in rows]

    def get_agent(self, agent_id: str) -> AgentConfig | None:
        with self.database.read() as db:
            row = db.execute("SELECT config_json FROM agents WHERE id = ?", (agent_id,)).fetchone()
        return AgentConfig.model_validate_json(row["config_json"]) if row else None

    def save_agent(self, agent: AgentConfig) -> AgentConfig:
        with self.database.write() as db:
            db.execute("DELETE FROM agent_tombstones WHERE id = ?", (agent.id,))
            db.execute(
                "INSERT INTO agents VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET config_json=excluded.config_json, updated_at=excluded.updated_at",
                (agent.id, agent.model_dump_json(by_alias=True), utc_now().isoformat()),
            )
        return agent

    def delete_agent(self, agent_id: str) -> bool:
        with self.database.write() as db:
            exists = db.execute("SELECT 1 FROM agents WHERE id = ?", (agent_id,)).fetchone()
            if not exists:
                return False
            remaining = db.execute("SELECT COUNT(*) AS count FROM agents").fetchone()["count"]
            if remaining <= 1:
                raise ConflictError("At least one Agent must remain")
            db.execute("DELETE FROM agents WHERE id = ?", (agent_id,))
            db.execute(
                "INSERT INTO agent_tombstones (id, deleted_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET deleted_at=excluded.deleted_at",
                (agent_id, utc_now().isoformat()),
            )
        return True
