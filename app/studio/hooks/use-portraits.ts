"use client";
import { useCallback } from "react";
import { studioApi } from "../api";
import type { Agent } from "../types";
import { useKeyedAsyncAction } from "./use-async-action";
export function usePortraits(
  onUpdated: (agent: Agent) => void,
  beforeGenerate: (id: string) => Promise<void>,
  api = studioApi,
) {
  const { loading, errors, run, reset } =
    useKeyedAsyncAction<Agent>("形象生成失败");
  const generatePortrait = useCallback(
    async (id: string) => {
      await run(
        id,
        async () => {
          await beforeGenerate(id);
          return api.generatePortrait(id);
        },
        onUpdated,
      );
    },
    [api, beforeGenerate, onUpdated, run],
  );
  return {
    generatingPortraits: loading,
    portraitErrors: errors,
    generatePortrait,
    clearPortrait: reset,
  };
}
