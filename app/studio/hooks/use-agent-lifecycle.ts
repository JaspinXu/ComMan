"use client";
import { useCallback, useRef, useState } from "react";
import { studioApi } from "../api";
import { ApiError } from "../lib/api/http";
import type { NewAgentDraft } from "../types";
import { makeNewAgent, selectAgent } from "../lib/agents";
import { errorMessage } from "../lib/errors";
import type { useAgents } from "./use-agents";
import type { useAgentPersistence } from "./use-agent-persistence";
export function useAgentLifecycle(
  agents: ReturnType<typeof useAgents>,
  persistence: ReturnType<typeof useAgentPersistence>,
  clearPortrait: (id: string) => void,
) {
  const [createError, setCreateError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deletingAgent, setDeletingAgent] = useState(false);
  const deleting = useRef(false);
  const creating = useRef(false);
  const { agentsRef, selectedRef, replace, setSelectedId } = agents;
  const { cancel, resume, discard, confirm } = persistence;
  const createAgent = useCallback(
    async (draft: NewAgentDraft, position: number) => {
      if (creating.current) return false;
      setCreateError("");
      if (!draft.name.trim() || !draft.role.trim()) {
        setCreateError("姓名和角色不能为空。");
        return false;
      }
      creating.current = true;
      try {
        const created = await studioApi.createAgent(
          makeNewAgent(draft, position),
        );
        confirm(created);
        replace([...agentsRef.current, created]);
        setSelectedId(created.id);
        return true;
      } catch (e) {
        setCreateError(errorMessage(e, "创建失败，请检查 Python 后端。"));
        return false;
      } finally {
        creating.current = false;
      }
    },
    [agentsRef, confirm, replace, setSelectedId],
  );
  const deleteSelectedAgent = useCallback(async () => {
    const target = selectAgent(agentsRef.current, selectedRef.current);
    if (!target || agentsRef.current.length <= 1 || deleting.current)
      return false;
    deleting.current = true;
    setDeletingAgent(true);
    setDeleteError("");
    await cancel(target.id);
    try {
      try {
        await studioApi.deleteAgent(target.id);
      } catch (e) {
        // Already gone counts as deleted.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      }
      discard(target.id);
      const remaining = agentsRef.current.filter((a) => a.id !== target.id);
      replace(remaining);
      if (selectedRef.current === target.id)
        setSelectedId(remaining[0]?.id ?? "");
      clearPortrait(target.id);
      return true;
    } catch (e) {
      setDeleteError(errorMessage(e, "删除失败"));
      // A 4xx rejection means the agent definitely still exists, so unsaved edits
      // can be saved again. Network errors and 5xx stay ambiguous.
      const definitive = e instanceof ApiError && e.status >= 400 && e.status < 500;
      resume(target.id, definitive);
      return false;
    } finally {
      deleting.current = false;
      setDeletingAgent(false);
    }
  }, [
    agentsRef,
    selectedRef,
    replace,
    setSelectedId,
    cancel,
    resume,
    discard,
    clearPortrait,
  ]);
  return {
    createError,
    setCreateError,
    deleteError,
    deletingAgent,
    createAgent,
    deleteSelectedAgent,
  };
}
