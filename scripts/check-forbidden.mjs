import { readdir, readFile } from "node:fs/promises";

const root = new URL("../app/", import.meta.url);
const forbidden = /seedScenes|scene-flow|scene-card|需求探索|方案设计|观点辩论|风险评审|react-loading-skeleton/;
let failures = 0;
for (const name of await readdir(root, { recursive: true })) {
  if (!/\.(tsx?|css)$/.test(name)) continue;
  if (forbidden.test(await readFile(new URL(name.replaceAll("\\", "/"), root), "utf8"))) {
    console.error(`Removed legacy feature found in app/${name}`);
    failures += 1;
  }
}
process.exitCode = failures ? 1 : 0;
