"use client";
import { useCallback, useState } from "react";

import type { StudioView } from "../types";

export function useStudioView(loadRuns: () => void) {
  const [activeView, setActiveView] = useState<StudioView>("studio");
  const changeView = useCallback(
    (view: StudioView) => {
      setActiveView(view);
      if (view === "runs") loadRuns();
    },
    [loadRuns],
  );
  return { activeView, changeView };
}
