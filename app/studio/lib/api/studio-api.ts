import type { Agent, ChatMessage, ChatStreamEvent, EnsembleLine, Health, Result, RunEvent, RunOptions, StudioSettings } from "../../types";
import type { z } from "zod";
import * as S from "../../contracts/schemas";
import limits from "../../config/limits";
import { apiBase, apiHeaders } from "../../config/env";
import { ApiError, failureMessage, parseOrThrow, request } from "./http";
import { readNdjson } from "./ndjson";

export interface BootstrapResult {
  health: Result<Health>;
  agents: Result<Agent[]>;
  settings: Result<StudioSettings>;
}

function settled<T>(result: PromiseSettledResult<T>): Result<T> {
  return result.status === "fulfilled" ? { ok: true, value: result.value }
    : { ok: false, error: result.reason instanceof Error ? result.reason : new Error(String(result.reason)) };
}
const jsonHeaders = { "Content-Type": "application/json" };

/** Replies can outgrow the per-item history limit; send their opening instead of failing the request. */
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Only the fields the API accepts; UI-only flags (tools, streaming) stay local. */
const chatHistory = (history: ChatMessage[]) =>
  history.filter((item) => !item.failed && item.content.trim())
    .slice(-limits.chat.historyClientSend)
    .map(({ role, content }) => ({ role, content: clip(content, limits.chat.messageMax) }));
const runHistory = (history: EnsembleLine[]) =>
  history.slice(-limits.run.historyClientSend)
    .map(({ speaker_type, name, content, agent_id }) => ({ speaker_type, name, content: clip(content, limits.run.promptMax), agent_id }));

async function streamNdjson<T>(path: string, body: unknown, schema: z.ZodType<T>, onEvent: (event: T) => void, isTerminal: (event: T) => boolean, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${apiBase()}${path}`, {
    method: "POST", headers: apiHeaders(jsonHeaders), signal, body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) throw new ApiError(await failureMessage(response), response.status);
  let terminalEventReceived = false;
  await readNdjson(response.body, (line) => {
    const event = parseOrThrow(schema, JSON.parse(line), `POST ${path}`);
    onEvent(event);
    if (isTerminal(event)) terminalEventReceived = true;
  });
  if (!terminalEventReceived) throw new Error("连接提前结束，请查看运行记录或重试。");
}

export const studioApi = {
  async bootstrap(): Promise<BootstrapResult> {
    const [health, agents, settings] = await Promise.allSettled([
      request("/api/health", S.HealthSchema), request("/api/agents", S.AgentSchema.array()),
      request("/api/settings", S.StudioSettingsSchema),
    ]);
    return { health: settled(health), agents: settled(agents), settings: settled(settings) };
  },
  updateSettings: (settings: StudioSettings, init?: { keepalive?: boolean }) => request("/api/settings", S.StudioSettingsSchema, {
    ...init, method: "PUT", headers: jsonHeaders, body: JSON.stringify(settings),
  }),
  createAgent: (agent: Agent) => request("/api/agents", S.AgentSchema, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify(agent),
  }),
  updateAgent: (agent: Agent, init?: { keepalive?: boolean }) => request(`/api/agents/${agent.id}`, S.AgentSchema, {
    ...init, method: "PUT", headers: jsonHeaders, body: JSON.stringify(agent),
  }),
  deleteAgent: (agentId: string) => request<void>(`/api/agents/${agentId}`, undefined, { method: "DELETE" }),
  generatePortrait: (agentId: string) => request(`/api/agents/${agentId}/portrait`, S.AgentSchema, { method: "POST" }),
  listModels: () => request("/api/models", S.ModelListSchema),
  listRuns: (limit = limits.runsListMax) => request(`/api/runs?limit=${limit}`, S.RunSummarySchema.array()),
  getRun: (runId: string) => request(`/api/runs/${runId}`, S.RunSummarySchema),
  chat: (agentId: string, message: string, history: ChatMessage[], options: RunOptions = {}) => request(`/api/agents/${agentId}/chat`, S.DirectChatResponseSchema, {
    method: "POST", headers: jsonHeaders, signal: options.signal,
    body: JSON.stringify({ message, history: chatHistory(history), model: options.model }),
  }),
  /** One-to-one reply as it is written: `delta`/`tool` events, then `reply` or `error`. */
  chatStream: (agentId: string, message: string, history: ChatMessage[], onEvent: (event: ChatStreamEvent) => void, options: RunOptions = {}) =>
    streamNdjson(`/api/agents/${agentId}/chat/stream`, { message, history: chatHistory(history), model: options.model },
      S.ChatStreamEventSchema, onEvent, (event) => event.type === "reply" || event.type === "error", options.signal),
  runEnsemble: (background: string, prompt: string, agentIds: string[], history: EnsembleLine[], onEvent: (event: RunEvent) => void, options: RunOptions = {}) =>
    streamNdjson("/api/runs", { background, prompt, agent_ids: agentIds, history: runHistory(history), model: options.model },
      S.RunEventSchema, onEvent, (event) => event.type === "complete" || event.type === "error", options.signal),
};

export type StudioApi = typeof studioApi;
