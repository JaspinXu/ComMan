"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAbortError, studioApi } from "./api";
import { blankAgent, defaultGroupName, defaultStoryBackground, fallbackTools, seedAgents } from "./defaults";
import type { Agent, ChatMessage, EnsembleLine, Health, ModelOption, NewAgentDraft, RunSummary, SaveState, StudioView } from "./types";

const SAVE_DEBOUNCE_MS = 450;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Keeps a scroll container pinned to its newest entry, unless the reader has
 * scrolled up to re-read something earlier.
 */
export function useStickToBottom<T extends HTMLElement>(dependency: unknown) {
  const ref = useRef<T>(null);
  // Whether the reader was at the bottom *before* the new entry arrived. Measuring
  // after the fact would mistake a long reply for the reader having scrolled away.
  const atBottom = useRef(true);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onScroll = () => {
      atBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => node.removeEventListener("scroll", onScroll);
  }, []);

  // Jumping rather than animating matters here: a smooth scroll fires scroll
  // events from every intermediate position, which would clear the flag above
  // mid-animation and strand every later reply.
  useEffect(() => {
    const node = ref.current;
    if (!node || !atBottom.current) return;
    node.scrollTop = node.scrollHeight;
  }, [dependency]);

  return ref;
}

/** Closes a dialog on Escape and returns focus to whatever opened it. */
export function useDialogBehaviour(onClose: () => void) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    }
    document.addEventListener("keydown", onKeyDown);
    ref.current?.querySelector<HTMLElement>("input, textarea, button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      opener?.focus?.();
    };
  }, [onClose]);
  return ref;
}

/**
 * The theme lives on the document element so the inline bootstrap script in the
 * layout can set it before first paint. Reading it from the DOM on demand keeps
 * the toggle out of React state, and so out of hydration mismatches.
 */
export function useThemeToggle() {
  return useCallback(() => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("comman-theme", next); } catch { /* Private browsing blocks storage. */ }
  }, []);
}

