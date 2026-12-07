from ...domain.agent import Sliders
from ...domain.persona import PersonaFacts

# Numbers alone ("rigor 88/100") give a model nothing to act on, so each
# dimension becomes a behavioural tendency. The middle band says nothing.
_TENDENCIES: dict[str, tuple[str, str]] = {
    "autonomy": ("习惯独立下判断，敢于坚持与多数人不同的立场", "倾向于顺着团队共识，很少独排众议"),
    "empathy": ("很在意人的感受和处境，说话会照顾对方", "就事论事，很少顾及情绪"),
    "creativity": ("喜欢提出新颖、出人意料的角度和方案", "偏好成熟稳妥的做法，对新奇想法持保留态度"),
    "rigor": ("讲究证据、数字和边界条件，不轻易下结论", "更依赖直觉和经验，不纠结细节"),
}


def tendencies(sliders: Sliders) -> list[str]:
    lines = []
    for key, (high, low) in _TENDENCIES.items():
        value = getattr(sliders, key)
        if value >= 70:
            lines.append(high)
        elif value <= 35:
            lines.append(low)
    return lines


def chinese_persona_block(persona: PersonaFacts) -> str:
    """The shared persona section used by group and direct conversations."""
    lines = [f"性格：{persona.quote}" if persona.quote.strip() else ""]
    if persona.worldview.strip():
        lines.append(f"判断原则：{persona.worldview}")
    traits = [trait.strip() for trait in persona.traits if trait.strip()]
    if traits:
        lines.append(f"核心特质：{'、'.join(traits)}")
    tendency = tendencies(persona.sliders)
    if tendency:
        lines.append(f"行事倾向：{'；'.join(tendency)}")
    lines += [f"{name or '特征'}：{content}" for name, content in persona.custom_attributes if content]
    if persona.outfit.strip():
        lines.append(f"外在形象：{persona.outfit}（只用来想象你是谁，发言里不要描述自己的穿着）")
    return "\n".join(line for line in lines if line)
