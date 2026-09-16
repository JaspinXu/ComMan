import { expect, it, vi } from "vitest";
import worker from "../../worker/index";

vi.mock("vinext/server/app-router-entry", () => ({ default: { fetch: vi.fn() } }));
const context = { waitUntil: vi.fn(), passThroughOnException: vi.fn() };
const imageRequest = () => new Request("http://localhost:3000/_vinext/image?url=%2Fagent-images%2Flinxi.webp&w=256&q=75");

it("serves validated local images through Vite when development has no asset binding", async () => {
  const fetcher = vi.fn(async () => new Response("portrait", { headers: { "content-type": "image/webp" } }));
  vi.stubGlobal("fetch", fetcher);
  const response = await worker.fetch(imageRequest(), {}, context);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("portrait");
  expect(fetcher).toHaveBeenCalledWith(expect.objectContaining({ url: "http://localhost:3000/agent-images/linxi.webp" }));
});

it("uses the production asset binding when available", async () => {
  const assets = { fetch: vi.fn(async () => new Response("bound portrait", { headers: { "content-type": "image/webp" } })) };
  const response = await worker.fetch(imageRequest(), { ASSETS: assets }, context);
  expect(await response.text()).toBe("bound portrait");
  expect(assets.fetch).toHaveBeenCalledOnce();
});

it("rejects unconfigured remote images before the fallback fetch", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const response = await worker.fetch(new Request("http://localhost:3000/_vinext/image?url=https%3A%2F%2Fevil.invalid%2Fa.png&w=256&q=75"), {}, context);
  expect(response.status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
