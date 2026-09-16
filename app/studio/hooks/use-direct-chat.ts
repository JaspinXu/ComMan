"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAbortError, studioApi } from "../api";

import type { Agent, ChatMessage } from "../types";
import { errorMessage } from "../lib/errors";
export function useDirectChat(
  agents: Agent[],
  modelOverride: string | undefined,
) {
  const [chatAgentId, setChatAgentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [chatting, setChatting] = useState(false);
  const version = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  useEffect(
    () => () => {
      version.current++;
      controller.current?.abort();
    },
    [],
  );
  const agent = agents.find((item) => item.id === chatAgentId) ?? null;

  const open = useCallback((agentId: string) => {
    version.current++;
    controller.current?.abort();
    busy.current = false;
    setChatting(false);
    setChatAgentId(agentId);
    setMessages([]);
    setInput("");
  }, []);

  const close = useCallback(() => {
    version.current++;
    controller.current?.abort();
    busy.current = false;
    setChatting(false);
    setChatAgentId(null);
  }, []);

  const send = useCallback(async () => {
    if (!agent || !input.trim() || busy.current) return;
    const ticket = version.current;
    const abort = new AbortController();
    controller.current = abort;
    busy.current = true;
    const message = input.trim();
    const history = messages;
    setMessages((current) => [...current, { role: "user", content: message }]);
    setInput("");
    setChatting(true);
    try {
      const data = await studioApi.chat(agent.id, message, history, {
        model: modelOverride,
        signal: abort.signal,
      });
      if (ticket === version.current)
        setMessages((current) => [
          ...current,
          { role: "assistant", content: data.reply },
        ]);
    } catch (error) {
      if (ticket === version.current && !isAbortError(error))
        setMessages((current) => [
          ...current,
          {
            role: "assistant",
            content: `暂时无法回复：${errorMessage(error, "未知错误")}`,
          },
        ]);
    } finally {
      if (ticket === version.current) {
        busy.current = false;
        setChatting(false);
      }
    }
  }, [agent, input, messages, modelOverride]);

  return {
    agent,
    chatAgentId,
    messages,
    input,
    chatting,
    setInput,
    open,
    close,
    send,
  };
}
