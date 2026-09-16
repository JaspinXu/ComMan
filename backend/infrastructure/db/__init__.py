from pathlib import Path

from .agent_repo import SqliteAgentRepository
from .connection import SqliteDatabase
from .migrations import migrate
from .run_repo import SqliteRunRepository
from .seeding import seed
from .settings_repo import SqliteSettingsRepository


class SqliteRepository(SqliteAgentRepository, SqliteSettingsRepository, SqliteRunRepository):
    def __init__(self, path: Path):
        self.path = path
        self.database = SqliteDatabase(path)
        self.legacy_scene_column = False

    def initialize(self) -> None:
        with self.database.write() as db:
            self.legacy_scene_column = migrate(db)
            seed(db)
        with self.database.read() as db:
            db.execute("PRAGMA optimize")

    def connect(self):
        """Legacy transactional context; new repositories use read/write explicitly."""
        return self.database.write()

    def close(self) -> None:
        self.database.close_all()
