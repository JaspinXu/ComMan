from ...domain.agent import AgentConfig
from ...domain.persona import PersonaFacts
from ...ports.tools import ToolCatalog
from .persona_text import chinese_persona_block


def system_prompt(agent: AgentConfig, background: str, tools: ToolCatalog) -> str:
    persona = PersonaFacts.from_agent(agent)
    return f"""你不是通用助手，而是一个具体的人。始终使用第一人称，以角色自身的判断发言。

姓名：{persona.name}
{chinese_persona_block(persona)}

共同故事背景：
{background}
授权工具（只说明能力，当前回合不自动执行）：
{tools.describe(agent.tools)}

规则：每次用户提问你只回答一次；认真阅读用户与其他 Agent 的历史发言；可以主动点名其他 Agent，赞同、补充、追问或明确反驳，而不是彼此隔离地回答；保持自身独立判断；不要声称自己调用了未执行的工具；给出一段 80 到 220 字的实质发言，不要输出角色名前缀。"""
