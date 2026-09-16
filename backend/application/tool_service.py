from ..core.errors import ForbiddenError, InvalidInputError, NotFoundError
from ..domain.tool import ToolExecuteRequest, ToolExecuteResponse
from ..ports.tools import ToolCatalog
from .agent_service import AgentService


class ToolService:
    def __init__(self, agents: AgentService, tools: ToolCatalog):
        self.agents = agents
        self.tools = tools

    def execute(self, name: str, request: ToolExecuteRequest) -> ToolExecuteResponse:
        agent = self.agents.require(request.agent_id)
        if name not in agent.tools:
            raise ForbiddenError("Tool is not authorized for this agent")
        try:
            result = self.tools.execute(name, request.arguments)
        except KeyError as exc:
            raise NotFoundError(str(exc)) from exc
        except (ValueError, ArithmeticError) as exc:
            raise InvalidInputError(str(exc)) from exc
        return ToolExecuteResponse(agent_id=agent.id, tool=name, result=result)
