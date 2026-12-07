import type { z } from "zod";
import type * as S from "./schemas";

export type Sliders         = z.infer<typeof S.SlidersSchema>;
export type CustomAttribute = z.infer<typeof S.CustomAttributeSchema>;
export type Agent           = z.infer<typeof S.AgentSchema>;
export type ToolManifest    = z.infer<typeof S.ToolManifestSchema>;
export type Health          = z.infer<typeof S.HealthSchema>;
export type StudioSettings  = z.infer<typeof S.StudioSettingsSchema>;
export type ModelOption     = z.infer<typeof S.ModelOptionSchema>;
export type RunEvent        = z.infer<typeof S.RunEventSchema>;
export type RunSummary      = z.infer<typeof S.RunSummarySchema>;
export type ChatStreamEvent = z.infer<typeof S.ChatStreamEventSchema>;
export type RunStatus       = RunSummary["status"];
export type RunEventType    = RunEvent["type"];

// —— 纯 UI 类型（无运行时校验需求）——
export type StudioView    = "studio" | "runs";
export type InspectorTab  = "identity" | "mind" | "tools" | "json";
export type SaveState     = "idle" | "saving" | "saved" | "error";
export type Theme         = "light" | "dark";
export type Connection    = "online" | "offline" | "degraded";

/** `tools` lists tool calls behind a reply; `streaming` marks text still arriving. */
export type ChatMessage   = { role: "user" | "assistant"; content: string; tools?: string[]; streaming?: boolean; failed?: boolean };

export type EnsembleLine  = {
  speaker_type: "user" | "agent" | "system";
  name: string;
  content: string;
  agent_id?: string;
  tools?: string[];
  streaming?: boolean;
};

/** What the cast and ensemble display; persona text stays in the workspace. */
export type AgentIdentity = Pick<Agent, "id" | "name" | "englishName" | "role" | "color" | "initials" | "portraitUrl">;

export type NewAgentDraft = Pick<Agent, "name" | "role" | "englishName" | "initials" | "color">;
export type RunOptions    = { model?: string; signal?: AbortSignal };

/** 结果类型：替代散落的 try/catch + setError 样板 */
export type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };
export type ToolExecuteResponse = { agent_id: string; tool: string; result: string };

