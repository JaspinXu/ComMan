from ...domain.agent import AgentConfig
from ...domain.persona import PersonaFacts


def portrait_prompt(agent: AgentConfig) -> str:
    persona = PersonaFacts.from_agent(agent)
    traits = "、".join(persona.traits) or "尚未设置"
    custom_attributes = "; ".join(f"{name}: {content}" for name, content in persona.custom_attributes) or "none"
    return f"""Use case: photorealistic-natural
Asset type: vertical portrait for an AI agent profile card
Primary request: create a coherent portrait of {persona.name}, a {persona.role}, expressing the complete configured personality
Subject identity: Chinese adult; role is {persona.role}; core traits are {traits}
Clothing and appearance: {persona.outfit}
Character direction: {persona.worldview}
Personality description: {persona.quote}
User-defined characteristics: {custom_attributes}
Personality dimensions: autonomy {persona.sliders.autonomy}/100, empathy {persona.sliders.empathy}/100, creativity {persona.sliders.creativity}/100, rigor {persona.sliders.rigor}/100
Style/medium: premium contemporary editorial portrait photography, realistic skin and fabric texture
Composition/framing: vertical 4:5 waist-up portrait, one person only, centered, natural eye contact
Lighting/mood: personality-appropriate natural studio light
Color palette: use {persona.color} as a restrained accent with warm neutral surroundings
Constraints: faithfully synthesize every supplied characteristic; no text; no logo; no watermark; no UI frame"""
