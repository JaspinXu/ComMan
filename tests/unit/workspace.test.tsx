import { StrictMode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspace, useRunArchive } from "../../app/studio/hooks";
import { studioApi } from "../../app/studio/api";
import { seedAgents } from "../../app/studio/defaults";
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
  },
  isAbortError: (e: Error) => e.name === "AbortError",
}));
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(studioApi.bootstrap).mockResolvedValue({
    health: { ok: false, error: new Error("offline") },
    agents: { ok: true, value: seedAgents },
    settings: { ok: true, value: { groupName: "test" } },
  } as never);
  vi.mocked(studioApi.updateAgent).mockImplementation(async (a) => a);
  vi.mocked(studioApi.updateSettings).mockImplementation(async (a) => a);
});
afterEach(() => vi.useRealTimers());
describe("workspace persistence", () => {
  it("coalesces StrictMode edits outside state updater", async () => {
    const { result } = renderHook(() => useWorkspace(), {
      wrapper: StrictMode,
    });
    await waitFor(() => expect(result.current.groupName).toBe("test"));
    vi.useFakeTimers();
    act(() => {
      for (const name of ["a", "ab", "abc", "abcd", "abcde"])
        result.current.updateSelected({ name });
    });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(studioApi.updateAgent).mock.calls[0][0].name).toBe(
      "abcde",
    );
  });
  it("keeps successful empty agents and settings when health fails", async () => {
    vi.mocked(studioApi.bootstrap).mockResolvedValue({
      health: { ok: false, error: new Error() },
      agents: { ok: true, value: [] },
      settings: { ok: true, value: { groupName: "empty" } },
    } as never);
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("empty"));
    expect(result.current.agents).toEqual([]);
    expect(result.current.selected).toBeUndefined();
    expect(result.current.connection).toBe("degraded");
  });
  it("does not resurrect an agent when deletion fails", async () => {
    vi.mocked(studioApi.deleteAgent).mockRejectedValue(new Error("failed"));
    const { result } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("test"));
    await act(() => result.current.deleteSelectedAgent());
    expect(studioApi.updateAgent).not.toHaveBeenCalled();
    expect(result.current.agents).toHaveLength(seedAgents.length);
  });
  it("flushes pending edits once across pagehide and unmount", async () => {
    const { result, unmount } = renderHook(() => useWorkspace());
    await waitFor(() => expect(result.current.groupName).toBe("test"));
    act(() => result.current.updateSelected({ name: "leaving" }));
    act(() => window.dispatchEvent(new Event("pagehide")));
    unmount();
    expect(studioApi.updateAgent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(studioApi.updateAgent).mock.calls[0][1]).toEqual({
      keepalive: true,
    });
  });
});
describe("archive", () => {
  it("refreshes the list and newest detail on every load", async () => {
    const run = { id: "r", events: [] } as never;
    vi.mocked(studioApi.listRuns).mockResolvedValue([run]);
    vi.mocked(studioApi.getRun).mockResolvedValue(run);
    const { result } = renderHook(() => useRunArchive());
    await act(() => result.current.load());
    await act(() => result.current.load());
    expect(studioApi.listRuns).toHaveBeenCalledTimes(2);
    expect(studioApi.getRun).toHaveBeenCalledTimes(2);
  });
});
