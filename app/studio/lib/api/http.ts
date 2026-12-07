import type { z } from "zod";
import { apiBase, apiHeaders } from "../../config/env";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

/** FastAPI reports problems as `{ detail }`; otherwise retain the useful raw body. */
export async function failureMessage(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  try {
    const payload = JSON.parse(body) as { detail?: unknown };
    if (typeof payload?.detail === "string") return payload.detail;
    // Validation errors list each problem; show their messages, never the echoed input.
    if (Array.isArray(payload?.detail)) {
      const problems = payload.detail
        .map((item) => (item && typeof item === "object" && "msg" in item ? String(item.msg) : ""))
        .filter(Boolean).slice(0, 2);
      if (problems.length) return `请求内容不符合要求：${problems.join("；")}`;
    }
  } catch { /* Non-JSON error responses fall back to their body. */ }
  return body.trim() || response.statusText || `请求失败（${response.status}）`;
}

/**
 * Unknown additive fields are already tolerated by the schemas. Returning an
 * invalid required shape (e.g. {} for Agent[]) would crash consumers, so this
 * request fails and bootstrap can keep the independently successful resources.
 */
export function parseOrThrow<S extends z.ZodType>(schema: S, data: unknown, where: string): z.infer<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  // Development surfaces the thrown error directly; production also records the
  // structured zod issues, which the user-facing message does not carry.
  if (process.env.NODE_ENV === "production") console.error(`[contract] ${where}`, result.error.issues);
  throw new Error(`Contract drift at ${where}: ${result.error.message}`);
}

export async function request<T>(path: string, schema?: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, { ...init, headers: apiHeaders(init?.headers) });
  if (!response.ok) throw new ApiError(await failureMessage(response), response.status);
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json();
  return schema ? parseOrThrow(schema, data, path) : data as T;
}
