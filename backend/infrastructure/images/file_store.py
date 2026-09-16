import logging
from pathlib import Path

from ...core.errors import ServiceUnavailableError

logger = logging.getLogger(__name__)


class FileImageStore:
    def __init__(self, directory: Path):
        self.directory = directory

    def save(self, filename: str, content: bytes) -> str:
        try:
            self.directory.mkdir(parents=True, exist_ok=True)
            path = self.directory / Path(filename).name
            path.write_bytes(content)
            return "/api/agent-images/" + path.name
        except OSError as exc:
            logger.exception("Portrait storage failed")
            raise ServiceUnavailableError("Unable to save generated portrait") from exc

    def delete(self, url: str) -> None:
        if not url.startswith("/api/agent-images/"):
            return
        try:
            (self.directory / Path(url).name).unlink(missing_ok=True)
        except OSError:
            logger.warning("Unable to remove unused portrait", exc_info=True)
