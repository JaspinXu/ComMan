import type { Agent } from "./types";
import { apiBase } from "./config/env";
export { apiBase, apiDocsUrl } from "./config/env";
export { studioApi } from "./lib/api/studio-api";
export type { StudioApi, BootstrapResult } from "./lib/api/studio-api";
export { ApiError } from "./lib/api/http";

/** True when a rejection came from the caller stopping the request on purpose. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException ? error.name === "AbortError" : (error as { name?: string })?.name === "AbortError";
}

export function portraitSource(agent: Pick<Agent, "portraitUrl">): string {
  if (!agent.portraitUrl) return "";
  return agent.portraitUrl.startsWith("/api/") ? `${apiBase()}${agent.portraitUrl}` : agent.portraitUrl;
}
