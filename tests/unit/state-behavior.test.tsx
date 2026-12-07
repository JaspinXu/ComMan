import {
  writeDraft,
  writeAgentDraft,
  readAgentDrafts,
  agentFingerprint,
} from "../../app/studio/lib/draft-journal";
import { ApiError } from "../../app/studio/lib/api/http";
import { apiBase } from "../../app/studio/config/env";
const draftKey = (key: string) =>
  `comman-draft-v2:${encodeURIComponent(apiBase())}:${key}`;
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useWorkspace,
  useRunArchive,
  useDirectChat,
  useEnsemble,
} from "../../app/studio/hooks";
import { useAgentPersistence } from "../../app/studio/hooks/use-agent-persistence";
import { studioApi } from "../../app/studio/api";
import { seedAgents } from "../../app/studio/defaults";
import type { RunSummary } from "../../app/studio/types";
vi.mock("../../app/studio/api", () => ({
  studioApi: {
    bootstrap: vi.fn(),
    updateAgent: vi.fn(),
    updateSettings: vi.fn(),
    createAgent: vi.fn(),
    deleteAgent: vi.fn(),
    generatePortrait: vi.fn(),
    listRuns: vi.fn(),
    getRun: vi.fn(),
    chat: vi.fn(),
    chatStream: vi.fn(),
    runEnsemble: vi.fn(),
  },
  isAbortError: (e: Error) => e.name === "AbortError",
}));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const record = (id: string) =>
  ({
    id,
    background: "b",
    prompt: "p",
    provider: "demo",
    model: "m",
    status: "completed",
    created_at: "now",
    events: [],
  }) as RunSummary;
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(studioApi.bootstrap).mockResolvedValue({
    health: { ok: false, error: new Error() },
    agents: { ok: true, value: seedAgents },
    settings: { ok: true, value: { groupName: "ready" } },
  });
  vi.mocked(studioApi.updateAgent).mockImplementation(async (a) => a);
  vi.mocked(studioApi.updateSettings).mockImplementation(async (s) => s);
});
afterEach(() => vi.useRealTimers());
describe("lifecycle and ordering", () => {
  it("serializes writes so a slow old request cannot overwrite a later edit", async () => {
    vi.useFakeTimers();
    const first = deferred<(typeof seedAgents)[number]>();
    vi.mocked(studioApi.updateAgent).mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useAgentPersistence());
    act(() => result.current.persist({ ...seedAgents[0], name: "old" }));
    await act(() => vi.advanceTimersByTimeAsync(450));
    act(() => result.current.persist({ ...seedAgents[0], name: "new" }));
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(1);
    await act(async () => {
      first.resolve(seedAgents[0]);
      await first.promise;
    });
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(2);
    expect(vi.mocked(studioApi.updateAgent).mock.calls[1][0].name).toBe("new");
    expect(result.current.saveState).toBe("saved");
  });
  it("reports saved after a failed old write is superseded by a successful edit", async () => {
    vi.useFakeTimers();
    let reject!: (reason: Error) => void;
    const first = new Promise<(typeof seedAgents)[number]>(
      (_resolve, rejectPromise) => {
        reject = rejectPromise;
      },
    );
    vi.mocked(studioApi.updateAgent).mockReturnValueOnce(first);
    const { result } = renderHook(() => useAgentPersistence());
    act(() => result.current.persist({ ...seedAgents[0], name: "old" }));
    await act(() => vi.advanceTimersByTimeAsync(450));
    act(() => result.current.persist({ ...seedAgents[0], name: "latest" }));
    await act(() => vi.advanceTimersByTimeAsync(450));
    await act(async () => {
      reject(new Error("temporary"));
      await first.catch(() => {});
    });
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(2);
    expect(vi.mocked(studioApi.updateAgent).mock.calls[1][0].name).toBe(
      "latest",
    );
    expect(result.current.saveState).toBe("saved");
  });
  it("cancels pending timer and treats 404 as a completed deletion", async () => {
    vi.mocked(studioApi.deleteAgent).mockRejectedValue(new ApiError("gone", 404));
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    vi.useFakeTimers();
    act(() => result.current.updateSelected({ name: "pending" }));
    await act(() => result.current.deleteSelectedAgent());
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(studioApi.updateAgent).not.toHaveBeenCalled();
    expect(result.current.agents).toHaveLength(seedAgents.length - 1);
  });
  it("retains concurrently created agents while deleting an older agent", async () => {
    const deletion = deferred<void>();
    vi.mocked(studioApi.deleteAgent).mockReturnValue(deletion.promise);
    const created = { ...seedAgents[0], id: "created" };
    vi.mocked(studioApi.createAgent).mockResolvedValue(created);
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    let removing: Promise<boolean>;
    act(() => {
      removing = result.current.deleteSelectedAgent();
    });
    await act(() =>
      result.current.createAgent(
        {
          name: "new",
          role: "role",
          englishName: "",
          initials: "",
          color: "#fff",
        },
        4,
      ),
    );
    await act(async () => {
      deletion.resolve();
      await removing;
    });
    expect(result.current.agents.some((a) => a.id === "created")).toBe(true);
    expect(result.current.selectedId).toBe("created");
  });
  it("persists group settings when the page hides and avoids duplicate flush", async () => {
    const { result, unmount } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    act(() => result.current.updateGroupName(" updated "));
    act(() => window.dispatchEvent(new Event("pagehide")));
    unmount();
    expect(studioApi.updateSettings).toHaveBeenCalledExactlyOnceWith(
      { groupName: "updated" },
      { keepalive: true },
    );
  });
  it("does not exceed the keepalive body quota", () => {
    const { result } = renderHook(() => useAgentPersistence());
    act(() =>
      result.current.persist({
        ...seedAgents[0],
        worldview: "x".repeat(65536),
      }),
    );
    act(() => window.dispatchEvent(new Event("pagehide")));
    expect(studioApi.updateAgent).not.toHaveBeenCalled();
  });
});
describe("archive asynchronous selection", () => {
  it("ignores stale response completion", async () => {
    const old = deferred<RunSummary>();
    vi.mocked(studioApi.getRun).mockImplementation((id) =>
      id === "old" ? old.promise : Promise.resolve(record(id)),
    );
    const { result } = renderHook(() => useRunArchive());
    let pending: Promise<void>;
    act(() => {
      pending = result.current.select("old");
    });
    await act(() => result.current.select("new"));
    await act(async () => {
      old.resolve(record("old"));
      await pending;
    });
    expect(result.current.selectedRun?.id).toBe("new");
  });
  it("reads fresh runs every time the archive opens", async () => {
    vi.mocked(studioApi.listRuns)
      .mockResolvedValueOnce([record("first")])
      .mockResolvedValueOnce([record("second"), record("first")]);
    vi.mocked(studioApi.getRun).mockImplementation(async (id) => record(id));
    const { result } = renderHook(() => useRunArchive());
    await act(() => result.current.load());
    await act(() => result.current.load());
    expect(studioApi.listRuns).toHaveBeenCalledTimes(2);
    expect(result.current.runs.map((run) => run.id)).toEqual(["second", "first"]);
    expect(result.current.selectedRun?.id).toBe("second");
  });
});
describe("conversations", () => {
  it("ignores a reply from a closed direct chat", async () => {
    const gate = deferred<void>();
    vi.mocked(studioApi.chatStream).mockImplementation(
      async (_agent, _message, _history, onEvent) => {
        await gate.promise;
        onEvent({ type: "reply", content: "stale", metadata: {} });
      },
    );
    const { result } = renderHook(() => useDirectChat(seedAgents, undefined));
    act(() => result.current.open(seedAgents[0].id));
    act(() => result.current.setInput("hello"));
    let pending: Promise<void>;
    act(() => {
      pending = result.current.send();
    });
    act(() => result.current.close());
    act(() => result.current.open(seedAgents[1].id));
    await act(async () => {
      gate.resolve();
      await pending;
    });
    expect(result.current.messages).toEqual([]);
    expect(
      vi.mocked(studioApi.chatStream).mock.calls[0][4]?.signal?.aborted,
    ).toBe(true);
  });
  it("streams a direct reply, its tools, and keeps failures out of history", async () => {
    vi.mocked(studioApi.chatStream)
      .mockImplementationOnce(async (_agent, _message, _history, onEvent) => {
        onEvent({ type: "tool", content: "计算器（12*5） → 60", metadata: {} });
        onEvent({ type: "delta", content: "一共", metadata: {} });
        onEvent({ type: "delta", content: " 60", metadata: {} });
        onEvent({ type: "reply", content: "一共 60。", metadata: {} });
      })
      .mockImplementationOnce(async (_agent, _message, _history, onEvent) => {
        onEvent({ type: "error", content: "上游超时", metadata: {} });
      });
    const { result } = renderHook(() => useDirectChat(seedAgents, undefined));
    act(() => result.current.open(seedAgents[0].id));
    act(() => result.current.setInput("算一下"));
    await act(() => result.current.send());
    expect(result.current.messages[1]).toEqual({
      role: "assistant",
      content: "一共 60。",
      streaming: false,
      tools: ["计算器（12*5） → 60"],
    });
    act(() => result.current.setInput("再来"));
    await act(() => result.current.send());
    expect(result.current.messages[3]).toMatchObject({
      content: "暂时无法回复：上游超时",
      failed: true,
    });
    expect(result.current.chatting).toBe(false);
  });
  it("grows one line per agent from deltas and settles it on the stored message", async () => {
    vi.mocked(studioApi.runEnsemble).mockImplementation(
      async (_b, _p, _a, _h, onEvent) => {
        const who = { agent_id: "a", agent_name: "A" };
        onEvent({ type: "delta", content: "先", ...who });
        onEvent({ type: "tool", content: "查看时间 → 2026", ...who });
        onEvent({ type: "delta", content: "说", ...who });
        onEvent({ type: "message", content: "先说。", ...who });
        onEvent({ type: "delta", content: "半句", agent_id: "b", agent_name: "B" });
        throw new Error("断线");
      },
    );
    const { result } = renderHook(() => useEnsemble(seedAgents, undefined));
    act(() => result.current.setQuestion("go"));
    await act(() => result.current.ask());
    const [user, first, second, system] = result.current.conversation;
    expect(user.speaker_type).toBe("user");
    expect(first).toMatchObject({ content: "先说。", tools: ["查看时间 → 2026"], streaming: false });
    expect(second).toMatchObject({ content: "半句", streaming: false });
    expect(system.speaker_type).toBe("system");
  });
  it("bounds the visible ensemble to the shared limit", async () => {
    vi.mocked(studioApi.runEnsemble).mockImplementation(
      async (_b, _p, _a, _h, onEvent) => {
        for (let i = 0; i < 210; i++)
          onEvent({
            type: "message",
            content: String(i),
            agent_id: "a",
            agent_name: "A",
          });
      },
    );
    const { result } = renderHook(() => useEnsemble(seedAgents, undefined));
    act(() => result.current.setQuestion("go"));
    await act(() => result.current.ask());
    expect(result.current.conversation).toHaveLength(200);
    expect(result.current.truncated).toBe(true);
    expect(result.current.conversation[0].content).toBe("10");
  });
});

