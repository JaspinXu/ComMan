"use client";
import { useCallback } from "react";

export function useThemeToggle() {
  return useCallback(() => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("comman-theme", next);
    } catch {
      /* Private browsing blocks storage. */
    }
  }, []);
}
