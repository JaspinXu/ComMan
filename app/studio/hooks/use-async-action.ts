"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../lib/errors";
export function useAsyncAction<T>(fallback = "操作失败") {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const reset = useCallback(() => {
    version.current++;
    setLoading(false);
    setError("");
  }, []);
  const run = useCallback(
    async (action: () => Promise<T>, onSuccess?: (value: T) => void) => {
      const ticket = ++version.current;
      setLoading(true);
      setError("");
      try {
        const value = await action();
        if (ticket === version.current) {
          onSuccess?.(value);
          return value;
        }
      } catch (e) {
        if (ticket === version.current) setError(errorMessage(e, fallback));
      } finally {
        if (ticket === version.current) setLoading(false);
      }
    },
    [fallback],
  );
  return { loading, error, run, reset };
}
export function useKeyedAsyncAction<T>(fallback = "操作失败") {
  const [loading, setLoading] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const active = useRef(new Map<string, symbol>());
  useEffect(
    () => () => {
      active.current.clear();
    },
    [],
  );
  const reset = useCallback((key: string) => {
    active.current.delete(key);
    setLoading((v) => v.filter((k) => k !== key));
    setErrors((v) => {
      const next = { ...v };
      delete next[key];
      return next;
    });
  }, []);
  const run = useCallback(
    async (
      key: string,
      action: () => Promise<T>,
      onSuccess?: (value: T) => void,
    ) => {
      if (active.current.has(key)) return;
      const ticket = Symbol();
      active.current.set(key, ticket);
      setLoading((v) => [...v, key]);
      setErrors((v) => ({ ...v, [key]: "" }));
      try {
        const value = await action();
        if (active.current.get(key) === ticket) {
          onSuccess?.(value);
          return value;
        }
      } catch (e) {
        if (active.current.get(key) === ticket)
          setErrors((v) => ({ ...v, [key]: errorMessage(e, fallback) }));
      } finally {
        if (active.current.get(key) === ticket) {
          active.current.delete(key);
          setLoading((v) => v.filter((k) => k !== key));
        }
      }
    },
    [fallback],
  );
  return { loading, errors, run, reset };
}
