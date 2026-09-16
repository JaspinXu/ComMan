import { Profiler } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  StudioProvider,
  useWorkspaceContext,
} from "../../app/studio/state/studio-provider";
import { ConnectedEnsemblePanel } from "../../app/studio/components/studio-connections";
import { seedAgents } from "../../app/studio/defaults";
vi.mock("../../app/studio/api", () => ({
  studioApi: {
    bootstrap: vi.fn(async () => ({
      health: { ok: false, error: new Error() },
      agents: { ok: true, value: seedAgents },
      settings: { ok: true, value: { groupName: "ready" } },
    })),
    updateAgent: vi.fn(async (a: unknown) => a),
    updateSettings: vi.fn(async (a: unknown) => a),
  },
  isAbortError: () => false,
}));
function Edit() {
  const w = useWorkspaceContext();
  return (
    <>
      <span>{w.groupName}</span>
      <button onClick={() => w.updateSelected({ worldview: "changed" })}>
        edit persona
      </button>
    </>
  );
}
it("does not commit the ensemble panel when persona-only fields change", async () => {
  const commits = vi.fn();
  render(
    <StudioProvider>
      <Edit />
      <Profiler id="ensemble" onRender={commits}>
        <ConnectedEnsemblePanel />
      </Profiler>
    </StudioProvider>,
  );
  await waitFor(() => expect(screen.getByText("ready")).toBeTruthy());
  commits.mockClear();
  fireEvent.click(screen.getByText("edit persona"));
  expect(commits).not.toHaveBeenCalled();
});

