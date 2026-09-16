/* eslint-disable @next/next/no-img-element -- DOM test stub for the image component. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Dialog } from "../../app/studio/components/ui/dialog";
import { SubmitTextarea } from "../../app/studio/components/ui/submit-textarea";
import { AgentPortrait } from "../../app/studio/components/ui/agent-portrait";
import { seedAgents } from "../../app/studio/defaults";
vi.mock("next/image", () => ({ default: ({ unoptimized, ...props }: Record<string, unknown>) => <img {...props} alt={String(props.alt ?? "")} data-unoptimized={String(unoptimized)} /> }));
afterEach(cleanup);
it("restores opener focus after closing and preserves backdrop dismissal opt out", () => {
  const opener = document.createElement("button");
  document.body.append(opener); opener.focus();
  const close = vi.fn();
  const view = render(<Dialog labelledBy="title" onClose={close}><h2 id="title">标题</h2><input aria-label="内容" /></Dialog>);
  expect(document.activeElement).toBe(screen.getByLabelText("内容"));
  fireEvent.click(view.container.querySelector('button[aria-hidden="true"]')!);
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(document.activeElement).toBe(opener);
  opener.remove();
});
it("submits only modifier Enter and respects a caller that prevents default", () => {
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const view = render(<form onSubmit={submit}><SubmitTextarea aria-label="问题" /></form>);
  fireEvent.keyDown(screen.getByLabelText("问题"), { key: "Enter" });
  expect(submit).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByLabelText("问题"), { key: "Enter", ctrlKey: true });
  fireEvent.keyDown(screen.getByLabelText("问题"), { key: "Enter", metaKey: true });
  expect(submit).toHaveBeenCalledTimes(2);
  view.rerender(<form onSubmit={submit}><SubmitTextarea aria-label="问题" onKeyDown={event => event.preventDefault()} /></form>);
  fireEvent.keyDown(screen.getByLabelText("问题"), { key: "Enter", ctrlKey: true });
  expect(submit).toHaveBeenCalledTimes(2);
});
it("optimizes local portrait assets with sizes and bypasses generated remote portraits", () => {
  const common = { alt: "人物", width: 1024, height: 1280, sizes: "176px", fallback: <span>等待</span> };
  const view = render(<AgentPortrait {...common} agent={seedAgents[0]} />);
  expect(screen.getByRole("img").getAttribute("data-unoptimized")).toBe("false");
  expect(screen.getByRole("img").getAttribute("sizes")).toBe("176px");
  view.rerender(<AgentPortrait {...common} agent={{ ...seedAgents[0], portraitUrl: "https://example.com/api/agent-images/generated.png" }} />);
  expect(screen.getByRole("img").getAttribute("data-unoptimized")).toBe("true");
});
