# 重构执行记录 · 2026-09-16

本轮按用户授权，完成两份文档中当前代码库可落地的任务。原始分析和任务设计保留为历史基线；以本记录、ADR 和测试为当前状态。变更位于 `codex/contract-persona-refactor`，未提交、未部署。

| 任务 | 落地结果 | 主要证据 |
| --- | --- | --- |
| T0.1 | OpenAPI、NDJSON、错误响应、旧库迁移、15 份完整提示词冻结 | backend/tests/contract |
| T0.2 | 源码正则断言改 DOM/API 行为测试；禁用功能标记单独扫描 | tests/unit、scripts/check-forbidden.mjs |
| T0.3 | Vitest、Testing Library、Playwright、四个 CI job | vitest.config.ts、playwright.config.ts、.github/workflows/ci.yml |
| T1 | 集中配置、校验、敏感值脱敏，保留旧变量与路径优先级 | backend/core/config.py、.env.example |
| T2 | 构建时 API 地址/token，所有 API/docs 链接统一配置 | app/studio/config/env.ts |
| T3 | 种子、工具、枚举、限制共用 JSON | shared/ |
| T4 | 类型化异常、统一 HTTP/流错误、结构化日志与请求关联 | backend/core、backend/api |
| T5 | 线程连接复用、WAL、事务、锁、迁移和仓储拆分 | backend/infrastructure/db |
| T6 | 阻塞数据库工作移出事件循环，生命周期关闭，取消收尾 | backend/application、backend/runtime.py |
| T7 | PersonaFacts 与三类模板、旧入口兼容 | backend/domain、backend/infrastructure/prompts |
| T8 | HTTP 连接池、共用解析、可选总预算 | backend/infrastructure/llm |
| T9 | 路由/应用服务/端口分层，API 导入兼容 | backend/api、application、ports |
| T10 | Zod、独立 bootstrap Results、NDJSON 清理、契约类型映射 | app/studio/lib/api、contracts、tests/contract |
| T11 | 工作区拆分，持久化串行，初始化/删除/取消竞态回归 | app/studio/hooks、tests/unit |
| T12 | Dialog、SubmitTextarea、AgentPortrait 与公共 hook | app/studio/components/ui |
| T13 | 分离 context 投影和连接组件，实测单次编辑 1–2 个区域提交 | tests/unit/context-projections-components.test.tsx |
| T14 | Inspector 四个 tab 拆分，限制集中 | app/studio/components/inspector |
| T15 | 全局 CSS 缩至 141 行，模块作用域，四张原始截图保持 | app/globals.css、app/studio/styles、tests/e2e |
| T16 | keepalive 配额控制、API 隔离草稿日志、重放与 ACK 竞态保护 | hooks 持久化实现与 deferred-request 测试 |
| T17 | 静态头像优化、绑定缺失回退、归档请求竞态（TTL/LRU 缓存后已移除） | worker/index.ts、hooks 归档实现 |
| T18 | 可选写鉴权、速率限制、计算器 AST/运算规模限制 | backend/tests/test_hardening.py |
| T19 | 可选保留期、事件分页、会话展示上限与归档入口 | backend 仓储、前端运行 hook |
| T20 | 兼容依赖升级、安全审计、架构 lint、严格类型、CI/ADR/文档、编辑器配置模板 | package-lock.json、pyproject.toml、docs/adr |

## 与草案的明确差异

- 生产环境遇到缺失必需字段的 API 响应会使该请求失败，并保留 bootstrap 的其他成功结果；不把错误数据强制当成合法类型。新增未知字段仍兼容。
- 计算器使用 AST 和操作数/中间值边界；线程超时不能终止实际运算，因此未采用该不可靠方案。
- Windows 本地 Images 模拟绑定导致 Worker 启动 ECONNRESET；已实测移除该本地绑定后服务恢复。开发使用安全原图回退，生产构建保留 IMAGES 绑定。
- 实测 vinext 加载 `next.config.ts`，所以保留；`next/*` 由构建别名提供，以真实构建/SSR/图片测试验证。
- SQLite 原来已有驱动默认等待时间，历史“完全无 busy timeout”判断不够精确；现在明确设置并覆盖并发行为。
- `backend.api` 改为包并保留 `create_router` 导出；同名 api.py 会被包遮蔽，故移除该文件。
- 页面退出请求无法保证送达，增加本地草稿日志恢复；存储禁用/清空时仍只能尽力保存。
- 渲染隔离用可执行 Profiler 测试记录，替代开发工具截图；UI 截图独立保护外观。
- 行为修正集中列于 CHANGELOG，包括异常状态码、部分初始化降级和并发问题。

## 不在本轮擅自执行的事项

更换默认头像、统一各处历史截断长度、聊天窗口新增遮罩关闭，属于产品行为改变；旧导入兼容层删除属于后续版本迁移，均保留现有约定。线上部署、真实付费模型调用和逐任务远程 PR 未执行。默认关闭的鉴权、总预算、限流、保留期已经实现并测试，不是待实现项。

鉴权 token 在浏览器可见，仅适合个人部署；进程级锁与限流不等于分布式协调。浏览器回归使用确定性 API fixtures，后端通过临时 SQLite 和离线/模拟供应商验证，不能替代线上供应商和 Cloudflare 账号环境验证。CI 配置已落地，本地执行结果不代表远程 CI 已运行。

## 验证与详细记录

本地最终验证结果：

- `.venv/Scripts/python.exe -m unittest discover -s backend/tests -v`：54/54 通过（原始 19 个、契约 10 个、加固 25 个）。
- `ruff check backend`、`mypy`：通过；严格检查 15 个文件。`lint-imports`：3 条规则全部通过。
- `npm run verify`：lint、生产构建、类型检查、52/52 单元/组件测试、1/1 SSR 测试通过。
- `npm run test:contract`：通过，OpenAPI 唯一公开形状扩展为两个可选分页参数。
- `npx playwright test`：3/3 通过，涵盖四张原始明暗主题截图及完整编辑/聊天/群聊/归档/删除流程；截图阈值 0.1%。
- 使用非默认 `NEXT_PUBLIC_API_BASE` 和测试公开 token 构建，检查两者出现在客户端产物；之后默认构建恢复成功。
- `npm audit --audit-level=low`：0 vulnerabilities。
- `git diff --check`：通过。
- Windows 本地 `npm run dev`：首页及优化图片端点 200，未授权远程图片 400；Worker 回退新增 3 个单元测试。

细节见 [后端记录](backend-refactor-notes.md)、[状态记录](frontend-state-notes.md)、[UI 记录](ui-refactor-notes.md)、[API 记录](frontend-api-notes.md) 和 [ADR](adr/0001-layering.md)。
