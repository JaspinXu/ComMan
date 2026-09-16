import limits from "../config/limits";
import type { Agent, NewAgentDraft } from "../types";
export function selectAgent(
  agents: Agent[],
  id: string | null,
): Agent | undefined {
  return agents.find((agent) => agent.id === id) ?? agents[0];
}
export function makeNewAgent(draft: NewAgentDraft, position: number): Agent {
  const name = draft.name.trim();
  const role = draft.role.trim();
  return {
    id: `agent_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
    name,
    englishName: draft.englishName.trim() || `AGENT ${position}`,
    role,
    color: draft.color,
    initials:
      draft.initials.trim().slice(0, limits.agent.initialsMax) ||
      name.slice(0, 1),
    quote: "我会以自己的经验和判断参与这场对话。",
    outfit: "尚未设置，可在创建后继续补充。",
    worldview: "保持独立判断，尊重事实，并对自己的建议负责。",
    traits: ["独立", "开放"],
    sliders: { autonomy: 70, empathy: 65, creativity: 70, rigor: 70 },
    tools: ["memory"],
    customAttributes: [],
  };
}
