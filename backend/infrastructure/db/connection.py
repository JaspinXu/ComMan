"""Thread-local SQLite connections, serialized writes and explicit shutdown."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Condition, RLock, local


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class SqliteDatabase:
    def __init__(self, path: Path, *, busy_timeout_ms: int = 5000):
        self.path = path
        self.busy_timeout_ms = busy_timeout_ms
        self._local = local()
        self._connections: list[sqlite3.Connection] = []
        self._generation = 0
        # WAL lets readers run beside a writer, so only writes are serialized.
        # Readers are counted so shutdown never closes a connection mid-query.
        self._writes = RLock()
        self._state = Condition()
        self._readers = 0

    def _connection(self) -> sqlite3.Connection:
        with self._state:
            if getattr(self._local, "generation", -1) != self._generation:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                connection = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
                connection.row_factory = sqlite3.Row
                connection.execute(f"PRAGMA busy_timeout={self.busy_timeout_ms}")
                connection.execute("PRAGMA journal_mode=WAL")
                connection.execute("PRAGMA foreign_keys=ON")
                self._local.connection = connection
                self._local.generation = self._generation
                self._connections.append(connection)
            return self._local.connection

    @contextmanager
    def read(self) -> Iterator[sqlite3.Connection]:
        with self._state:  # Condition() wraps an RLock, so _connection may re-enter it.
            self._readers += 1
            connection = self._connection()
        try:
            yield connection
        finally:
            with self._state:
                self._readers -= 1
                if not self._readers:
                    self._state.notify_all()

    @contextmanager
    def write(self) -> Iterator[sqlite3.Connection]:
        with self._writes:
            connection = self._connection()
            nested = connection.in_transaction
            if not nested:
                connection.execute("BEGIN IMMEDIATE")
            try:
                yield connection
                if not nested:
                    connection.commit()
            except BaseException:
                if not nested:
                    connection.rollback()
                raise

    def close_all(self) -> None:
        with self._writes, self._state:
            self._state.wait_for(lambda: self._readers == 0)
            for connection in self._connections:
                connection.close()
            self._connections.clear()
            self._generation += 1

    def __del__(self) -> None:
        self.close_all()
