import type { Agent, ChatMessage, EnsembleLine, Health, ModelOption, RunEvent, RunOptions, RunSummary, StudioSettings } from "./types";

export function apiBase(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:8000";
  return `http://${window.location.hostname}:8000`;
}

/** FastAPI reports problems as `{ detail }`; anything else falls back to the raw body. */
async function failureMessage(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  try {
    const payload = JSON.parse(body) as { detail?: unknown };
    if (typeof payload?.detail === "string") return payload.detail;
  } catch { /* Not JSON: the body text is the most useful thing we have. */ }
  return body.trim() || response.statusText || `请求失败（${response.status}）`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, init);
  if (!response.ok) throw new Error(await failureMessage(response));
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

const jsonHeaders = { "Content-Type": "application/json" };

export const studioApi = {
  bootstrap: () => Promise.all([
    request<Health>("/api/health"),
    request<Agent[]>("/api/agents"),
    request<StudioSettings>("/api/settings"),
  ]),
  updateSettings: (settings: StudioSettings) => request<StudioSettings>("/api/settings", {
    method: "PUT", headers: jsonHeaders, body: JSON.stringify(settings),
  }),
  createAgent: (agent: Agent) => request<Agent>("/api/agents", {
    method: "POST", headers: jsonHeaders, body: JSON.stringify(agent),
  }),
  updateAgent: (agent: Agent) => request<Agent>(`/api/agents/${agent.id}`, {
    method: "PUT", headers: jsonHeaders, body: JSON.stringify(agent),
  }),
  deleteAgent: (agentId: string) => request<void>(`/api/agents/${agentId}`, { method: "DELETE" }),
  generatePortrait: (agentId: string) => request<Agent>(`/api/agents/${agentId}/portrait`, { method: "POST" }),
  listModels: () => request<{ provider: string; data: ModelOption[] }>("/api/models"),
  listRuns: () => request<RunSummary[]>("/api/runs?limit=100"),
  getRun: (runId: string) => request<RunSummary>(`/api/runs/${runId}`),
  chat: (agentId: string, message: string, history: ChatMessage[], options: RunOptions = {}) => request<{ reply: string }>(`/api/agents/${agentId}/chat`, {
    method: "POST",
    headers: jsonHeaders,
    signal: options.signal,
    body: JSON.stringify({ message, history: history.slice(-20), model: options.model }),
  }),
  async runEnsemble(
    background: string,
    prompt: string,
    agentIds: string[],
    history: EnsembleLine[],
    onEvent: (event: RunEvent) => void,
    options: RunOptions = {},
  ) {
    const response = await fetch(`${apiBase()}/api/runs`, {
      method: "POST",
      headers: jsonHeaders,
      signal: options.signal,
      body: JSON.stringify({ background, prompt, agent_ids: agentIds, history: history.slice(-60), model: options.model }),
    });
    if (!response.ok || !response.body) throw new Error(await failureMessage(response));
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let terminalEventReceived = false;
    function emit(line: string) {
      if (!line.trim()) return;
      const event = JSON.parse(line) as RunEvent;
      onEvent(event);
      if (event.type === "complete" || event.type === "error") terminalEventReceived = true;
    }
    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) emit(line);
        if (done) {
          emit(buffer);
          break;
        }
      }
      if (!terminalEventReceived) throw new Error("连接提前结束，请查看运行记录或重试。");
    } finally {
      try { await reader.cancel(); } catch { /* The stream may already be closed or aborted. */ } finally { reader.releaseLock(); }
    }
  },
};

/** True when a rejection came from the caller stopping the request on purpose. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException ? error.name === "AbortError" : (error as { name?: string })?.name === "AbortError";
}

export function portraitSource(agent: Agent): string {
  if (!agent.portraitUrl) return "";
  return agent.portraitUrl.startsWith("/api/") ? `${apiBase()}${agent.portraitUrl}` : agent.portraitUrl;
}
