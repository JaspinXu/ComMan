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

  const stop = useCallback(() => controller.current?.abort(), []);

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
    // Patch the reply being written (always the last message) only while this
    // send is still the current one; a newer open/close bumps the ticket.
    const patchReply = (update: (reply: ChatMessage) => ChatMessage) => {
      if (ticket !== version.current) return;
      setMessages((current) => {
        const last = current[current.length - 1];
        return last?.role === "assistant" && last.streaming
          ? [...current.slice(0, -1), update(last)]
          : current;
      });
    };
    setMessages((current) => [
      ...current,
      { role: "assistant", content: "", streaming: true },
    ]);
    try {
      await studioApi.chatStream(
        agent.id,
        message,
        history,
        (event) => {
          if (event.type === "delta")
            patchReply((reply) => ({ ...reply, content: reply.content + event.content }));
          else if (event.type === "tool")
            patchReply((reply) => ({ ...reply, tools: [...(reply.tools ?? []), event.content] }));
          else if (event.type === "reply")
            patchReply((reply) => ({ ...reply, content: event.content, streaming: false }));
          else
            patchReply((reply) => ({
              ...reply, content: `暂时无法回复：${event.content}`, streaming: false, failed: true,
            }));
        },
        { model: modelOverride, signal: abort.signal },
      );
    } catch (error) {
      patchReply((reply) =>
        isAbortError(error)
          ? { ...reply, content: reply.content || "（已停止）", streaming: false, failed: !reply.content }
          : { ...reply, content: `暂时无法回复：${errorMessage(error, "未知错误")}`, streaming: false, failed: true },
      );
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
    stop,
    send,
  };
}
