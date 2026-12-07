from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from ...domain.chat import DirectChatRequest, DirectChatResponse
from ...runtime import Runtime
from ..deps import get_runtime
from ..streaming import ndjson

router = APIRouter()


@router.post("/api/agents/{agent_id}/chat", response_model=DirectChatResponse)
async def direct_chat(
    agent_id: str, request: DirectChatRequest, runtime: Runtime = Depends(get_runtime)
) -> DirectChatResponse:
    return await runtime.chat.chat(agent_id, request)


@router.post("/api/agents/{agent_id}/chat/stream")
async def direct_chat_stream(
    agent_id: str, request: DirectChatRequest, runtime: Runtime = Depends(get_runtime)
) -> StreamingResponse:
    """Stream a one-to-one reply as NDJSON: `delta` and `tool` lines, then `reply` or `error`."""
    return StreamingResponse(
        ndjson(await runtime.chat.open_stream(agent_id, request)),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
