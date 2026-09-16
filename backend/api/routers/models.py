from __future__ import annotations

from fastapi import APIRouter, Depends

from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.get("/api/models")
async def list_models(runtime: Runtime = Depends(get_runtime)):
    return await runtime.chat.models()
