"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { studioApi } from "../api";
import { defaultGroupName } from "../defaults";
import { usePageExit, type ExitBudget } from "./use-page-exit";
import {
  writeDraft,
  removeDraft,
  readSettingsDraft,
} from "../lib/draft-journal";
export function useStudioSettings(api = studioApi) {
  const [groupName, setGroupName] = useState(defaultGroupName);
  const current = useRef(groupName);
  const edited = useRef(false);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const active = useRef<Promise<void> | null>(null);
  const setLocal = useCallback((name: string) => {
    current.current = name;
    setGroupName(name);
  }, []);
  const flush = useCallback(
    function flush(keepalive = false): Promise<void> {
      if (active.current) return active.current.then(() => flush(keepalive));
      const name = pending.current;
      if (name === null) return Promise.resolve();
      pending.current = null;
      clearTimeout(timer.current);
      const promise = api
        .updateSettings(
          { groupName: name },
          keepalive ? { keepalive: true } : undefined,
        )
        .then(
          () => {
            removeDraft("settings", { groupName: name });
          },
          () => {
            if (pending.current === null) pending.current = name;
          },
        )
        .finally(() => {
          active.current = null;
        });
      active.current = promise;
      return promise;
    },
    [api],
  );
  const updateGroupName = useCallback(
    (value: string) => {
      edited.current = true;
      setLocal(value);
      writeDraft("settings", { groupName: value.trim() || defaultGroupName });
      clearTimeout(timer.current);
      pending.current = value.trim() || null;
      if (pending.current) timer.current = setTimeout(() => void flush(), 450);
    },
    [setLocal, flush],
  );
  const commitGroupName = useCallback(() => {
    const normalized = current.current.trim() || defaultGroupName;
    edited.current = true;
    setLocal(normalized);
    writeDraft("settings", { groupName: normalized });
    pending.current = normalized;
    void flush();
  }, [setLocal, flush]);
  const onExit = useCallback(
    (budget: ExitBudget) => {
      if (pending.current === null || active.current) return;
      const bytes = new TextEncoder().encode(
        JSON.stringify({ groupName: pending.current }),
      ).byteLength;
      const release = budget.reserve(bytes);
      if (!release) return;
      void flush(true).finally(release);
    },
    [flush],
  );
  usePageExit(onExit);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      void flush();
    },
    [flush],
  );
  const hydrate = useCallback(
    (name: string) => {
      if (edited.current) return;
      const draft = readSettingsDraft();
      setLocal(draft?.groupName ?? name);
      if (draft) {
        pending.current = draft.groupName;
        timer.current = setTimeout(() => void flush(), 450);
      }
    },
    [setLocal, flush],
  );
  return { groupName, hydrate, updateGroupName, commitGroupName };
}
