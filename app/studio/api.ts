import type { Agent, ChatMessage, EnsembleLine, Health, RunEvent, RunSummary, StudioSettings } from "./types";

export function apiBase(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:8000";
  return `http://${window.location.hostname}:8000`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, init);
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.detail ?? response.statusText ?? "请求失败");
  }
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
  listRuns: () => request<RunSummary[]>("/api/runs?limit=100"),
  getRun: (runId: string) => request<RunSummary>(`/api/runs/${runId}`),
  chat: (agentId: string, message: string, history: ChatMessage[]) => request<{ reply: string }>(`/api/agents/${agentId}/chat`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ message, history: history.slice(-20) }),
  }),
  async runEnsemble(
    background: string,
    prompt: string,
    agentIds: string[],
    history: EnsembleLine[],
    onEvent: (event: RunEvent) => void,
  ) {
    const response = await fetch(`${apiBase()}/api/runs`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ background, prompt, agent_ids: agentIds, history: history.slice(-60) }),
    });
    if (!response.ok || !response.body) throw new Error(await response.text());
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
      try { await reader.cancel(); } finally { reader.releaseLock(); }
    }
  },
};

export function portraitSource(agent: Agent): string {
  if (!agent.portraitUrl) return "";
  return agent.portraitUrl.startsWith("/api/") ? `${apiBase()}${agent.portraitUrl}` : agent.portraitUrl;
}
