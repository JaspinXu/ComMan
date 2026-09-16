from ...domain.persona import PersonaFacts


def chinese_persona_block(persona: PersonaFacts) -> str:
    """The shared persona section used by group and direct conversations."""
    traits = "、".join(persona.traits) or "未设置"
    attributes = "\n".join(f"- {name}：{content}" for name, content in persona.custom_attributes) or "未设置"
    return f"""职业：{persona.role}
外观与服装：{persona.outfit}
核心特质：{traits}
世界观与判断原则：{persona.worldview}
性格描述：{persona.quote}
用户自定义特征：
{attributes}
人格维度：自主性 {persona.sliders.autonomy}/100；共情 {persona.sliders.empathy}/100；创造力 {persona.sliders.creativity}/100；严谨性 {persona.sliders.rigor}/100。"""
