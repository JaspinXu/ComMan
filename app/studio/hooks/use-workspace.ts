"use client";
import { useCallback, useEffect, useState } from "react";
import { studioApi } from "../api";
import { fallbackTools, seedAgents } from "../defaults";
import type { Agent, Health, Connection } from "../types";
import { useAgents } from "./use-agents";
import { useAgentPersistence } from "./use-agent-persistence";
import { useStudioSettings } from "./use-studio-settings";
import { usePortraits } from "./use-portraits";
import { useAgentLifecycle } from "./use-agent-lifecycle";
export function useWorkspace() {
  const agents = useAgents(seedAgents);
  const persistence = useAgentPersistence(studioApi, seedAgents);
  const settings = useStudioSettings();
  const [connection, setConnection] = useState<Connection | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const {
    hydrate: hydrateAgents,
    setSelectedId,
    selectedRef,
    patchSelected,
    replaceOne,
    agentsRef,
  } = agents;
  const { hydrate } = settings;
  const { persist, flush, recover, confirm } = persistence;
  useEffect(() => {
    let active = true;
    void studioApi
      .bootstrap()
      .then((result) => {
        if (!active) return;
        const successes = [
          result.health.ok,
          result.agents.ok,
          result.settings.ok,
        ].filter(Boolean).length;
        setConnection(
          successes === 3 ? "online" : successes === 0 ? "offline" : "degraded",
        );
        if (result.health.ok) setHealth(result.health.value);
        if (result.agents.ok) {
          hydrateAgents(recover(result.agents.value));
          if (!agentsRef.current.some((a) => a.id === selectedRef.current))
            setSelectedId(agentsRef.current[0]?.id ?? "");
        }
        if (result.settings.ok) hydrate(result.settings.value.groupName);
      })
      .catch(() => {
        if (active) setConnection("offline");
      });
    return () => {
      active = false;
    };
  }, [hydrateAgents, recover, setSelectedId, selectedRef, hydrate, agentsRef]);
  const applyPortrait = useCallback(
    (updated: Agent) => {
      const current = agentsRef.current.find(
        (agent) => agent.id === updated.id,
      );
      if (!current) return;
      const portrait = { portraitUrl: updated.portraitUrl, portraitPrompt: updated.portraitPrompt };
      replaceOne({ ...current, ...portrait });
      // Unsaved edits must carry the new portrait, and drafts are now based on it.
      confirm(updated, portrait);
    },
    [agentsRef, replaceOne, confirm],
  );
  const portraits = usePortraits(applyPortrait, flush);
  const lifecycle = useAgentLifecycle(
    agents,
    persistence,
    portraits.clearPortrait,
  );
  const updateSelected = useCallback(
    (patch: Partial<Agent>) => {
      const updated = patchSelected(patch);
      if (updated) persist(updated);
    },
    [patchSelected, persist],
  );
  return {
    agents: agents.agents,
    selected: agents.selected,
    selectedId: agents.selectedId,
    setSelectedId,
    health,
    connection,
    tools: health?.tools ?? fallbackTools,
    saveState: persistence.saveState,
    groupName: settings.groupName,
    updateGroupName: settings.updateGroupName,
    commitGroupName: settings.commitGroupName,
    updateSelected,
    ...portraits,
    ...lifecycle,
  };
}
