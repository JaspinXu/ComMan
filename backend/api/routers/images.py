from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from ...domain.agent import AgentConfig
from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.post("/api/agents/{agent_id}/portrait", response_model=AgentConfig)
async def generate_agent_portrait(agent_id: str, runtime: Runtime = Depends(get_runtime)) -> AgentConfig:
    return await runtime.portraits.generate(agent_id)


@router.get("/api/agent-images/{filename}")
def get_agent_image(filename: str, runtime: Runtime = Depends(get_runtime)) -> FileResponse:
    safe_name = Path(filename).name
    image_path = runtime.settings.agent_image_path / safe_name
    if safe_name != filename or not image_path.is_file():
        raise HTTPException(status_code=404, detail="Image not found")
    return FileResponse(image_path)
