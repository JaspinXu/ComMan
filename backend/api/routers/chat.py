from __future__ import annotations

from fastapi import APIRouter, Depends

from ...domain.chat import DirectChatRequest, DirectChatResponse
from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.post("/api/agents/{agent_id}/chat", response_model=DirectChatResponse)
async def direct_chat(
    agent_id: str, request: DirectChatRequest, runtime: Runtime = Depends(get_runtime)
) -> DirectChatResponse:
    return await runtime.chat.chat(agent_id, request)
