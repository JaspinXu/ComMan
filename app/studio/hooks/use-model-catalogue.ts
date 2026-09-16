"use client";
import { useEffect, useMemo, useState } from "react";
import { studioApi } from "../api";

import type { Health, ModelOption } from "../types";

export function useModelCatalogue(health: Health | null) {
  const [models, setModels] = useState<ModelOption[]>([]);
  // `null` means "whatever the backend already defaults to", so the selection
  // follows the provider until someone deliberately picks something else.
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!health) return;
    let active = true;
    studioApi
      .listModels()
      .then(({ data }) => {
        if (active) setModels(data.length > 0 ? data : [{ id: health.model }]);
      })
      .catch(() => {
        if (active) setModels([{ id: health.model }]);
      });
    return () => {
      active = false;
    };
  }, [health]);
  const model = chosen ?? health?.model ?? "";
  // An override only means something when it differs from the backend default.
  const override = useMemo(
    () => (model && model !== health?.model ? model : undefined),
    [model, health],
  );
  return { models, model, setModel: setChosen, override };
}
