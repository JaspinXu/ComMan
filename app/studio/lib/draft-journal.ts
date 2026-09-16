import { z } from "zod";
import { apiBase } from "../config/env";
import { AgentSchema, StudioSettingsSchema } from "../contracts/schemas";
import type { Agent, StudioSettings } from "../types";

// v2 stores the server version each agent draft was based on, so a stale draft
// never silently overwrites changes made elsewhere.
const draftPrefix = () => `comman-draft-v2:${encodeURIComponent(apiBase())}:`;
const agentKey = (id: string) => `agent:${id}`;

const AgentDraftSchema = z.object({ agent: AgentSchema, base: z.string().nullable() });
export type AgentDraft = z.infer<typeof AgentDraftSchema>;

/** Key-order independent fingerprint of a server-confirmed agent. */
export function agentFingerprint(agent: Agent): string {
  const sort = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(sort)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().filter((key) => (value as Record<string, unknown>)[key] != null)
          .map((key) => [key, sort((value as Record<string, unknown>)[key])]))
        : value;
  return JSON.stringify(sort(agent));
}

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(draftPrefix() + key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export function writeDraft(key: string, value: unknown) {
  try {
    localStorage.setItem(draftPrefix() + key, JSON.stringify(value));
  } catch {
    /* Storage unavailable: the in-memory queue still works. */
  }
}

/** Removes a draft, or only when it still matches `value` if one is given. */
export function removeDraft(key: string, value?: unknown) {
  try {
    if (value === undefined || localStorage.getItem(draftPrefix() + key) === JSON.stringify(value))
      localStorage.removeItem(draftPrefix() + key);
  } catch {
    /* Storage can be disabled. */
  }
}

export function writeAgentDraft(agent: Agent, base: string | null) {
  writeDraft(agentKey(agent.id), { agent, base } satisfies AgentDraft);
}

/** Removes an agent draft, or only when its stored agent still equals `agent`. */
export function removeAgentDraft(id: string, agent?: Agent) {
  if (!agent) return removeDraft(agentKey(id));
  const stored = AgentDraftSchema.safeParse(read(agentKey(id)));
  if (!stored.success || agentFingerprint(stored.data.agent) === agentFingerprint(agent))
    removeDraft(agentKey(id));
}

export function readAgentDrafts(): AgentDraft[] {
  try {
    const prefix = draftPrefix() + "agent:";
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .flatMap((key) => {
        const result = AgentDraftSchema.safeParse(read(key.slice(draftPrefix().length)));
        return result.success ? [result.data] : [];
      });
  } catch {
    return [];
  }
}

export function readSettingsDraft(): StudioSettings | undefined {
  const result = StudioSettingsSchema.safeParse(read("settings"));
  return result.success ? result.data : undefined;
}
