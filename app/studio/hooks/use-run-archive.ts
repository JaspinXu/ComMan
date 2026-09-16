"use client";
import { useCallback, useState } from "react";
import { studioApi } from "../api";
import type { RunSummary } from "../types";
import { useAsyncAction } from "./use-async-action";

type ArchiveResult = { records?: RunSummary[]; selected: RunSummary | null };

/**
 * Past group runs, read back from SQLite. The archive is small and local, so
 * every open or refresh reads fresh data; useAsyncAction drops stale responses.
 */
export function useRunArchive() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedRun, setSelectedRun] = useState<RunSummary | null>(null);
  const { loading, error, run } = useAsyncAction<ArchiveResult>("无法读取运行记录");

  const publish = useCallback((value: ArchiveResult) => {
    if (value.records) setRuns(value.records);
    setSelectedRun(value.selected);
  }, []);

  const load = useCallback(async () => {
    await run(async () => {
      const records = await studioApi.listRuns();
      const selected = records[0] ? await studioApi.getRun(records[0].id) : null;
      return { records, selected };
    }, publish);
  }, [run, publish]);

  const select = useCallback(
    async (id: string) => {
      await run(async () => ({ selected: await studioApi.getRun(id) }), publish);
    },
    [run, publish],
  );

  return { runs, selectedRun, loading, error, load, select };
}
