"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { studioApi } from "../api";
import type { Agent, SaveState } from "../types";
import { usePageExit, type ExitBudget } from "./use-page-exit";
import {
  agentFingerprint,
  readAgentDrafts,
  removeAgentDraft,
  writeAgentDraft,
} from "../lib/draft-journal";

const SAVE_DEBOUNCE_MS = 450;
// Journaling serializes the whole persona synchronously, so it is debounced too.
// Exits, cancellations and flushes journal immediately, so nothing is lost.
const JOURNAL_DEBOUNCE_MS = 150;

export function useAgentPersistence(api = studioApi, initial: readonly Agent[] = []) {
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const pending = useRef(new Map<string, Agent>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const journalTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const active = useRef(new Map<string, Promise<void>>());
  const blocked = useRef(new Set<string>());
  // Fingerprints of the newest server-confirmed versions. A draft records the one
  // it was based on and is only recovered while the server still holds it.
  const [bases] = useState(() => new Map(initial.map((agent) => [agent.id, agentFingerprint(agent)])));

  const journal = useCallback(
    (id: string) => {
      clearTimeout(journalTimers.current.get(id));
      journalTimers.current.delete(id);
      const agent = pending.current.get(id);
      if (agent) writeAgentDraft(agent, bases.get(id) ?? null);
    },
    [bases],
  );

  const flush = useCallback(
    function flush(id: string, keepalive = false): Promise<void> {
      const previous = active.current.get(id);
      if (previous) return previous.then(() => flush(id, keepalive));
      const agent = pending.current.get(id);
      if (!agent || blocked.current.has(id)) return Promise.resolve();
      clearTimeout(timers.current.get(id));
      timers.current.delete(id);
      journal(id);
      pending.current.delete(id);
      const request = api
        .updateAgent(agent, keepalive ? { keepalive: true } : undefined)
        .then(
          (saved) => {
            bases.set(id, agentFingerprint(saved ?? agent));
            removeAgentDraft(id, agent);
            // Newer local edits descend from the version just confirmed.
            if (pending.current.has(id)) journal(id);
            if (!pending.current.size && active.current.size === 1) setSaveState("saved");
          },
          () => {
            setSaveState("error");
            if (!blocked.current.has(id) && !pending.current.has(id)) pending.current.set(id, agent);
          },
        )
        .finally(() => {
          active.current.delete(id);
        });
      active.current.set(id, request);
      return request;
    },
    [api, bases, journal],
  );

  const persist = useCallback(
    (agent: Agent) => {
      pending.current.set(agent.id, agent);
      clearTimeout(journalTimers.current.get(agent.id));
      journalTimers.current.set(agent.id, setTimeout(() => journal(agent.id), JOURNAL_DEBOUNCE_MS));
      if (blocked.current.has(agent.id)) return;
      setSaveState("saving");
      clearTimeout(timers.current.get(agent.id));
      timers.current.set(agent.id, setTimeout(() => void flush(agent.id), SAVE_DEBOUNCE_MS));
    },
    [flush, journal],
  );

  const cancel = useCallback(
    async (id: string) => {
      blocked.current.add(id);
      clearTimeout(timers.current.get(id));
      timers.current.delete(id);
      journal(id);
      await active.current.get(id);
    },
    [journal],
  );

  /**
   * Unblocks an agent after a failed deletion. An ambiguous failure must never
   * trigger an automatic upsert (the durable draft is reconciled on the next
   * bootstrap); a definitive rejection such as 409 safely re-queues the edits.
   */
  const resume = useCallback(
    (id: string, retry = false) => {
      blocked.current.delete(id);
      const agent = pending.current.get(id);
      pending.current.delete(id);
      if (retry && agent) persist(agent);
    },
    [persist],
  );

  const discard = useCallback((id: string) => {
    pending.current.delete(id);
    clearTimeout(journalTimers.current.get(id));
    journalTimers.current.delete(id);
    removeAgentDraft(id);
  }, []);

  /** Records a server-confirmed agent and applies `patch` to unsaved edits. */
  const confirm = useCallback(
    (agent: Agent, patch?: Partial<Agent>) => {
      bases.set(agent.id, agentFingerprint(agent));
      const local = pending.current.get(agent.id);
      if (!local) return;
      if (patch) pending.current.set(agent.id, { ...local, ...patch, id: agent.id });
      journal(agent.id);
    },
    [bases, journal],
  );

  const recover = useCallback(
    (remote: Agent[]) => {
      const byId = new Map(remote.map((agent) => [agent.id, agent]));
      for (const agent of remote) bases.set(agent.id, agentFingerprint(agent));
      for (const draft of readAgentDrafts()) {
        const server = byId.get(draft.agent.id);
        if (server && (draft.base === null || draft.base === agentFingerprint(server))) {
          byId.set(draft.agent.id, draft.agent);
          persist(draft.agent);
        } else {
          // Deleted, or changed elsewhere since this draft was written.
          removeAgentDraft(draft.agent.id);
        }
      }
      return remote.map((agent) => byId.get(agent.id)!);
    },
    [bases, persist],
  );

  const flushExit = useCallback(
    (budget: ExitBudget) => {
      for (const [id, agent] of pending.current) {
        journal(id);
        if (active.current.has(id)) continue;
        const bytes = new TextEncoder().encode(JSON.stringify(agent)).byteLength;
        const release = budget.reserve(bytes);
        if (!release) continue;
        void flush(id, true).finally(release);
      }
    },
    [flush, journal],
  );
  usePageExit(flushExit);

  useEffect(() => {
    const savedTimers = timers.current;
    const savedJournalTimers = journalTimers.current;
    const savedPending = pending.current;
    return () => {
      savedTimers.forEach(clearTimeout);
      savedTimers.clear();
      for (const id of savedJournalTimers.keys()) journal(id);
      for (const id of savedPending.keys()) void flush(id);
    };
  }, [flush, journal]);

  return { saveState, persist, flush, cancel, resume, discard, confirm, recover };
}
