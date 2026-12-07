import { z } from "zod";
import limits from "@/shared/limits.json";
import enums from "@/shared/enums.json";

const A = limits.agent;

export const RUN_STATUSES = enums.runStatus as ["running", "completed", "failed", "cancelled"];
export const RUN_EVENT_TYPES = enums.runEventType as ["status", "message", "tool", "error", "complete", "delta"];

export const SlidersSchema = z.object({
  autonomy: z.number().int().min(0).max(100),
  empathy: z.number().int().min(0).max(100),
  creativity: z.number().int().min(0).max(100),
  rigor: z.number().int().min(0).max(100),
});

export const CustomAttributeSchema = z.object({
  name: z.string().max(A.attributeNameMax),
  content: z.string().max(A.attributeContentMax),
});

export const AgentSchema = z.object({
  id: z.string().min(1).max(A.idMax).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1).max(A.nameMax),
  englishName: z.string().min(1).max(A.nameMax),
  role: z.string().min(1).max(A.roleMax),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  initials: z.string().min(1).max(A.initialsMax),
  quote: z.string().max(A.quoteMax),
  outfit: z.string().max(A.outfitMax),
  worldview: z.string().max(A.worldviewMax),
  traits: z.array(z.string()).max(A.traitsMax),
  sliders: SlidersSchema,
  tools: z.array(z.string()).max(A.toolsMax),
  customAttributes: z.array(CustomAttributeSchema).max(A.customAttributesMax),
  portraitUrl: z.string().max(A.portraitUrlMax).nullish(),
  portraitPrompt: z.string().max(A.portraitPromptMax).nullish(),
});

export const ToolManifestSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  uri: z.string(),
});

export const HealthSchema = z.object({
  status: z.literal("ok"),
  provider: z.string(),
  live_provider_configured: z.boolean(),
  model: z.string(),
  database: z.string(),
  tools: z.array(ToolManifestSchema),
  image_provider: z.string(),
  image_generation_configured: z.boolean(),
});

export const StudioSettingsSchema = z.object({
  groupName: z.string().min(1).max(A.nameMax),
});

export const ModelOptionSchema = z.object({
  id: z.string(),
  owned_by: z.string().optional(),
  description: z.string().optional(),
}).passthrough();

export const ModelListSchema = z.object({
  provider: z.string(),
  data: z.array(ModelOptionSchema),
});

const RunEventBase = z.object({
  id: z.number().int().nullish(),
  run_id: z.string().optional(),
  sequence: z.number().int().optional(),
  agent_id: z.string().nullish(),
  agent_name: z.string().nullish(),
  content: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  created_at: z.string().optional(),
});

/** Discriminated union: message and delta events always name their agent. */
export const RunEventSchema = z.discriminatedUnion("type", [
  RunEventBase.extend({ type: z.literal("status") }),
  RunEventBase.extend({ type: z.literal("message"), agent_id: z.string(), agent_name: z.string() }),
  // Live text preview of the reply in progress; never stored in the archive.
  RunEventBase.extend({ type: z.literal("delta"), agent_id: z.string(), agent_name: z.string() }),
  RunEventBase.extend({ type: z.literal("tool") }),
  RunEventBase.extend({ type: z.literal("error") }),
  RunEventBase.extend({ type: z.literal("complete") }),
]);

export const RunSummarySchema = z.object({
  id: z.string(),
  background: z.string(),
  prompt: z.string(),
  provider: z.string(),
  model: z.string(),
  status: z.enum(RUN_STATUSES),
  created_at: z.string(),
  completed_at: z.string().nullish(),
  events: z.array(RunEventSchema),
});

export const DirectChatResponseSchema = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  reply: z.string(),
});

export const ChatStreamEventSchema = z.object({
  type: z.enum(["delta", "tool", "reply", "error"]),
  content: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const ApiErrorSchema = z.object({ detail: z.string() });