describe("durable drafts and reconciliation", () => {
  it("recovers edits after an ambiguous failed deletion without an immediate PUT", async () => {
    vi.mocked(studioApi.deleteAgent).mockRejectedValue(new Error("ambiguous"));
    const first = renderHook(() => useWorkspace());
    await waitFor(() => expect(first.result.current.groupName).toBe("ready"));
    act(() => first.result.current.updateSelected({ name: "retained draft" }));
    await act(() => first.result.current.deleteSelectedAgent());
    first.unmount();
    expect(studioApi.updateAgent).not.toHaveBeenCalled();
    const second = renderHook(() => useWorkspace());
    await waitFor(() =>
      expect(second.result.current.selected?.name).toBe("retained draft"),
    );
  });
  it("never restores a deleted server id from the draft journal", async () => {
    vi.mocked(studioApi.deleteAgent).mockRejectedValue(new Error("ambiguous"));
    const first = renderHook(() => useWorkspace());
    await waitFor(() => expect(first.result.current.groupName).toBe("ready"));
    act(() => first.result.current.updateSelected({ name: "deleted draft" }));
    await act(() => first.result.current.deleteSelectedAgent());
    first.unmount();
    vi.mocked(studioApi.bootstrap).mockResolvedValue({
      health: { ok: false, error: new Error() },
      agents: { ok: true, value: seedAgents.slice(1) },
      settings: { ok: true, value: { groupName: "ready" } },
    });
    const second = renderHook(() => useWorkspace());
    await waitFor(() =>
      expect(second.result.current.agents).toHaveLength(seedAgents.length - 1),
    );
    expect(
      second.result.current.agents.some((a) => a.id === seedAgents[0].id),
    ).toBe(false);
    expect(
      localStorage.getItem(draftKey(`agent:${seedAgents[0].id}`)),
    ).toBeNull();
  });
  it("journals the newest agent and settings while older requests are in flight", async () => {
    const old = deferred<(typeof seedAgents)[number]>();
    const oldSettings = deferred<{ groupName: string }>();
    vi.mocked(studioApi.updateAgent).mockReturnValueOnce(old.promise);
    vi.mocked(studioApi.updateSettings).mockReturnValueOnce(
      oldSettings.promise,
    );
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    vi.useFakeTimers();
    act(() => {
      result.current.updateSelected({ name: "old" });
      result.current.updateGroupName("old");
    });
    await act(() => vi.advanceTimersByTimeAsync(450));
    act(() => {
      result.current.updateSelected({ name: "latest" });
      result.current.updateGroupName("latest");
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(1);
    expect(studioApi.updateSettings).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(localStorage.getItem(draftKey(`agent:${seedAgents[0].id}`))!)
        .agent.name,
    ).toBe("latest");
    expect(
      JSON.parse(localStorage.getItem(draftKey("settings"))!).groupName,
    ).toBe("latest");
    await act(async () => {
      old.resolve(seedAgents[0]);
      oldSettings.resolve({ groupName: "old" });
    });
    expect(
      JSON.parse(localStorage.getItem(draftKey(`agent:${seedAgents[0].id}`))!)
        .agent.name,
    ).toBe("latest");
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(
      localStorage.getItem(draftKey(`agent:${seedAgents[0].id}`)),
    ).toBeNull();
    expect(localStorage.getItem(draftKey("settings"))).toBeNull();
  });
  it("preserves edits and newly created agents when delayed bootstrap resolves", async () => {
    const boot = deferred<Awaited<ReturnType<typeof studioApi.bootstrap>>>();
    vi.mocked(studioApi.bootstrap).mockReturnValue(boot.promise);
    vi.mocked(studioApi.createAgent).mockResolvedValue({
      ...seedAgents[0],
      id: "created",
    });
    const { result } = renderHook(() => useWorkspace());
    act(() => {
      result.current.updateSelected({ name: "local" });
      result.current.updateGroupName("local group");
    });
    await act(() =>
      result.current.createAgent(
        {
          name: "created",
          role: "role",
          englishName: "",
          initials: "",
          color: "#fff",
        },
        4,
      ),
    );
    await act(async () => {
      boot.resolve({
        health: { ok: false, error: new Error() },
        agents: { ok: true, value: seedAgents },
        settings: { ok: true, value: { groupName: "server" } },
      });
    });
    expect(result.current.agents[0].name).toBe("local");
    expect(result.current.groupName).toBe("local group");
    expect(result.current.selectedId).toBe("created");
    expect(result.current.agents).toHaveLength(seedAgents.length + 1);
  });
});

describe("archive publication races", () => {
  it("does not let an older list response overwrite a newer load", async () => {
    const old = deferred<RunSummary[]>();
    vi.mocked(studioApi.listRuns)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue([record("new")]);
    vi.mocked(studioApi.getRun).mockImplementation(async (id) => record(id));
    const { result } = renderHook(() => useRunArchive());
    let pending: Promise<void>;
    act(() => {
      pending = result.current.load();
    });
    await act(() => result.current.load());
    await act(async () => {
      old.resolve([record("old")]);
      await pending;
    });
    expect(result.current.runs[0].id).toBe("new");
    expect(result.current.selectedRun?.id).toBe("new");
  });
});

describe("draft journal boundaries", () => {
  it("scopes recovery to the API deployment", () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE", "https://first.example");
    writeAgentDraft(seedAgents[0], null);
    vi.stubEnv("NEXT_PUBLIC_API_BASE", "https://second.example");
    expect(readAgentDrafts()).toEqual([]);
    vi.stubEnv("NEXT_PUBLIC_API_BASE", "https://first.example");
    expect(readAgentDrafts()).toHaveLength(1);
    vi.unstubAllEnvs();
  });
  it("rejects malformed persisted agents", () => {
    writeDraft("agent:bad", { id: "bad" });
    expect(readAgentDrafts()).toEqual([]);
  });
  it("continues saving if persistent storage is unavailable", async () => {
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });
    vi.useFakeTimers();
    const { result } = renderHook(() => useAgentPersistence());
    act(() => result.current.persist({ ...seedAgents[0], name: "works" }));
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(1);
    storage.mockRestore();
  });
});

