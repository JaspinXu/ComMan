import { Profiler, memo, type ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConnectedTopBar, ConnectedAgentRail, ConnectedCastStrip, ConnectedEnsemblePanel, ConnectedAgentInspector, StudioDialogs } from "../../app/studio/components/studio-connections";
import { StudioProvider } from "../../app/studio/state/studio-provider";
import { seedAgents } from "../../app/studio/defaults";

const { commits } = vi.hoisted(() => ({ commits: [] as string[] }));
vi.mock("../../app/studio/components/top-bar", async importOriginal => {
  const original = await importOriginal<typeof import("../../app/studio/components/top-bar")>();
  const Tracked = (props: ComponentProps<typeof original.TopBar>) => <Profiler id="topbar" onRender={name => commits.push(name)}><original.TopBar {...props} /></Profiler>;
  return { ...original, TopBar: Tracked };
});
vi.mock("../../app/studio/components/agent-rail", async importOriginal => {
  const original = await importOriginal<typeof import("../../app/studio/components/agent-rail")>();
  const Tracked = (props: ComponentProps<typeof original.AgentRail>) => <Profiler id="rail" onRender={name => commits.push(name)}><original.AgentRail {...props} /></Profiler>;
  return { ...original, AgentRail: memo(Tracked) };
});
vi.mock("../../app/studio/components/agent-gallery", async importOriginal => {
  const original = await importOriginal<typeof import("../../app/studio/components/agent-gallery")>();
  const Tracked = (props: ComponentProps<typeof original.CastStrip>) => <Profiler id="cast" onRender={name => commits.push(name)}><original.CastStrip {...props} /></Profiler>;
  return { ...original, CastStrip: memo(Tracked) };
});
vi.mock("../../app/studio/components/agent-inspector", async importOriginal => {
  const original = await importOriginal<typeof import("../../app/studio/components/agent-inspector")>();
  const Tracked = (props: ComponentProps<typeof original.AgentInspector>) => <Profiler id="inspector" onRender={name => commits.push(name)}><original.AgentInspector {...props} /></Profiler>;
  return { ...original, AgentInspector: Tracked };
});
vi.mock("../../app/studio/components/ensemble-panel", async importOriginal => {
  const original = await importOriginal<typeof import("../../app/studio/components/ensemble-panel")>();
  const Tracked = (props: ComponentProps<typeof original.EnsemblePanel>) => <Profiler id="ensemble" onRender={name => commits.push(name)}><original.EnsemblePanel {...props} /></Profiler>;
  return { ...original, EnsemblePanel: Tracked };
});
vi.mock("../../app/studio/api", async importOriginal => {
  const original = await importOriginal<typeof import("../../app/studio/api")>();
  return { ...original, studioApi: {
    ...original.studioApi,
    bootstrap: vi.fn(async () => ({
      health: { ok: false, error: new Error() },
      agents: { ok: true, value: seedAgents },
      settings: { ok: true, value: { groupName: "profile-ready" } },
    })),
    updateAgent: vi.fn(async agent => agent),
    updateSettings: vi.fn(async settings => settings),
  } };
});
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

it("limits persona editing to inspector and save status across six profiled feature boundaries", async () => {

  const regions = {
    topbar: <ConnectedTopBar />,
    rail: <ConnectedAgentRail />,
    cast: <ConnectedCastStrip />,
    inspector: <ConnectedAgentInspector />,
    ensemble: <ConnectedEnsemblePanel />,
    dialogs: <StudioDialogs />,
  };
  render(<StudioProvider>{Object.entries(regions).map(([id, node]) => <Profiler key={id} id={id} onRender={name => { if (name === "dialogs") commits.push(name); }}>{node}</Profiler>)}</StudioProvider>);
  await waitFor(() => expect((screen.getByLabelText("团体名称") as HTMLInputElement).value).toBe("profile-ready"));
  fireEvent.click(screen.getByRole("tab", { name: "内心" }));
  expect(commits.length).toBeGreaterThan(0);
  commits.length = 0;
  await userEvent.type(screen.getByLabelText("世界观 / 判断原则"), "a");
  expect(screen.getByText("正在保存")).toBeTruthy();
  expect([...new Set(commits)].sort()).toEqual(["inspector", "topbar"]);
  expect(new Set(commits).size).toBeLessThanOrEqual(3);
  commits.length = 0;
  await userEvent.type(screen.getByLabelText("世界观 / 判断原则"), "b");
  expect([...new Set(commits)]).toEqual(["inspector"]);
  commits.length = 0;
  await waitFor(() => expect(screen.getByText("已保存到 SQLite")).toBeTruthy());
  expect([...new Set(commits)].sort()).toEqual(["inspector", "topbar"]);
});




