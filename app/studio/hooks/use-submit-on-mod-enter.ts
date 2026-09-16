"use client";
import { useCallback, type KeyboardEvent } from "react";
export function useSubmitOnModEnter() {
  return useCallback((event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }, []);
}
