from __future__ import annotations

from fastapi import APIRouter, Depends

from ...domain.health import HealthResponse
from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.get("/api/health", response_model=HealthResponse)
def health(runtime: Runtime = Depends(get_runtime)) -> HealthResponse:
    return HealthResponse(
        status="ok",
        provider=runtime.provider.name,
        live_provider_configured=runtime.provider.is_live,
        model=runtime.provider.model,
        # Only the file name: an absolute server path is no business of a browser.
        database=runtime.settings.database_path.name,
        tools=runtime.tools.manifests(),
        image_provider=runtime.portrait_generator.name,
        image_generation_configured=runtime.portrait_generator.configured,
    )


@router.get("/")
def root(runtime: Runtime = Depends(get_runtime)):
    return {"name": "ComMan API", "docs": "/docs", "health": "/api/health"}
