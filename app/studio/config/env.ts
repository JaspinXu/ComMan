/** vinext inlines NEXT_PUBLIC_* values at build time, including client bundles. */
export function apiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (typeof window === "undefined") return "http://127.0.0.1:8000";
  return `http://${window.location.hostname}:8000`;
}

export const apiDocsUrl = () => `${apiBase()}/docs`;
export const apiHostLabel = () => process.env.NEXT_PUBLIC_API_BASE ? new URL(apiBase()).host : "Python :8000";

/** Public browser token for personal deployments; it is not a secret. */
export function apiHeaders(initial?: HeadersInit): Headers {
  const headers = new Headers(initial);
  const token = process.env.NEXT_PUBLIC_API_TOKEN;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}
