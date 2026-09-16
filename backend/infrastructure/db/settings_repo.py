from __future__ import annotations

from ...domain.studio import StudioSettings
from .connection import utc_now


class SqliteSettingsRepository:
    def get_studio_settings(self) -> StudioSettings:
        with self.database.read() as db:
            row = db.execute("SELECT config_json FROM studio_settings WHERE id = 1").fetchone()
        return StudioSettings.model_validate_json(row["config_json"]) if row else StudioSettings()

    def save_studio_settings(self, settings: StudioSettings) -> StudioSettings:
        with self.database.write() as db:
            db.execute(
                "INSERT INTO studio_settings VALUES (1, ?, ?) "
                "ON CONFLICT(id) DO UPDATE SET "
                "config_json=excluded.config_json, updated_at=excluded.updated_at",
                (
                    settings.model_dump_json(by_alias=True),
                    utc_now().isoformat(),
                ),
            )
        return settings
