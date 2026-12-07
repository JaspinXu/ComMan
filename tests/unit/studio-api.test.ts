import assert from "node:assert/strict";
import { test, vi, expect } from "vitest";
import { studioApi, ApiError } from "../../app/studio/api";
import { apiBase, apiDocsUrl } from "../../app/studio/config/env";
import { parseOrThrow } from "../../app/studio/lib/api/http";
import { AgentSchema } from "../../app/studio/contracts/schemas";
import seed from "../../shared/seed-agents.json";
import tools from "../../shared/tools.json";
import type { RunEvent } from "../../app/studio/types";

function streamResponse(text: string, onCancel = () => {}) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }, cancel: onCancel,
  }));
}

test("reads UTF-8 split across chunks and a final event without a newline", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => streamResponse(
    '\n{"type":"message","agent_id":"linxi","agent_name":"林溪","content":"你好"}\r\n{"type":"complete","content":"完成"}',
  )));
  const events: RunEvent[] = [];
  await studioApi.runEnsemble("背景", "问题", ["linxi"], [], (event) => events.push(event));
  assert.deepEqual(events.map((event) => event.content), ["你好", "完成"]);
});

test("reports truncated streams instead of silently succeeding", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => streamResponse('{"type":"message","agent_id":"linxi","agent_name":"林溪","content":"部分回复"}\n')));
  await assert.rejects(studioApi.runEnsemble("背景", "问题", ["linxi"], [], () => {}), /连接提前结束/);
});

test("accepts a provider error as a terminal event", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => streamResponse('{"type":"error","content":"服务不可用"}')));
  const events: RunEvent[] = [];
  await studioApi.runEnsemble("背景", "问题", ["linxi"], [], (event) => events.push(event));
  assert.equal(events[0].type, "error");
});

test("cancels the reader and releases its lock after malformed JSON", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("invalid\n")); },
    cancel() { cancelled = true; },
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
  await assert.rejects(studioApi.runEnsemble("背景", "问题", ["linxi"], [], () => {}), SyntaxError);
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});

test("bounds long chat histories while retaining the newest context", async () => {
  const requests: { history: unknown[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    requests.push(JSON.parse(init.body as string));
    return url.endsWith("/chat") ? Response.json({ agent_id: "linxi", agent_name: "林溪", reply: "回复" })
      : streamResponse('{"type":"complete","content":"完成"}\n');
  }));
  const history = Array.from({ length: 140 }, (_, index) => ({ role: "user" as const, content: String(index) }));
  const lines = history.map(({ content }) => ({ speaker_type: "user" as const, name: "你", content }));
  await studioApi.chat("linxi", "问题", history);
  await studioApi.runEnsemble("背景", "问题", ["linxi"], lines, () => {});
  assert.deepEqual(requests[0].history, history.slice(-20));
  assert.deepEqual(requests[1].history, lines.slice(-60));
  assert.equal(history.length, 140);
});

test("bootstrap keeps successful settings and an empty agent list when health fails", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("health")
    ? Response.json({ detail: "offline" }, { status: 503 })
    : Response.json(url.endsWith("agents") ? [] : { groupName: "保留名称" })));
  const result = await studioApi.bootstrap();
  expect(result.health.ok).toBe(false);
  expect(result.agents).toEqual({ ok: true, value: [] });
  expect(result.settings).toEqual({ ok: true, value: { groupName: "保留名称" } });
});

test("configured base URL and public token reach ordinary and streaming requests", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_BASE", "https://api.example.com/prefix/");
  vi.stubEnv("NEXT_PUBLIC_API_TOKEN", "test-token");
  const fetch = vi.fn(async (url: string) => url.endsWith("/api/runs")
    ? streamResponse('{"type":"complete","content":"完成"}') : Response.json(seed[0]));
  vi.stubGlobal("fetch", fetch);
  await studioApi.updateAgent(seed[0], { keepalive: true });
  await studioApi.runEnsemble("背景", "问题", ["linxi"], [], () => {});
  expect(apiBase()).toBe("https://api.example.com/prefix");
  expect(apiDocsUrl()).toBe("https://api.example.com/prefix/docs");
  const calls = fetch.mock.calls as unknown as [string, RequestInit][];
  expect(calls[0][0]).toBe("https://api.example.com/prefix/api/agents/linxi");
  expect(calls[0][1].keepalive).toBe(true);
  for (const [, init] of calls) expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-token");
});

test("clips history replies to the per-item limit instead of failing the request", async () => {
  const requests: { history: { content: string }[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(init.body as string));
    return streamResponse('{"type":"complete","content":"完成"}\n');
  }));
  const long = "长".repeat(5000);
  await studioApi.runEnsemble("背景", "问题", ["linxi"], [{ speaker_type: "agent", name: "林溪", content: long, agent_id: "linxi" }], () => {});
  const sent = requests[0].history[0].content;
  assert.equal(sent.length, 4000);
  assert.ok(sent.endsWith("…"));
});

test("validation errors show their messages, not the echoed request", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(
    { detail: [{ type: "string_too_long", loc: ["body", "message"], msg: "String should have at most 4000 characters", input: "很长的原文" }] },
    { status: 422 },
  )));
  const error = await studioApi.chat("linxi", "问题", []).catch((caught: unknown) => caught);
  assert.ok(error instanceof ApiError);
  assert.equal(error.message, "请求内容不符合要求：String should have at most 4000 characters");
});

test("delete errors retain HTTP status so already-deleted agents can be reconciled", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ detail: "Agent not found" }, { status: 404 })));
  await expect(studioApi.deleteAgent("missing")).rejects.toMatchObject({ status: 404, message: "Agent not found" });
  expect(new ApiError("example", 404)).toBeInstanceOf(Error);
});

test("development rejects schema drift and production reports unsafe payloads without publishing them", () => {
  const payload = { id: "invalid" };
  vi.stubEnv("NODE_ENV", "development");
  expect(() => parseOrThrow(AgentSchema, payload, "agent")).toThrow(/Contract drift/);
  vi.stubEnv("NODE_ENV", "production");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => parseOrThrow(AgentSchema, payload, "agent")).toThrow(/Contract drift/);
  expect(log).toHaveBeenCalledOnce();
});

test("production bootstrap isolates malformed agent data rather than corrupting workspace state", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.endsWith("agents") ? {}
    : url.endsWith("settings") ? { groupName: "仍可读取" } : {})));
  const result = await studioApi.bootstrap();
  expect(result.agents.ok).toBe(false);
  expect(result.settings).toEqual({ ok: true, value: { groupName: "仍可读取" } });
});

test("shared seed and fallback tools stay compatible with API contracts", async () => {
  const { seedAgents, fallbackTools } = await import("../../app/studio/defaults");
  expect(seedAgents).toEqual(seed);
  expect(fallbackTools.map((tool) => tool.id)).toEqual(tools.map((tool) => tool.id));
});
