"use client";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  useWorkspace,
  useEnsemble,
  useDirectChat,
  useRunArchive,
  useModelCatalogue,
  useStudioView,
} from "../hooks";
import { blankAgent } from "../defaults";
import type { AgentIdentity, NewAgentDraft } from "../types";

function useEvent<A extends unknown[], R>(callback: (...args: A) => R) {
  const latest = useRef(callback);
  useLayoutEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
function context<T>(name: string) {
  const Context = createContext<T | null>(null);
  function useValue() {
    const value = useContext(Context);
    if (!value) throw new Error(`${name} requires StudioProvider`);
    return value;
  }
  return [Context, useValue] as const;
}
const [WorkspaceContext, useWorkspaceContext] =
  context<ReturnType<typeof useWorkspace>>("Workspace");
type WorkspaceDisplay = Pick<ReturnType<typeof useWorkspace>,
  "groupName" | "selectedId" | "setSelectedId" | "updateGroupName" |
  "commitGroupName" | "generatingPortraits" | "portraitErrors">;
const [WorkspaceDisplayContext, useWorkspaceDisplayContext] = context<WorkspaceDisplay>("WorkspaceDisplay");
type WorkspaceStatus = Pick<ReturnType<typeof useWorkspace>, "saveState" | "health" | "connection">;
const [WorkspaceStatusContext, useWorkspaceStatusContext] = context<WorkspaceStatus>("WorkspaceStatus");
const [CatalogueContext, useCatalogueContext] =
  context<ReturnType<typeof useModelCatalogue>>("Catalogue");
const [EnsembleContext, useEnsembleContext] = context<
  ReturnType<typeof useEnsemble> & { agents: AgentIdentity[] }
>("Ensemble");
const [ChatContext, useChatContext] =
  context<ReturnType<typeof useDirectChat>>("Chat");
const [ArchiveContext, useArchiveContext] =
  context<ReturnType<typeof useRunArchive>>("Archive");
type HealthValue = Pick<
  ReturnType<typeof useWorkspace>,
  "health" | "tools" | "connection"
> &
  ReturnType<typeof useModelCatalogue>;
const [HealthContext, useHealthContext] = context<HealthValue>("Health");
function useStudioState() {
  const workspace = useWorkspace();
  const catalogue = useModelCatalogue(workspace.health);
  // The cast and ensemble only display identity and send ids; the backend builds
  // prompts from stored personas. Keying on identity keeps persona typing from
  // re-rendering those subscribers.
  const identityJson = JSON.stringify(
    workspace.agents.map(
      ({ id, name, englishName, role, color, initials, portraitUrl }) => ({
        id,
        name,
        englishName,
        role,
        color,
        initials,
        portraitUrl,
      }),
    ),
  );
  const agents = useMemo<AgentIdentity[]>(() => JSON.parse(identityJson), [identityJson]);
  const ensemble = useEnsemble(agents, catalogue.override);
  const chat = useDirectChat(workspace.agents, catalogue.override);
  const archive = useRunArchive();
  const view = useStudioView(archive.load);
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [newAgent, setNewAgent] = useState<NewAgentDraft>(blankAgent);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const openChat = useEvent((id: string) => {
    workspace.setSelectedId(id);
    chat.open(id);
  });
  const askEnsemble = useEvent(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await ensemble.ask();
  });
  const sendChat = useEvent(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await chat.send();
  });
  const submitNewAgent = useEvent(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await workspace.createAgent(newAgent, workspace.agents.length + 1)) {
      setNewAgent(blankAgent);
      setCreatingAgent(false);
    }
  });
  const confirmDelete = useEvent(async () => {
    const id = workspace.selected?.id;
    const removed = await workspace.deleteSelectedAgent();
    setConfirmingDelete(false);
    if (removed && chat.chatAgentId === id) chat.close();
  });
  const openCreate = useCallback(() => setCreatingAgent(true), []);
  const closeCreate = useEvent(() => {
    setCreatingAgent(false);
    workspace.setCreateError("");
  });
  const requestDelete = useCallback(() => setConfirmingDelete(true), []);
  const cancelDelete = useCallback(() => setConfirmingDelete(false), []);
  const ui = useMemo(
    () => ({
      activeView: view.activeView,
      changeView: view.changeView,
      creatingAgent,
      newAgent,
      confirmingDelete,
      setCreatingAgent,
      setNewAgent,
      setConfirmingDelete,
      openChat,
      askEnsemble,
      sendChat,
      submitNewAgent,
      confirmDelete,
      openCreate,
      closeCreate,
      requestDelete,
      cancelDelete,
    }),
    [
      view.activeView,
      view.changeView,
      creatingAgent,
      newAgent,
      confirmingDelete,
      openChat,
      askEnsemble,
      sendChat,
      submitNewAgent,
      confirmDelete,
      openCreate,
      closeCreate,
      requestDelete,
      cancelDelete,
    ],
  );
  const actions = useMemo(
    () => ({
      openChat,
      askEnsemble,
      sendChat,
      submitNewAgent,
      confirmDelete,
      openCreate,
      closeCreate,
      requestDelete,
      cancelDelete,
      changeView: view.changeView,
    }),
    [
      openChat,
      askEnsemble,
      sendChat,
      submitNewAgent,
      confirmDelete,
      openCreate,
      closeCreate,
      requestDelete,
      cancelDelete,
      view.changeView,
    ],
  );
  return { workspace, catalogue, ensemble, chat, archive, ui, agents, actions };
}
const [StudioUIContext, useStudioUIContext] =
  context<ReturnType<typeof useStudioState>["ui"]>("StudioUI");
