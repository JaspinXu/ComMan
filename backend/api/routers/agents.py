from __future__ import annotations

from fastapi import APIRouter, Depends, status
from fastapi.responses import Response

from ...domain.agent import AgentConfig
from ...runtime import Runtime
from ..deps import get_runtime

router = APIRouter()


@router.get("/api/agents", response_model=list[AgentConfig])
def list_agents(runtime: Runtime = Depends(get_runtime)) -> list[AgentConfig]:
    return runtime.repository.list_agents()


@router.post("/api/agents", response_model=AgentConfig, status_code=status.HTTP_201_CREATED)
def create_agent(agent: AgentConfig, runtime: Runtime = Depends(get_runtime)) -> AgentConfig:
    return runtime.agents.create(agent)


@router.put("/api/agents/{agent_id}", response_model=AgentConfig)
def update_agent(agent_id: str, agent: AgentConfig, runtime: Runtime = Depends(get_runtime)) -> AgentConfig:
    return runtime.agents.update(agent_id, agent)


@router.delete("/api/agents/{agent_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_agent(agent_id: str, runtime: Runtime = Depends(get_runtime)) -> Response:
    runtime.agents.delete(agent_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
