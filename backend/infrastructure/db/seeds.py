import json

from ...core.limits import SHARED
from ...domain.agent import AgentConfig

SEED_AGENTS = [
    AgentConfig.model_validate(value) for value in json.loads((SHARED / "seed-agents.json").read_text(encoding="utf-8"))
]
