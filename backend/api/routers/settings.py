from __future__ import annotations

from fastapi import APIRouter, Depends

from ...domain.studio import StudioSettings
from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.get("/api/settings", response_model=StudioSettings)
def get_settings(runtime: Runtime = Depends(get_runtime)) -> StudioSettings:
    return runtime.repository.get_studio_settings()


@router.put("/api/settings", response_model=StudioSettings)
def update_settings(settings: StudioSettings, runtime: Runtime = Depends(get_runtime)) -> StudioSettings:
    return runtime.repository.save_studio_settings(settings)