const [StudioActionsContext, useStudioActions] =
  context<ReturnType<typeof useStudioState>["actions"]>("StudioActions");
// Hook results contain stable actions; memoizing by shallow values prevents
// unrelated state changes from notifying the other context subscribers.
function useStableValue<T extends object>(value: T): T {
  const values = Object.values(value);
  // Each caller has a fixed object shape and key order. Compare its individual
  // fields, not the temporary wrapper object constructed on every render.
  // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
  return useMemo(() => value, values);
}
export function StudioProvider({ children }: { children: ReactNode }) {
  const state = useStudioState();
  const workspace = useStableValue(state.workspace);
  const display = useStableValue({
    groupName: workspace.groupName,
    selectedId: workspace.selectedId,
    setSelectedId: workspace.setSelectedId,
    updateGroupName: workspace.updateGroupName,
    commitGroupName: workspace.commitGroupName,
    generatingPortraits: workspace.generatingPortraits,
    portraitErrors: workspace.portraitErrors,
  });
  const status = useStableValue({ saveState: workspace.saveState, health: workspace.health, connection: workspace.connection });
  const catalogue = useStableValue(state.catalogue);
  const ensemble = useStableValue({ ...state.ensemble, agents: state.agents });
  const chat = useStableValue(state.chat);
  const archive = useStableValue(state.archive);
  const health = useStableValue({
    ...catalogue,
    health: workspace.health,
    connection: workspace.connection,
    tools: workspace.tools,
  });
  return (
    <WorkspaceDisplayContext.Provider value={display}>
    <WorkspaceStatusContext.Provider value={status}>
    <StudioActionsContext.Provider value={state.actions}>
      <HealthContext.Provider value={health}>
        <WorkspaceContext.Provider value={workspace}>
          <CatalogueContext.Provider value={catalogue}>
            <EnsembleContext.Provider value={ensemble}>
              <ChatContext.Provider value={chat}>
                <ArchiveContext.Provider value={archive}>
                  <StudioUIContext.Provider value={state.ui}>
                    {children}
                  </StudioUIContext.Provider>
                </ArchiveContext.Provider>
              </ChatContext.Provider>
            </EnsembleContext.Provider>
          </CatalogueContext.Provider>
        </WorkspaceContext.Provider>
      </HealthContext.Provider>
    </StudioActionsContext.Provider>
    </WorkspaceStatusContext.Provider>
    </WorkspaceDisplayContext.Provider>
  );
}
export {
  useWorkspaceDisplayContext,
  useWorkspaceStatusContext,
  useWorkspaceContext,
  useCatalogueContext,
  useEnsembleContext,
  useChatContext,
  useArchiveContext,
  useHealthContext,
  useStudioUIContext,
  useStudioActions,
};
