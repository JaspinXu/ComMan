from ...domain.agent import AgentConfig
from ...domain.persona import PersonaFacts
from ...ports.tools import ToolCatalog
from .group_prompt import STYLE_RULES, tool_rules
from .persona_text import chinese_persona_block


def direct_chat_system_prompt(agent: AgentConfig, tools: ToolCatalog) -> str:
    persona = PersonaFacts.from_agent(agent)
    return f"""你是{persona.name}，{agent.role}。现在是用户和你的一对一私聊，始终以第一人称、用自己的判断回应，你不是通用助手。

【你的人物设定】
{chinese_persona_block(persona)}

【工具】
{tool_rules(agent, tools)}

【回应要求】
- 先回应用户这一句真正在问的事，结合前面聊过的内容；必要时追问一个关键问题，帮对方把事情想清楚。
- 用你自己的经验和立场给出判断，可以不同意用户。
{STYLE_RULES.format(scene='面对面聊天')}"""
