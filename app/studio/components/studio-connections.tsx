import { TopBar } from "./top-bar";
import { AgentRail } from "./agent-rail";
import { CastStrip } from "./agent-gallery";
import { AgentInspector } from "./agent-inspector";
import { EnsemblePanel } from "./ensemble-panel";
import { RunHistory } from "./run-history";
import { CreateAgentDialog, ConfirmDialog, ChatDialog } from "./dialogs";
import { useWorkspaceContext, useWorkspaceDisplayContext, useWorkspaceStatusContext, useEnsembleContext, useHealthContext, useArchiveContext, useChatContext, useStudioUIContext, useStudioActions } from "../state/studio-provider";

export function ConnectedTopBar() {
 const w=useWorkspaceStatusContext(); const ui=useStudioUIContext(); const a=useStudioActions();
 return <TopBar connection={w.connection} health={w.health} saveState={w.saveState} activeView={ui.activeView} onViewChange={a.changeView} />;
}


export function ConnectedAgentRail() {
 const w=useWorkspaceDisplayContext(); const e=useEnsembleContext(); const a=useStudioActions();
 return <AgentRail agents={e.agents} selectedId={w.selectedId} speakingId={e.speaking?.id} onSelect={w.setSelectedId} onCreate={a.openCreate} />;
}

export function ConnectedCastStrip() {
 const h=useHealthContext(); const w=useWorkspaceDisplayContext(); const e=useEnsembleContext(); const a=useStudioActions();
 return <CastStrip groupName={w.groupName} agents={e.agents} selectedId={w.selectedId} health={h.health} speakingId={e.speaking?.id} generatingPortraits={w.generatingPortraits} portraitErrors={w.portraitErrors} onGroupNameChange={w.updateGroupName} onGroupNameCommit={w.commitGroupName} onSelect={w.setSelectedId} onChat={a.openChat} onCreate={a.openCreate} />;
}


export function ConnectedAgentInspector() {
 const w=useWorkspaceContext(); const a=useStudioActions(); const agent=w.selected;
 if(!agent) return null;
 return <AgentInspector agent={agent} agentCount={w.agents.length} health={w.health} tools={w.tools} generatingPortrait={w.generatingPortraits.includes(agent.id)} portraitError={w.portraitErrors[agent.id]} deletingAgent={w.deletingAgent} deleteError={w.deleteError} onUpdate={w.updateSelected} onGeneratePortrait={() => void w.generatePortrait(agent.id)} onDelete={a.requestDelete} />;
}

export function ConnectedEnsemblePanel() {
 const e=useEnsembleContext(); const h=useHealthContext(); const a=useStudioActions();
 return <><EnsemblePanel agents={e.agents} health={h.health} models={h.models} model={h.model} background={e.storyBackground} question={e.question} conversation={e.conversation} running={e.running} speaking={e.speaking} onModelChange={h.setModel} onBackgroundChange={e.setStoryBackground} onQuestionChange={e.setQuestion} onSubmit={a.askEnsemble} onStop={e.stop} onClear={e.clear} />{e.truncated && <button type="button" onClick={() => a.changeView("runs")}>查看运行记录</button>}</>;
}

export function ConnectedRunHistory() {
 const archive=useArchiveContext();
 return <RunHistory runs={archive.runs} selectedRun={archive.selectedRun} loading={archive.loading} error={archive.error} onSelect={archive.select} onRefresh={() => void archive.load()} />;
}

export function StudioDialogs() {
  const chat = useChatContext();
  const ui = useStudioUIContext();
  const actions = useStudioActions();
  return <>
    {ui.creatingAgent && <ConnectedCreateDialog />}
    {ui.confirmingDelete && <ConnectedConfirmDialog />}
    {chat.agent && <ChatDialog agent={chat.agent} messages={chat.messages} input={chat.input} chatting={chat.chatting} onInputChange={chat.setInput} onClose={chat.close} onSubmit={actions.sendChat} />}
  </>;
}

function ConnectedCreateDialog() {
  const workspace = useWorkspaceContext();
  const ui = useStudioUIContext();
  const actions = useStudioActions();
  return <CreateAgentDialog draft={ui.newAgent} error={workspace.createError} onDraftChange={ui.setNewAgent} onClose={actions.closeCreate} onSubmit={actions.submitNewAgent} />;
}

function ConnectedConfirmDialog() {
  const workspace = useWorkspaceContext();
  const actions = useStudioActions();
  const agent = workspace.selected;
  if (!agent) return null;
  return <ConfirmDialog title={`删除 ${agent.name}`} body={`${agent.name} 的人物配置和生成形象会被永久删除，之后不会再参与群聊。`} confirmLabel={workspace.deletingAgent ? "正在删除…" : `删除 ${agent.name}`} busy={workspace.deletingAgent} onCancel={actions.cancelDelete} onConfirm={actions.confirmDelete} />;
}
