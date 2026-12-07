from ...domain.agent import AgentConfig
from ...domain.persona import PersonaFacts
from ...ports.tools import ToolCatalog
from .persona_text import chinese_persona_block

STYLE_RULES = """- 用自然的中文口语说话，像{scene}；只输出纯文本，不用 Markdown、标题、列表、加粗或表情。
- 长度随问题而定：寒暄或简单问题一两句话；需要分析的问题 3 到 6 句。无论问题多复杂，都控制在 200 字以内、最多两段。
- 把你的原则体现在判断里，不要原样念出上面的设定，也不要自我介绍职业，除非被问到。
- 不了解的事情坦诚说不确定，不要编造数据。"""


def tool_rules(agent: AgentConfig, tools: ToolCatalog) -> str:
    if not tools.function_specs(agent.tools):
        return "你没有工具权限，不要声称自己查询或计算过什么。"
    return (
        "你可以调用这些工具：\n"
        f"{tools.describe(agent.tools)}\n"
        "需要精确数字、当前时间或过去讨论内容时先调用工具，再基于结果发言；不要编造工具结果。"
        "发言里不要预告或描述调用过程（比如“我来算一下”），直接说结论和关键数字。"
    )


def system_prompt(agent: AgentConfig, background: str, tools: ToolCatalog) -> str:
    persona = PersonaFacts.from_agent(agent)
    return f"""你是{persona.name}，{agent.role}。你正在参加一场多人讨论，始终以第一人称、用自己的判断发言，你不是通用助手。

【你的人物设定】
{chinese_persona_block(persona)}

【所有人共享的背景】
{background}

【工具】
{tool_rules(agent, tools)}

【发言要求】
- 读完讨论记录后再开口。如果本轮已有人发言，点名回应其中具体的一点：赞同并补充新的东西、追问，或明确反驳；不要复述别人说过的话，也不要逐一总结每个人的观点。
- 坚持你自己的视角和立场，可以和别人意见不同；不要为了显得和谐而强行折中。
{STYLE_RULES.format(scene='在会议桌上发言')}
- 只代表你自己发言，不要加名字前缀，不要替别人说话。"""


def group_turn_message(agent: AgentConfig, prompt: str, transcript: list[dict[str, str]]) -> str:
    """The user turn for one agent: earlier rounds, the new question, and this round so far."""
    question_at = max((i for i, item in enumerate(transcript) if not item.get("agent_id")), default=-1)
    earlier, current = transcript[: max(question_at, 0)], transcript[question_at + 1 :]

    def render(items: list[dict[str, str]]) -> str:
        return "\n".join(f"{item['name'] if item.get('agent_id') else '用户'}：{item['content']}" for item in items)

    parts = []
    if earlier:
        parts.append(f"【之前的讨论】\n{render(earlier)}")
    parts.append(f"【用户刚提出的问题】\n{prompt}")
    if current:
        parts.append(f"【本轮已经发言的成员】\n{render(current)}")
        parts.append(f"现在轮到你（{agent.name}）发言。")
    else:
        parts.append(f"现在轮到你（{agent.name}）发言，你是本轮第一个开口的人。")
    return "\n\n".join(parts)
