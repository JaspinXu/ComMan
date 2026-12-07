"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAbortError, studioApi } from "../api";
import { defaultStoryBackground } from "../defaults";
import type { AgentIdentity, EnsembleLine } from "../types";
import { errorMessage } from "../lib/errors";
import limits from "../config/limits";

/** Ends any half-streamed reply: keeps text that arrived, drops an empty placeholder. */
function settle(lines: EnsembleLine[]): EnsembleLine[] {
  return lines
    .filter((line) => !(line.streaming && !line.content.trim() && !line.tools?.length))
    .map((line) => (line.streaming ? { ...line, streaming: false } : line));
}

export function useEnsemble(
  agents: AgentIdentity[],
  modelOverride: string | undefined,
) {
  const [storyBackground, setStoryBackground] = useState(
    defaultStoryBackground,
  );
  const [question, setQuestion] = useState("");
  const [{ lines: conversation, truncated }, setTranscript] = useState<{
    lines: EnsembleLine[];
    truncated: boolean;
  }>({ lines: [], truncated: false });
  const setConversation = useCallback(
    (update: EnsembleLine[] | ((lines: EnsembleLine[]) => EnsembleLine[])) => {
      setTranscript((current) => {
        const next =
          typeof update === "function" ? update(current.lines) : update;
        return {
          lines: next.slice(-limits.run.conversationMax),
          truncated:
            current.truncated || next.length > limits.run.conversationMax,
        };
      });
    },
    [],
  );
  const [running, setRunning] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState(0);
  const [order, setOrder] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Agents reply in order, so the speaker is the one after the last finished
  // reply. That is enough to name who the group is waiting on.
  const speaking = running
    ? (agents.find((agent) => agent.id === order[speakingIndex]) ?? null)
    : null;

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const clear = useCallback(() => {
    if (!abortRef.current) {
      setTranscript({ lines: [], truncated: false });
    }
  }, []);

  const ask = useCallback(async () => {
    const background = storyBackground.trim();
    const prompt = question.trim();
    if (!background || !prompt || abortRef.current) return;
    const history = conversation.filter(
      (line) => line.speaker_type !== "system" && line.content.trim(),
    );
    const agentIds = agents.map((agent) => agent.id);
    setConversation((current) => [
      ...current,
      { speaker_type: "user", name: "你", content: prompt },
    ]);
    setQuestion("");
    setOrder(agentIds);
    setSpeakingIndex(0);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await studioApi.runEnsemble(
        background,
        prompt,
        agentIds,
        history,
        (runEvent) => {
          if (runEvent.type === "delta" || runEvent.type === "tool" || runEvent.type === "message") {
            const agentId = runEvent.agent_id ?? "";
            setConversation((current) => {
              const last = current[current.length - 1];
              const live = last?.streaming && last.agent_id === agentId ? last : null;
              const base: EnsembleLine = live ?? {
                speaker_type: "agent", agent_id: agentId, name: runEvent.agent_name ?? "Agent", content: "", streaming: true,
              };
              const next: EnsembleLine =
                runEvent.type === "delta" ? { ...base, content: base.content + runEvent.content }
                  : runEvent.type === "tool" ? { ...base, tools: [...(base.tools ?? []), runEvent.content] }
                    // The stored message is authoritative: it replaces the preview text.
                    : { ...base, content: runEvent.content, streaming: false };
              return live ? [...current.slice(0, -1), next] : [...current, next];
            });
            if (runEvent.type === "message") setSpeakingIndex((current) => current + 1);
          } else if (runEvent.type === "error") {
            setConversation((current) => [
              ...settle(current),
              { speaker_type: "system", name: "系统", content: runEvent.content },
            ]);
          }
        },
        { model: modelOverride, signal: controller.signal },
      );
    } catch (error) {
      setConversation((current) => [
        ...settle(current),
        {
          speaker_type: "system",
          name: "系统",
          content: isAbortError(error)
            ? "这一轮已停止，已经收到的发言保留在上面。"
            : `无法运行：${errorMessage(error, "未知错误")}`,
        },
      ]);
    } finally {
      abortRef.current = null;
      setConversation(settle);
      setRunning(false);
    }
  }, [
    agents,
    conversation,
    modelOverride,
    question,
    storyBackground,
    setConversation,
  ]);

  return {
    storyBackground,
    setStoryBackground,
    question,
    setQuestion,
    conversation,
    truncated,
    running,
    speaking,
    ask,
    stop,
    clear,
  };
}
