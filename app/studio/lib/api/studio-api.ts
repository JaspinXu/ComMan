import type { Agent, ChatMessage, EnsembleLine, Health, Result, RunEvent, RunOptions, StudioSettings } from "../../types";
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
    body: JSON.stringify({ message, history: history.slice(-limits.chat.historyClientSend), model: options.model }),
  }),
  async runEnsemble(background: string, prompt: string, agentIds: string[], history: EnsembleLine[], onEvent: (event: RunEvent) => void, options: RunOptions = {}): Promise<void> {
    const response = await fetch(`${apiBase()}/api/runs`, {
      method: "POST", headers: apiHeaders(jsonHeaders), signal: options.signal,
      body: JSON.stringify({ background, prompt, agent_ids: agentIds, history: history.slice(-limits.run.historyClientSend), model: options.model }),
    });
    if (!response.ok || !response.body) throw new ApiError(await failureMessage(response), response.status);
    let terminalEventReceived = false;
    await readNdjson(response.body, (line) => {
      const event = parseOrThrow(S.RunEventSchema, JSON.parse(line), "POST /api/runs");
      onEvent(event);
      if (event.type === "complete" || event.type === "error") terminalEventReceived = true;
    });
    if (!terminalEventReceived) throw new Error("连接提前结束，请查看运行记录或重试。");
  },
};

export type StudioApi = typeof studioApi;