/** Characters, the group name, and their debounced persistence to SQLite. */
export function useWorkspace() {
  const [agents, setAgents] = useState<Agent[]>(seedAgents);
  const [health, setHealth] = useState<Health | null>(null);
  const [groupName, setGroupName] = useState(defaultGroupName);
  const [selectedId, setSelectedId] = useState(seedAgents[0].id);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [generatingPortraits, setGeneratingPortraits] = useState<string[]>([]);
  const [portraitErrors, setPortraitErrors] = useState<Record<string, string>>({});
  const [deleteError, setDeleteError] = useState("");
  const [deletingAgent, setDeletingAgent] = useState(false);
  const [createError, setCreateError] = useState("");

  const saveTimers = useRef<Record<string, number>>({});
  const pendingSaves = useRef<Map<string, Agent>>(new Map());
  const settingsSaveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let active = true;
    studioApi.bootstrap().then(([healthData, agentData, settingsData]) => {
      if (!active || agentData.length === 0) return;
      setHealth(healthData);
      setAgents(agentData);
      setGroupName(settingsData.groupName);
      setSelectedId((current) => agentData.some((agent) => agent.id === current) ? current : agentData[0].id);
    }).catch(() => { /* Seed data remains visible while the backend is offline. */ });
    return () => { active = false; };
  }, []);

  const flushAgent = useCallback(async (agent: Agent) => {
    pendingSaves.current.delete(agent.id);
    setSaveState("saving");
    try {
      await studioApi.updateAgent(agent);
      setSaveState((current) => current === "saving" && pendingSaves.current.size === 0 ? "saved" : current);
    } catch {
      setSaveState("error");
    }
  }, []);

  // Unsaved edits would be lost if the tab closed mid-debounce, so send them now.
  useEffect(() => {
    const timers = saveTimers.current;
    const pending = pendingSaves.current;
    return () => {
      Object.values(timers).forEach((timer) => window.clearTimeout(timer));
      window.clearTimeout(settingsSaveTimer.current);
      pending.forEach((agent) => { void studioApi.updateAgent(agent).catch(() => {}); });
      pending.clear();
    };
  }, []);

  const persistAgent = useCallback((agent: Agent) => {
    pendingSaves.current.set(agent.id, agent);
    setSaveState("saving");
    window.clearTimeout(saveTimers.current[agent.id]);
    saveTimers.current[agent.id] = window.setTimeout(() => { void flushAgent(agent); }, SAVE_DEBOUNCE_MS);
  }, [flushAgent]);

  const selected = agents.find((agent) => agent.id === selectedId) ?? agents[0];

  const updateSelected = useCallback((patch: Partial<Agent>) => {
    setAgents((current) => {
      const target = current.find((agent) => agent.id === selectedId) ?? current[0];
      const updated = { ...target, ...patch };
      persistAgent(updated);
      return current.map((agent) => agent.id === updated.id ? updated : agent);
    });
  }, [persistAgent, selectedId]);

  const updateGroupName = useCallback((value: string) => {
    setGroupName(value);
    window.clearTimeout(settingsSaveTimer.current);
    const normalized = value.trim();
    if (!normalized) return;
    settingsSaveTimer.current = window.setTimeout(() => {
      void studioApi.updateSettings({ groupName: normalized }).catch(() => { /* A later edit retries persistence. */ });
    }, SAVE_DEBOUNCE_MS);
  }, []);

  const commitGroupName = useCallback(() => {
    window.clearTimeout(settingsSaveTimer.current);
    setGroupName((current) => {
      const normalized = current.trim() || defaultGroupName;
      void studioApi.updateSettings({ groupName: normalized }).catch(() => { /* Keep the current draft visible. */ });
      return normalized;
    });
  }, []);

  const generatePortrait = useCallback(async (agentId: string) => {
    setGeneratingPortraits((current) => current.includes(agentId) ? current : [...current, agentId]);
    setPortraitErrors((current) => ({ ...current, [agentId]: "" }));
    try {
      const updated = await studioApi.generatePortrait(agentId);
      setAgents((current) => current.map((agent) => agent.id === updated.id ? updated : agent));
    } catch (error) {
      setPortraitErrors((current) => ({ ...current, [agentId]: errorMessage(error, "形象生成失败") }));
    } finally {
      setGeneratingPortraits((current) => current.filter((id) => id !== agentId));
    }
  }, []);

  const createAgent = useCallback(async (draft: NewAgentDraft, position: number) => {
    setCreateError("");
    const name = draft.name.trim();
    const role = draft.role.trim();
    if (!name || !role) { setCreateError("姓名和角色不能为空。"); return false; }
    const agent: Agent = {
      id: `agent_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      name,
      englishName: draft.englishName.trim() || `AGENT ${position}`,
      role,
      color: draft.color,
      initials: draft.initials.trim().slice(0, 4) || name.slice(0, 1),
      quote: "我会以自己的经验和判断参与这场对话。",
      outfit: "尚未设置，可在创建后继续补充。",
      worldview: "保持独立判断，尊重事实，并对自己的建议负责。",
      traits: ["独立", "开放"],
      sliders: { autonomy: 70, empathy: 65, creativity: 70, rigor: 70 },
      tools: ["memory"],
      customAttributes: [],
    };
    try {
      const created = await studioApi.createAgent(agent);
      setAgents((current) => [...current, created]);
      setSelectedId(created.id);
      return true;
    } catch (error) {
      setCreateError(errorMessage(error, "创建失败，请检查 Python 后端。"));
      return false;
    }
  }, []);

  const deleteSelectedAgent = useCallback(async () => {
    const target = agents.find((agent) => agent.id === selectedId) ?? agents[0];
    if (agents.length <= 1 || deletingAgent) return false;
    setDeleteError("");
    setDeletingAgent(true);
    window.clearTimeout(saveTimers.current[target.id]);
    delete saveTimers.current[target.id];
    pendingSaves.current.delete(target.id);
    try {
      await studioApi.deleteAgent(target.id);
      const remaining = agents.filter((agent) => agent.id !== target.id);
      setAgents(remaining);
      setSelectedId(remaining[0].id);
      setPortraitErrors((current) => { const next = { ...current }; delete next[target.id]; return next; });
      setGeneratingPortraits((current) => current.filter((id) => id !== target.id));
      return true;
    } catch (error) {
      setDeleteError(errorMessage(error, "删除失败"));
      persistAgent(target);
      return false;
    } finally {
      setDeletingAgent(false);
    }
  }, [agents, deletingAgent, persistAgent, selectedId]);

  return {
    agents, health, groupName, selected, selectedId, saveState,
    generatingPortraits, portraitErrors, deleteError, deletingAgent, createError,
    tools: health?.tools ?? fallbackTools,
    setSelectedId, setCreateError, updateSelected, updateGroupName, commitGroupName,
    generatePortrait, createAgent, deleteSelectedAgent,
  };
}

/** The models the backend can reach, offered to the composer as a choice. */
export function useModelCatalogue(health: Health | null) {
  const [models, setModels] = useState<ModelOption[]>([]);
  // `null` means "whatever the backend already defaults to", so the selection
  // follows the provider until someone deliberately picks something else.
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!health) return;
    let active = true;
    studioApi.listModels()
      .then(({ data }) => { if (active) setModels(data.length > 0 ? data : [{ id: health.model }]); })
      .catch(() => { if (active) setModels([{ id: health.model }]); });
    return () => { active = false; };
  }, [health]);
  const model = chosen ?? health?.model ?? "";
  // An override only means something when it differs from the backend default.
  const override = useMemo(() => model && model !== health?.model ? model : undefined, [model, health]);
  return { models, model, setModel: setChosen, override };
}

/** One shared question, answered in order by the whole group. */
export function useEnsemble(agents: Agent[], modelOverride: string | undefined) {
  const [storyBackground, setStoryBackground] = useState(defaultStoryBackground);
  const [question, setQuestion] = useState("");
  const [conversation, setConversation] = useState<EnsembleLine[]>([]);
  const [running, setRunning] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState(0);
  const [order, setOrder] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Replies arrive whole and in order, so the next speaker is the one after the
  // last reply received. That is enough to name who the group is waiting on.
  const speaking = running ? agents.find((agent) => agent.id === order[speakingIndex]) ?? null : null;

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const clear = useCallback(() => { if (!running) setConversation([]); }, [running]);

  const ask = useCallback(async () => {
    const background = storyBackground.trim();
    const prompt = question.trim();
    if (!background || !prompt || running) return;
    const history = conversation.filter((line) => line.speaker_type !== "system");
    const agentIds = agents.map((agent) => agent.id);
    setConversation((current) => [...current, { speaker_type: "user", name: "你", content: prompt }]);
    setQuestion("");
    setOrder(agentIds);
    setSpeakingIndex(0);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await studioApi.runEnsemble(background, prompt, agentIds, history, (runEvent) => {
        if (runEvent.type === "message") {
          setConversation((current) => [...current, { speaker_type: "agent", agent_id: runEvent.agent_id, name: runEvent.agent_name ?? "Agent", content: runEvent.content }]);
          setSpeakingIndex((current) => current + 1);
        } else if (runEvent.type === "error") {
          setConversation((current) => [...current, { speaker_type: "system", name: "系统", content: runEvent.content }]);
        }
      }, { model: modelOverride, signal: controller.signal });
    } catch (error) {
      setConversation((current) => [...current, {
        speaker_type: "system",
        name: "系统",
        content: isAbortError(error) ? "这一轮已停止，已经收到的发言保留在上面。" : `无法运行：${errorMessage(error, "未知错误")}`,
      }]);
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }, [agents, conversation, modelOverride, question, running, storyBackground]);

  return { storyBackground, setStoryBackground, question, setQuestion, conversation, running, speaking, ask, stop, clear };
}

/** A dedicated conversation with one character, kept in memory for the session. */
export function useDirectChat(agents: Agent[], modelOverride: string | undefined) {
  const [chatAgentId, setChatAgentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [chatting, setChatting] = useState(false);
  const agent = agents.find((item) => item.id === chatAgentId) ?? null;

  const open = useCallback((agentId: string) => {
    setChatAgentId(agentId);
    setMessages([]);
    setInput("");
  }, []);

  const close = useCallback(() => setChatAgentId(null), []);

  const send = useCallback(async () => {
    if (!agent || !input.trim() || chatting) return;
    const message = input.trim();
    const history = messages;
    setMessages((current) => [...current, { role: "user", content: message }]);
    setInput("");
    setChatting(true);
    try {
      const data = await studioApi.chat(agent.id, message, history, { model: modelOverride });
      setMessages((current) => [...current, { role: "assistant", content: data.reply }]);
    } catch (error) {
      setMessages((current) => [...current, { role: "assistant", content: `暂时无法回复：${errorMessage(error, "未知错误")}` }]);
    } finally {
      setChatting(false);
    }
  }, [agent, chatting, input, messages, modelOverride]);

  return { agent, chatAgentId, messages, input, chatting, setInput, open, close, send };
}

/** Past group runs, read back from SQLite. */
export function useRunArchive() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedRun, setSelectedRun] = useState<RunSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const records = await studioApi.listRuns();
      setRuns(records);
      setSelectedRun(records.length === 0 ? null : await studioApi.getRun(records[0].id));
    } catch (caught) {
      setError(errorMessage(caught, "无法读取运行记录"));
    } finally {
      setLoading(false);
    }
  }, []);

  const select = useCallback(async (runId: string) => {
    setLoading(true);
    setError("");
    try {
      setSelectedRun(await studioApi.getRun(runId));
    } catch (caught) {
      setError(errorMessage(caught, "无法读取这条记录"));
    } finally {
      setLoading(false);
    }
  }, []);

  return { runs, selectedRun, loading, error, load, select };
}

/** Which half of the studio is on screen; the archive reloads when it opens. */
export function useStudioView(loadRuns: () => void) {
  const [activeView, setActiveView] = useState<StudioView>("studio");
  const changeView = useCallback((view: StudioView) => {
    setActiveView(view);
    if (view === "runs") loadRuns();
  }, [loadRuns]);
  return { activeView, changeView };
}

export { blankAgent };
