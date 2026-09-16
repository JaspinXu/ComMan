"use client";
import { useEffect } from "react";
// Keepalive requests share the browser's 64 KiB quota. Reserve room for headers
// and coordinate all persistence hooks within one exit event.
export type ExitBudget = { reserve: (bytes: number) => null | (() => void) };
let outstandingBytes = 0;
const callbacks = new Set<(budget: ExitBudget) => void>();
function flush() {
  const budget: ExitBudget = {
    reserve(bytes) {
      if (bytes > 60 * 1024 - outstandingBytes) return null;
      outstandingBytes += bytes;
      let released = false;
      return () => {
        if (!released) {
          released = true;
          outstandingBytes -= bytes;
        }
      };
    },
  };
  callbacks.forEach((callback) => callback(budget));
}
function hidden() {
  if (document.visibilityState === "hidden") flush();
}
export function usePageExit(callback: (budget: ExitBudget) => void) {
  useEffect(() => {
    if (!callbacks.size) {
      window.addEventListener("pagehide", flush);
      document.addEventListener("visibilitychange", hidden);
    }
    callbacks.add(callback);
    return () => {
      callbacks.delete(callback);
      if (!callbacks.size) {
        window.removeEventListener("pagehide", flush);
        document.removeEventListener("visibilitychange", hidden);
      }
    };
  }, [callback]);
}
