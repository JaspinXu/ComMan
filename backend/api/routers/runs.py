from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from ...core.limits import LIMITS
from ...domain.run import RunRequest, RunSummary
from ...runtime import Runtime
from ..deps import get_runtime
from ..streaming import ndjson

router = APIRouter()


@router.post("/api/runs")
async def create_run(request: RunRequest, runtime: Runtime = Depends(get_runtime)) -> StreamingResponse:
    return StreamingResponse(
        ndjson(runtime.orchestrator.run(request)),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.get("/api/runs", response_model=list[RunSummary])
def list_runs(
    limit: int = Query(default=20, ge=1, le=LIMITS.runs_list_max), runtime: Runtime = Depends(get_runtime)
) -> list[RunSummary]:
    return runtime.repository.list_runs(limit)


@router.get("/api/runs/{run_id}", response_model=RunSummary)
def get_run(
    run_id: str,
    after_sequence: int | None = Query(default=None, ge=0),
    limit: int | None = Query(default=None, ge=1, le=1000),
    runtime: Runtime = Depends(get_runtime),
) -> RunSummary:
    run = runtime.repository.get_run(run_id, after_sequence, limit)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    return run
