"use client";
import { useEffect, useRef } from "react";

export function useStickToBottom<T extends HTMLElement>(dependency: unknown) {
  const ref = useRef<T>(null);
  // Whether the reader was at the bottom *before* the new entry arrived. Measuring
  // after the fact would mistake a long reply for the reader having scrolled away.
  const atBottom = useRef(true);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onScroll = () => {
      atBottom.current =
        node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => node.removeEventListener("scroll", onScroll);
  }, []);

  // Jumping rather than animating matters here: a smooth scroll fires scroll
  // events from every intermediate position, which would clear the flag above
  // mid-animation and strand every later reply.
  useEffect(() => {
    const node = ref.current;
    if (!node || !atBottom.current) return;
    node.scrollTop = node.scrollHeight;
  }, [dependency]);

  return ref;
}
