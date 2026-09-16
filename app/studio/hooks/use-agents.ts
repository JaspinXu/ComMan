"use client";
import { useCallback, useRef, useState } from "react";
import type { Agent } from "../types";
import { selectAgent } from "../lib/agents";
export function useAgents(initial: Agent[]) {
  const [agents, setAgents] = useState(initial);
  const agentsRef = useRef(initial);
  const initialRef = useRef(initial);
  const [selectedId, setSelected] = useState(initial[0]?.id ?? "");
  const selectedRef = useRef(selectedId);
  const replace = useCallback((next: Agent[]) => {
    agentsRef.current = next;
    setAgents(next);
  }, []);
  const hydrate = useCallback(
    (remote: Agent[]) => {
      const initial = initialRef.current;
      const current = agentsRef.current;
      const initialById = new Map(initial.map((a) => [a.id, a]));
      const currentById = new Map(current.map((a) => [a.id, a]));
      const merged = remote
        .filter((a) => !initialById.has(a.id) || currentById.has(a.id))
        .map((a) => {
          const local = currentById.get(a.id);
          return local && local !== initialById.get(a.id) ? local : a;
        });
      const ids = new Set(merged.map((a) => a.id));
      for (const local of current)
        if (!initialById.has(local.id) && !ids.has(local.id))
          merged.push(local);
      replace(merged);
    },
    [replace],
  );
  const setSelectedId = useCallback((id: string) => {
    selectedRef.current = id;
    setSelected(id);
  }, []);
  const replaceOne = useCallback(
    (updated: Agent) => {
      replace(
        agentsRef.current.map((a) => (a.id === updated.id ? updated : a)),
      );
    },
    [replace],
  );
  const patchSelected = useCallback(
    (patch: Partial<Agent>) => {
      const target = selectAgent(agentsRef.current, selectedRef.current);
      if (!target) return;
      const updated = { ...target, ...patch, id: target.id };
      replaceOne(updated);
      return updated;
    },
    [replaceOne],
  );
  return {
    agents,
    agentsRef,
    selectedId,
    selectedRef,
    selected: selectAgent(agents, selectedId),
    replace,
    hydrate,
    replaceOne,
    setSelectedId,
    patchSelected,
  };
}
