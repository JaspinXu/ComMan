import assert from "node:assert/strict";
import test from "node:test";
import { studioApi } from "../app/studio/api.ts";

function streamResponse(text, onCancel = () => {}) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      // Split every byte, including within multi-byte Chinese characters.
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
    cancel: onCancel,
  }));
}

test("reads UTF-8 split across chunks and a final event without a newline", async (t) => {
  t.mock.method(globalThis, "fetch", async () => streamResponse(
    '\n{"type":"message","content":"你好"}\r\n{"type":"complete","content":"完成"}',
  ));
  const events = [];
  await studioApi.runEnsemble("背景", "问题", ["linxi"], [], (event) => events.push(event));
  assert.deepEqual(events.map((event) => event.content), ["你好", "完成"]);
});

test("reports truncated streams instead of silently succeeding", async (t) => {
  t.mock.method(globalThis, "fetch", async () => streamResponse('{"type":"message","content":"部分回复"}\n'));
  await assert.rejects(studioApi.runEnsemble("背景", "问题", ["linxi"], [], () => {}), /连接提前结束/);
});

test("accepts a provider error as a terminal event", async (t) => {
  t.mock.method(globalThis, "fetch", async () => streamResponse('{"type":"error","content":"服务不可用"}'));
  const events = [];
  await studioApi.runEnsemble("背景", "问题", ["linxi"], [], (event) => events.push(event));
  assert.equal(events[0].type, "error");
});

test("cancels the reader and releases its lock after malformed JSON", async (t) => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("invalid\n")); },
    cancel() { cancelled = true; },
  });
  t.mock.method(globalThis, "fetch", async () => new Response(body));
  await assert.rejects(studioApi.runEnsemble("背景", "问题", ["linxi"], [], () => {}), SyntaxError);
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});

test("bounds long chat histories while retaining the newest context", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push(JSON.parse(init.body));
    return url.endsWith("/chat")
      ? Response.json({ reply: "回复" })
      : streamResponse('{"type":"complete","content":"完成"}\n');
  });
  const history = Array.from({ length: 140 }, (_, index) => ({ role: "user", content: String(index) }));
  await studioApi.chat("linxi", "问题", history);
  await studioApi.runEnsemble("背景", "问题", ["linxi"], history, () => {});
  assert.deepEqual(requests[0].history, history.slice(-20));
  assert.deepEqual(requests[1].history, history.slice(-60));
  assert.equal(history.length, 140);
});
