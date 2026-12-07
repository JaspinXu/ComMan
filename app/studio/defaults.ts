import seed from "@/shared/seed-agents.json";
import sharedTools from "@/shared/tools.json";
import { AgentSchema } from "./contracts/schemas";
import type { Agent, NewAgentDraft, Sliders, ToolManifest } from "./types";

export const defaultGroupName = "产品共创小组";

export const seedAgents: Agent[] = AgentSchema.array().parse(seed);

// The manifest the backend registry reports, so the inspector works before bootstrap.
export const fallbackTools: ToolManifest[] = sharedTools;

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

export const defaultStoryBackground = "几位成员正在共同参与一次开放讨论。他们拥有不同专业背景，可以互相补充、追问或反驳，并需要在保留各自立场的同时推动讨论向前发展。";
