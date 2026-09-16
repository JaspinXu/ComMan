from __future__ import annotations

from fastapi import APIRouter, Depends

from ...domain.tool import ToolExecuteRequest, ToolExecuteResponse
from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.post("/api/tools/{tool_name}/execute", response_model=ToolExecuteResponse)
def execute_tool(
    tool_name: str, request: ToolExecuteRequest, runtime: Runtime = Depends(get_runtime)
) -> ToolExecuteResponse:
    return runtime.tool_service.execute(tool_name, request)