describe("stale edits and portraits", () => {
  it("drops a draft whose server version changed elsewhere", async () => {
    const edited = { ...seedAgents[0], name: "old local draft" };
    writeAgentDraft(edited, agentFingerprint(seedAgents[0]));
    const changedElsewhere = { ...seedAgents[0], quote: "changed on another device" };
    vi.mocked(studioApi.bootstrap).mockResolvedValue({
      health: { ok: false, error: new Error() },
      agents: { ok: true, value: [changedElsewhere, ...seedAgents.slice(1)] },
      settings: { ok: true, value: { groupName: "ready" } },
    });
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    expect(result.current.agents[0].quote).toBe("changed on another device");
    expect(result.current.agents[0].name).toBe(seedAgents[0].name);
    expect(localStorage.getItem(draftKey(`agent:${seedAgents[0].id}`))).toBeNull();
    expect(studioApi.updateAgent).not.toHaveBeenCalled();
  });
  it("re-saves pending edits when deletion is definitively rejected", async () => {
    vi.mocked(studioApi.deleteAgent).mockRejectedValue(
      new ApiError("At least one Agent must remain", 409),
    );
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    vi.useFakeTimers();
    act(() => result.current.updateSelected({ name: "keep me" }));
    await act(() => result.current.deleteSelectedAgent());
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(studioApi.updateAgent).mock.calls[0][0].name).toBe("keep me");
  });
  it("gives unsaved edits the newly generated portrait", async () => {
    const portrait = deferred<(typeof seedAgents)[number]>();
    vi.mocked(studioApi.generatePortrait).mockReturnValue(portrait.promise);
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("ready"));
    let generating!: Promise<void>;
    act(() => {
      generating = result.current.generatePortrait(seedAgents[0].id);
    });
    vi.useFakeTimers();
    act(() => result.current.updateSelected({ name: "typed while generating" }));
    await act(async () => {
      portrait.resolve({ ...seedAgents[0], portraitUrl: "/api/agent-images/new.png" });
      await generating;
    });
    await act(() => vi.advanceTimersByTimeAsync(500));
    const sent = vi.mocked(studioApi.updateAgent).mock.calls.at(-1)![0];
    expect(sent.name).toBe("typed while generating");
    expect(sent.portraitUrl).toBe("/api/agent-images/new.png");
    expect(result.current.agents[0].portraitUrl).toBe("/api/agent-images/new.png");
  });
  it("debounces draft journaling instead of writing every keystroke", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    vi.useFakeTimers();
    const { result } = renderHook(() => useAgentPersistence());
    act(() => {
      for (const name of ["a", "ab", "abc", "abcd"])
        result.current.persist({ ...seedAgents[0], name });
    });
    expect(setItem).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(setItem).toHaveBeenCalledTimes(1);
    setItem.mockRestore();
  });
});
