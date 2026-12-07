import { test, expect } from "@playwright/test";
import seed from "../../shared/seed-agents.json" with { type: "json" };
import tools from "../../shared/tools.json" with { type: "json" };

test.beforeEach(async ({ page }) => {
  let agents = structuredClone(seed);
  let settings = { groupName: "产品共创小组" };
  const runs: Record<string, unknown>[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path === "/api/settings" && method === "PUT") settings = route.request().postDataJSON();
    if (path === "/api/agents" && method === "POST") {
      const agent = { ...route.request().postDataJSON(), portraitUrl: "/agent-images/linxi.webp" };
      agents.push(agent);
      return route.fulfill({ status: 201, json: agent });
    }
    if (/^\/api\/agents\/[^/]+$/.test(path)) {
      const id = path.split("/").at(-1);
      if (method === "DELETE") {
        agents = agents.filter((agent) => agent.id !== id);
        return route.fulfill({ status: 204 });
      }
      if (method === "PUT") {
        const updated = route.request().postDataJSON();
        agents = agents.map((agent) => agent.id === id ? updated : agent);
        return route.fulfill({ json: updated });
      }
    }
    if (path.endsWith("/chat/stream")) {
      const events = [
        { type: "tool", content: "计算器（12*5） → 60", metadata: {} },
        { type: "delta", content: "我会先", metadata: {} },
        { type: "delta", content: "验证证据。", metadata: {} },
        { type: "reply", content: "我会先验证证据。", metadata: { agent_id: "linxi", agent_name: "林溪" } },
      ];
      return route.fulfill({ contentType: "application/x-ndjson", body: events.map((event) => JSON.stringify(event)).join("\n") + "\n" });
    }
    if (path === "/api/runs" && method === "POST") {
      const { background, prompt, agent_ids: ids } = route.request().postDataJSON();
      const events = [
        { type: "status", sequence: 1, content: "开始", metadata: {} },
        ...agents.filter((agent) => ids.includes(agent.id)).flatMap((agent, index) => [
          { type: "delta", sequence: index + 2, agent_id: agent.id, agent_name: agent.name, content: agent.name, metadata: {} },
          { type: "message", sequence: index + 2, agent_id: agent.id, agent_name: agent.name, content: `${agent.name}的验证建议`, metadata: {} },
        ]),
        { type: "complete", sequence: ids.length + 2, content: "完成", metadata: {} },
      ];
      const stored = events.filter((event) => event.type !== "delta");
      runs.unshift({ id: "test-run", background, prompt, provider: "local-demo", model: "persona-rule-engine", status: "completed", created_at: "2026-01-02T03:04:05Z", completed_at: "2026-01-02T03:04:06Z", events: stored });
      return route.fulfill({ contentType: "application/x-ndjson", body: events.map((event) => JSON.stringify(event)).join("\n") + "\n" });
    }
    if (path.startsWith("/api/runs/")) return route.fulfill({ json: runs[0] });
    const payload = path === "/api/health" ? {
      status: "ok", provider: "local-demo", live_provider_configured: false,
      model: "persona-rule-engine", database: "contract.db", tools,
      image_provider: "environment-image-provider", image_generation_configured: false,
    } : path === "/api/agents" ? agents : path === "/api/settings" ? settings
      : path === "/api/models" ? { provider: "local-demo", data: [{ id: "persona-rule-engine" }] }
      : path === "/api/runs" ? runs : {};
    await route.fulfill({ json: payload });
  });
});

for (const theme of ["light", "dark"]) {
  test(`${theme} studio and archive keep their appearance`, async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("persona-rule-engine", { exact: true }).first()).toBeVisible();
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`studio-${theme}.png`, { fullPage: true });
    await page.getByRole("button", { name: "运行记录", exact: true }).click();
    await expect(page.getByText("还没有运行记录")).toBeVisible();
    await expect(page).toHaveScreenshot(`archive-${theme}.png`, { fullPage: true });
  });
}

test("edits, creates, chats, runs, archives and deletes through the browser", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByText("persona-rule-engine", { exact: true }).first()).toBeVisible();
  await page.getByRole("textbox", { name: "团体名称" }).fill("回归测试团队");
  await page.getByRole("textbox", { name: "团体名称" }).press("Enter");
  await page.getByRole("textbox", { name: "性格", exact: true }).fill("重构后仍保留我的判断。");
  await expect(page.getByRole("status")).toContainText("已保存");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "团体名称" })).toHaveValue("回归测试团队");
  await expect(page.getByRole("textbox", { name: "性格", exact: true })).toHaveValue("重构后仍保留我的判断。");
  await page.getByRole("button", { name: "与 林溪 单独聊天" }).click();
  await page.getByRole("textbox", { name: "给 林溪 发消息", exact: true }).fill("先验证什么？");
  await page.getByRole("button", { name: "发送", exact: true }).click();
  await expect(page.getByText("我会先验证证据。", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "用到的工具" })).toContainText("计算器（12*5） → 60");
  await page.getByRole("button", { name: "关闭单聊" }).click();
  await page.getByRole("button", { name: "添加新人物", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "创建一个具体的人" });
  await dialog.getByRole("textbox", { name: "姓名", exact: true }).fill("测试成员");
  await dialog.getByRole("textbox", { name: "角色 / 职业" }).fill("测试工程师");
  await dialog.getByRole("button", { name: "创建人物", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "编辑 测试成员 的人物配置" })).toBeVisible();
  await page.getByRole("textbox", { name: "向所有 Agent 提问" }).fill("验证协作流程");
  await page.getByRole("textbox", { name: "向所有 Agent 提问" }).press("Control+Enter");
  await expect(page.getByText("测试成员的验证建议", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "运行记录", exact: true }).click();
  await expect(page.getByText("测试成员的验证建议", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "工作室", exact: true }).click();
  await page.getByRole("button", { name: "删除 测试成员", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除 测试成员", exact: true }).click();
  await expect(page.getByRole("button", { name: "编辑 测试成员 的人物配置" })).not.toBeVisible();
  expect(errors).toEqual([]);
});
