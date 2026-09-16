import json

from ...domain.studio import StudioSettings
from .connection import utc_now
from .seeds import SEED_AGENTS


def seed(db):
    now = utc_now().isoformat()
    default_settings = StudioSettings()
    db.execute(
        "INSERT OR IGNORE INTO studio_settings VALUES (1, ?, ?)",
        (default_settings.model_dump_json(by_alias=True), now),
    )
    for agent in SEED_AGENTS:
        deleted = db.execute("SELECT 1 FROM agent_tombstones WHERE id = ?", (agent.id,)).fetchone()
        if deleted:
            continue
        db.execute(
            "INSERT OR IGNORE INTO agents VALUES (?, ?, ?)",
            (agent.id, agent.model_dump_json(by_alias=True), now),
        )
        row = db.execute("SELECT config_json FROM agents WHERE id = ?", (agent.id,)).fetchone()
        existing = json.loads(row["config_json"])
        if not existing.get("portraitUrl"):
            existing["portraitUrl"] = agent.portrait_url
            existing["portraitPrompt"] = agent.portrait_prompt
            db.execute(
                "UPDATE agents SET config_json = ?, updated_at = ? WHERE id = ?",
                (json.dumps(existing, ensure_ascii=False), now, agent.id),
            )
        if "customAttributes" not in existing:
            existing["customAttributes"] = [item.model_dump() for item in agent.custom_attributes]
            db.execute(
                "UPDATE agents SET config_json = ?, updated_at = ? WHERE id = ?",
                (json.dumps(existing, ensure_ascii=False), now, agent.id),
            )
