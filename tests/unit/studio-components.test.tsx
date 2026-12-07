/* eslint-disable @next/next/no-img-element -- DOM test stub for the image component. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentInspector } from "../../app/studio/components/agent-inspector";
import { CreateAgentDialog, ChatDialog, ConfirmDialog } from "../../app/studio/components/dialogs";
import { CastStrip } from "../../app/studio/components/agent-gallery";
import { TopBar } from "../../app/studio/components/top-bar";
import { EnsemblePanel } from "../../app/studio/components/ensemble-panel";
import { RunHistory } from "../../app/studio/components/run-history";
import { seedAgents, blankAgent, fallbackTools } from "../../app/studio/defaults";
vi.mock("next/image", () => ({ default: ({ unoptimized, ...props }: Record<string, unknown>) => { void unoptimized; return <img {...props} alt={String(props.alt ?? "")} />; } }));
afterEach(cleanup);
const agent = seedAgents[0];
const noop = vi.fn();
const inspector = () => render(<AgentInspector agent={agent} agentCount={3} health={null} tools={fallbackTools} generatingPortrait={false} deletingAgent={false} deleteError="" onUpdate={noop} onGeneratePortrait={noop} onDelete={noop} />);
describe("persona UI behavior", () => {
  it("shows identity, custom attributes, manual portrait and deletion actions", () => {
    inspector();
    expect(screen.getByLabelText("性格")).toBeTruthy();
    expect(screen.queryByText("代表性表达")).toBeNull();
    expect(screen.getByText("自定义特征")).toBeTruthy();
    expect(screen.getByText("新人物暂用默认形象")).toBeTruthy();
    expect(screen.getByRole("button", { name: "未配置形象生成服务" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: `删除 ${agent.name}` }));
    expect(noop).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "{ }" }));
    expect(screen.getByText(/"schema": "ComMan\/v1"/).textContent).toContain('"customAttributes"');
  });
  it("adds custom attributes through the form", () => {
    inspector();
    fireEvent.change(screen.getByLabelText("新特征名称"), { target: { value: "习惯" } });
    fireEvent.change(screen.getByLabelText("新特征内容"), { target: { value: "先倾听" } });
    fireEvent.click(screen.getByRole("button", { name: "添加特征" }));
    expect(noop).toHaveBeenCalledWith({ customAttributes: [...agent.customAttributes, { name: "习惯", content: "先倾听" }] });
  });
  it("edits the group name and opens creation and direct chat", () => {
    render(<CastStrip groupName="产品共创小组" agents={seedAgents} selectedId={agent.id} health={null} generatingPortraits={[]} portraitErrors={{}} onGroupNameChange={noop} onGroupNameCommit={noop} onSelect={noop} onChat={noop} onCreate={noop} />);
    fireEvent.change(screen.getByLabelText("团体名称"), { target: { value: "团队" } });
    expect(noop).toHaveBeenCalledWith("团队");
    fireEvent.click(screen.getByRole("button", { name: `与 ${agent.name} 单独聊天` }));
    expect(noop).toHaveBeenCalledWith(agent.id);
    expect(screen.getAllByText("单聊")).toHaveLength(3);
    expect(screen.getByRole("button", { name: /添加新人物/ })).toBeTruthy();
    for (const text of ["导出全部配置", "服务端透明持久化", "没有隐藏人格层", "MULTI-AGENT COMPOSITION STUDIO"]) expect(screen.queryByText(text)).toBeNull();
  });
  it("navigates to the run archive", () => {
    render(<TopBar health={null} activeView="studio" saveState="idle" onViewChange={noop} />);
    fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
    expect(noop).toHaveBeenCalledWith("runs");
    expect(screen.getByText("ComMan")).toBeTruthy();
    for (const text of ["场景库", "需求探索", "方案设计", "观点辩论", "风险评审"]) expect(screen.queryByText(text)).toBeNull();
    cleanup();
    render(<RunHistory runs={[]} selectedRun={null} loading={false} error="" onSelect={noop} onRefresh={noop} />);
    expect(screen.getByRole("heading", { name: "运行记录" })).toBeTruthy();
    expect(screen.getByText("还没有运行记录")).toBeTruthy();
  });
  it("preserves accessible dialog names, field limits, Escape and chat backdrop behavior", () => {
    const close = vi.fn();
    render(<CreateAgentDialog draft={blankAgent} error="" onDraftChange={noop} onClose={close} onSubmit={noop} />);
    expect(screen.getByRole("dialog", { name: "创建一个具体的人" })).toBeTruthy();
    expect(screen.getByLabelText("姓名").getAttribute("maxlength")).toBe("80");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    cleanup(); close.mockClear();
    const { container } = render(<ChatDialog agent={agent} messages={[]} input="" chatting={false} onInputChange={noop} onClose={close} onStop={noop} onSubmit={noop} />);
    fireEvent.click(container.firstChild!);
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "发送" }).hasAttribute("disabled")).toBe(true);
    cleanup();
    const stop = vi.fn();
    render(<ChatDialog agent={agent} messages={[{ role: "user", content: "多少？" }, { role: "assistant", content: "大约", streaming: true, tools: ["计算器（12*5） → 60"] }]} input="" chatting={true} onInputChange={noop} onClose={close} onStop={stop} onSubmit={noop} />);
    expect(screen.getByRole("list", { name: "用到的工具" }).textContent).toContain("计算器（12*5） → 60");
    expect(screen.getByText("大约").className).toBe("typing");
    fireEvent.click(screen.getByRole("button", { name: "停止" }));
    expect(stop).toHaveBeenCalledTimes(1);
    cleanup();
    render(<ConfirmDialog title="删除" body="确认" confirmLabel="确认删除" busy={true} onCancel={close} onConfirm={noop} />);
    expect(screen.getByRole("alertdialog", { name: "删除" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "确认删除" }).hasAttribute("disabled")).toBe(true);
  });
  it("keeps ensemble scene, prompt and transcript visible and submits through its form", () => {
    const submit = vi.fn(event => event.preventDefault());
    render(<EnsemblePanel agents={seedAgents} health={null} models={[]} model="" background="共同背景" question="问题" conversation={[{ speaker_type: "agent", agent_id: agent.id, name: agent.name, content: "讨论内容" }]} running={false} speaking={null} onModelChange={noop} onBackgroundChange={noop} onQuestionChange={noop} onSubmit={submit} onStop={noop} onClear={noop} />);
    expect(screen.getByLabelText("整体故事背景").getAttribute("maxlength")).toBe("8000");
    expect(screen.getByText("依次回答 · 自主交流")).toBeTruthy();
    expect(screen.getByText("讨论内容")).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText("向所有 Agent 提问"), { key: "Enter", ctrlKey: true });
    expect(submit).toHaveBeenCalledOnce();
  });
  it("displays archive run details and supports selecting and refreshing stored runs", () => {
    const run = { id: "stored-run", status: "completed" as const, background: "保存的场景", prompt: "保存的问题", provider: "local-demo", model: "persona-rule-engine", created_at: "2026-09-16T00:00:00Z", updated_at: "2026-09-16T00:00:01Z", events: [{ type: "message" as const, sequence: 1, run_id: "stored-run", agent_id: agent.id, agent_name: agent.name, content: "保存的发言", metadata: {} }] };
    render(<RunHistory runs={[run]} selectedRun={run} loading={false} error="" onSelect={noop} onRefresh={noop} />);
    expect(screen.getByText("保存的场景")).toBeTruthy();
    expect(screen.getByText("保存的发言")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /保存的问题/ }));
    expect(noop).toHaveBeenCalledWith("stored-run");
    fireEvent.click(screen.getByRole("button", { name: "刷新记录" }));
    fireEvent.click(screen.getByRole("button", { name: "失败" }));
    expect(screen.getByText("没有符合这个状态的记录。")).toBeTruthy();
  });

  it("reports partial and unavailable connections without warning on successful bootstrap", () => {
    const view = render(<TopBar health={null} activeView="studio" saveState="idle" connection="online" onViewChange={noop} />);
    expect(screen.queryByRole("status")).toBeNull();
    view.rerender(<TopBar health={null} activeView="studio" saveState="idle" connection="degraded" onViewChange={noop} />);
    expect(screen.getByRole("status").textContent).toBe("部分数据未能读取，正在显示可用配置");
    view.rerender(<TopBar health={null} activeView="studio" saveState="idle" connection="offline" onViewChange={noop} />);
    expect(screen.getByRole("status").textContent).toBe("后端连接不可用，正在显示本地配置");
  });

});

