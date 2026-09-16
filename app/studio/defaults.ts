import seed from "@/shared/seed-agents.json";
import { AgentSchema } from "./contracts/schemas";
import type { Agent, NewAgentDraft, Sliders, ToolManifest } from "./types";

export const defaultGroupName = "产品共创小组";

export const seedAgents: Agent[] = AgentSchema.array().parse(seed);

export const fallbackTools: ToolManifest[] = [
  { id: "current_time", label: "Current Time", description: "返回当前 UTC 时间", uri: "mcp://local/current_time" },
  { id: "calculator", label: "Calculator", description: "安全算术计算", uri: "mcp://local/calculator" },
  { id: "memory", label: "Memory", description: "持久化运行记忆", uri: "mcp://local/memory" },
];

export const sliderLabels: Record<keyof Sliders, string> = {
  autonomy: "自主性",
  empathy: "共情倾向",
  creativity: "创造力",
  rigor: "严谨性",
};

export const blankAgent: NewAgentDraft = {
  name: "",
  role: "",
  englishName: "",
  initials: "",
  color: "#6b5cff",
};

export const defaultStoryBackground = "三位成员正在共同参与一次开放讨论。他们拥有不同专业背景，可以互相补充、追问或反驳，并需要在保留各自立场的同时推动讨论向前发展。";
