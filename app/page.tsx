"use client";

import { useState } from "react";
import { AgentInspector } from "./studio/components/agent-inspector";
import { AgentRail } from "./studio/components/agent-rail";
import { CastStrip } from "./studio/components/agent-gallery";
import { ChatDialog, ConfirmDialog, CreateAgentDialog } from "./studio/components/dialogs";
import { EnsemblePanel } from "./studio/components/ensemble-panel";
import { RunHistory } from "./studio/components/run-history";
import { TopBar } from "./studio/components/top-bar";
import { blankAgent } from "./studio/defaults";
import {
  useDirectChat, useEnsemble, useModelCatalogue, useRunArchive, useStudioView, useWorkspace,
} from "./studio/hooks";
import type { NewAgentDraft } from "./studio/types";

export default function Home() {
  const workspace = useWorkspace();
  const catalogue = useModelCatalogue(workspace.health);
  const ensemble = useEnsemble(workspace.agents, catalogue.override);
  const chat = useDirectChat(workspace.agents, catalogue.override);
  const archive = useRunArchive();
  const { activeView, changeView } = useStudioView(archive.load);

  const [creatingAgent, setCreatingAgent] = useState(false);
  const [newAgent, setNewAgent] = useState<NewAgentDraft>(blankAgent);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const { selected, agents } = workspace;

  function openChat(agentId: string) {
    workspace.setSelectedId(agentId);
    chat.open(agentId);
  }

  async function askEnsemble(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await ensemble.ask();
  }

  async function sendChat(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await chat.send();
  }

  async function submitNewAgent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await workspace.createAgent(newAgent, agents.length + 1);
    if (!created) return;
    setNewAgent(blankAgent);
    setCreatingAgent(false);
  }

  async function confirmDelete() {
    const removed = await workspace.deleteSelectedAgent();
    setConfirmingDelete(false);
    if (removed && chat.chatAgentId === selected.id) chat.close();
  }

  return <main className="app-shell">
    <TopBar
      health={workspace.health}
      activeView={activeView}
      saveState={workspace.saveState}
      onViewChange={changeView}
    />
    {activeView === "studio" ? <section className="workspace">
      <AgentRail
        agents={agents}
        selectedId={selected.id}
        speakingId={ensemble.speaking?.id}
        onSelect={workspace.setSelectedId}
        onCreate={() => setCreatingAgent(true)}
      />
      <section className="stage">
        <CastStrip
          groupName={workspace.groupName}
          agents={agents}
          selectedId={selected.id}
          health={workspace.health}
          speakingId={ensemble.speaking?.id}
          generatingPortraits={workspace.generatingPortraits}
          portraitErrors={workspace.portraitErrors}
          onGroupNameChange={workspace.updateGroupName}
          onGroupNameCommit={workspace.commitGroupName}
          onSelect={workspace.setSelectedId}
          onChat={openChat}
          onCreate={() => setCreatingAgent(true)}
        />
        <EnsemblePanel
          agents={agents}
          health={workspace.health}
          models={catalogue.models}
          model={catalogue.model}
          background={ensemble.storyBackground}
          question={ensemble.question}
          conversation={ensemble.conversation}
          running={ensemble.running}
          speaking={ensemble.speaking}
          onModelChange={catalogue.setModel}
          onBackgroundChange={ensemble.setStoryBackground}
          onQuestionChange={ensemble.setQuestion}
          onSubmit={askEnsemble}
          onStop={ensemble.stop}
          onClear={ensemble.clear}
        />
      </section>
      <AgentInspector
        agent={selected}
        agentCount={agents.length}
        health={workspace.health}
        tools={workspace.tools}
        generatingPortrait={workspace.generatingPortraits.includes(selected.id)}
        portraitError={workspace.portraitErrors[selected.id]}
        deletingAgent={workspace.deletingAgent}
        deleteError={workspace.deleteError}
        onUpdate={workspace.updateSelected}
        onGeneratePortrait={() => void workspace.generatePortrait(selected.id)}
        onDelete={() => setConfirmingDelete(true)}
      />
    </section> : <RunHistory
      runs={archive.runs}
      selectedRun={archive.selectedRun}
      loading={archive.loading}
      error={archive.error}
      onSelect={(runId) => void archive.select(runId)}
      onRefresh={() => void archive.load()}
    />}
    {creatingAgent && <CreateAgentDialog
      draft={newAgent}
      error={workspace.createError}
      onDraftChange={setNewAgent}
      onClose={() => { setCreatingAgent(false); workspace.setCreateError(""); }}
      onSubmit={submitNewAgent}
    />}
    {confirmingDelete && <ConfirmDialog
      title={`删除 ${selected.name}`}
      body={`${selected.name} 的人物配置和生成形象会被永久删除，之后不会再参与群聊。`}
      confirmLabel={workspace.deletingAgent ? "正在删除…" : `删除 ${selected.name}`}
      busy={workspace.deletingAgent}
      onCancel={() => setConfirmingDelete(false)}
      onConfirm={() => void confirmDelete()}
    />}
    {chat.agent && <ChatDialog
      agent={chat.agent}
      messages={chat.messages}
      input={chat.input}
      chatting={chat.chatting}
      onInputChange={chat.setInput}
      onClose={chat.close}
      onSubmit={sendChat}
    />}
  </main>;
}
