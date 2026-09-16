import json
import logging
from collections.abc import AsyncIterator

from ..core.errors import public_message
from ..core.logging import request_id
from ..domain.run import RunEvent


async def ndjson(events: AsyncIterator[RunEvent]) -> AsyncIterator[str]:
    try:
        async for event in events:
            yield json.dumps(event.model_dump(mode="json"), ensure_ascii=False) + "\n"
    except Exception as error:
        logging.getLogger(__name__).exception("Streaming request failed", extra={"request_id": request_id.get()})
        yield json.dumps({"type": "error", "content": public_message(error)}, ensure_ascii=False) + "\n"
    finally:
        close = getattr(events, "aclose", None)
        if close:
            await close()
