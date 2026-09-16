import assert from "node:assert/strict";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the ComMan demo", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>ComMan · 群像<\/title>/i);
  assert.match(html, /ComMan/);
  assert.match(html, /产品共创小组/);
  assert.match(html, /Local Engine/);
  assert.match(html, /点击名称即可编辑/);
  assert.match(html, /整体故事背景/);
  assert.match(html, /依次回答 · 自主交流/);
  assert.match(html, /林溪/);
  assert.match(html, /程野/);
  assert.match(html, /沈知/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|SkeletonPreview/i);
});

