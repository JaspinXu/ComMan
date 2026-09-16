# ComMan 渐进式重构计划（REFACTOR_PLAN）

> 当前状态（2026-09-16）：T0.1–T20 的可落地工作已实现，完成情况、验证证据和草案修正统一见 [重构执行记录](docs/REFACTOR_EXECUTION.md)。下文保留原始分析/计划，不代表仍全部待办。

> 基线：`TECH_DEBT.md`（提交 `a07c6b5`）＋ 当前代码结构（`app/`、`backend/`、`worker/`、`tests/`）。
> 目标：在 **不改变任何对外 API / UI 行为** 的前提下，把项目推进到生产级：可部署、可观测、可测试、可演进。
> 本文中的缺陷编号（H1、E3、P2、D4、#2 …）都对应 `TECH_DEBT.md` 里的同名条目。

---

## 目录

1. [重构总原则（无损重构约束）](#1-重构总原则无损重构约束)
2. [目标架构设计](#2-目标架构设计)
3. [任务总览与依赖图](#3-任务总览与依赖图)
4. [Phase 0 — 安全网先行](#phase-0--安全网先行)
5. [Phase 1 — 配置与单一事实来源](#phase-1--配置与单一事实来源)
6. [Phase 2 — 后端分层](#phase-2--后端分层)
7. [Phase 3 — 前端分层](#phase-3--前端分层)
8. [Phase 4 — 构建、安全与收尾](#phase-4--构建安全与收尾)
9. [规范的 Types / Interfaces 校验定义](#9-规范的-types--interfaces-校验定义)
10. [每个 Task 的完成标准（DoD）与 PR 模板](#10-每个-task-的完成标准dod与-pr-模板)

---

## 1. 重构总原则（无损重构约束）

### 1.1 什么叫"对外契约"（重构期间冻结）

| 契约面 | 冻结内容 | 如何校验 |
| --- | --- | --- |
| REST 路径 / 方法 / 状态码（成功路径） | `GET/PUT /api/settings`、`GET/POST /api/agents`、`PUT/DELETE /api/agents/{id}`、`POST /api/agents/{id}/portrait`、`POST /api/agents/{id}/chat`、`GET /api/agent-images/{filename}`、`GET /api/models`、`POST /api/tools/{name}/execute`、`POST/GET /api/runs`、`GET /api/runs/{id}`、`GET /api/health`、`GET /` | OpenAPI 快照对比（T0.1） |
| JSON 字段名与大小写 | Agent 用 camelCase 别名（`englishName`、`customAttributes`、`portraitUrl`…），Run / Health 用 snake_case | 响应快照测试 |
| 错误体结构 | `{"detail": string}` —— 前端 `failureMessage()` 依赖它 | 契约测试 |
| NDJSON 事件流 | 每行一个 `RunEvent`，事件顺序 `status → message* → complete`，或以 `error` 结尾；`Content-Type: application/x-ndjson` | 事件序列黄金测试（golden test） |
| 环境变量名 | `SOCLAAS_*`、`IMAGEGEN_*`、`COMMAN_DB` / `COMMAN_AGENTS_DB` / `PERSONA_LAB_DB`、`AGENT_IMAGE_PATH` | `test_database_environment_aliases_and_precedence` |
| SQLite 表结构 | 5 张表的列与语义；只允许**增加**（索引、`user_version`） | 迁移测试：用旧库启动 |
| Python 导入路径 | `backend.config`、`backend.models`、`backend.repository`、`backend.providers`、`backend.orchestrator`、`backend.tools`、`backend.imagegen`、`backend.runtime`、`backend.main:app` | 保留兼容垫片（shim），见 §2.3 |
| UI 可见行为 | 文案、交互流程、默认值（团队名、默认背景、新角色默认头像等） | SSR 断言＋Playwright 截图 |

### 1.2 铁律

1. **先加测试，再动代码。** 每个 Task 开工前，先补齐能锁住当前行为的测试；测试在重构前后都必须是绿的。
2. **一个 Task = 一个 PR = 可独立回滚。** 不允许跨 Task 顺手修改。
3. **测试只改路径，不改断言。** 移动模块时，可以同步修改 `import` / `patch()` 的目标路径，但断言内容不能动。唯一例外是 T0.2，它专门替换脆弱测试。
4. **"行为修正"单独标记。** 把"未定义的 500"修成"文档化的 4xx/503"属于修 bug，不算破坏契约。但必须在 PR 标题里标 `[behavior-fix]`，并写进 CHANGELOG。本文用 ⚠️ 标出这类改动。
5. **新增能力默认关闭。** 鉴权 token、整体超时、数据保留策略等，环境变量未设置时行为与现在完全一致。
6. **先加兼容层，再迁移调用方，最后删旧代码。** 旧模块至少保留一个小版本作为 re-export 垫片。

---

## 2. 目标架构设计

### 2.1 顶层结构

```
comman_agents/
├── shared/                          # 跨语言单一事实来源（D1 / D9 / D10 / H6）
│   ├── seed-agents.json             # 三个种子角色（前后端共用）
│   ├── limits.json                  # 字段长度、历史截断、上限等魔法数字
│   ├── enums.json                   # RunStatus / RunEventType
│   └── openapi.snapshot.json        # 生成物：API 契约快照（CI 对比）
│
├── backend/                         # Python 包名保持不变（测试与 uvicorn 入口依赖它）
│   ├── __init__.py
│   ├── main.py                      # 仅 create_app()＋app（保持 backend.main:app）
│   ├── runtime.py                   # 组合根（Composition Root），负责依赖装配与生命周期
│   │
│   ├── core/                        # 与业务无关的基础设施
│   │   ├── config.py                # Settings（原 config.py 迁入）
│   │   ├── limits.py                # 读取 shared/limits.json → 常量
│   │   ├── errors.py                # 领域异常层级
│   │   ├── logging.py               # 结构化日志
│   │   └── security.py              # 可选 API Token、CORS 配置
│   │
│   ├── domain/                      # 纯数据＋规则，不依赖 FastAPI / httpx / sqlite
│   │   ├── agent.py                 # AgentConfig, Sliders, CustomAttribute
│   │   ├── run.py                   # RunRequest, RunEvent, RunSummary, RunStatus, RunEventType
│   │   ├── chat.py                  # ChatMessage, DirectChatRequest/Response
│   │   ├── studio.py                # StudioSettings
│   │   └── persona.py               # persona_block()：人格 → 文本（D2）
│   │
│   ├── ports/                       # 抽象接口（typing.Protocol）
│   │   ├── repositories.py          # AgentRepository / SettingsRepository / RunRepository
│   │   ├── llm.py                   # LLMProvider
│   │   ├── images.py                # PortraitGenerator, ImageStore
│   │   └── tools.py                 # ToolHandler, ToolCatalog
│   │
│   ├── application/                 # 用例层（编排领域对象与端口）
│   │   ├── agent_service.py         # 创建 / 更新 / 删除（含尽力清理头像）
│   │   ├── run_service.py           # 原 Orchestrator
│   │   ├── chat_service.py
│   │   ├── portrait_service.py
│   │   └── tool_service.py          # 授权校验＋执行
│   │
│   ├── infrastructure/
│   │   ├── db/
│   │   │   ├── connection.py        # 连接管理、PRAGMA、busy_timeout、读写锁
│   │   │   ├── schema.py            # DDL
│   │   │   ├── migrations.py        # 基于 PRAGMA user_version 的一次性迁移
│   │   │   ├── seeding.py           # 种子与回填
│   │   │   ├── agent_repo.py
│   │   │   ├── settings_repo.py
│   │   │   └── run_repo.py
│   │   ├── llm/
│   │   │   ├── http.py              # 共享 httpx.AsyncClient 工厂
│   │   │   ├── soclaas.py
│   │   │   ├── local_demo.py
│   │   │   └── factory.py           # build_provider()
│   │   ├── images/
│   │   │   ├── openai_compatible.py # 原 PortraitGenerator
│   │   │   └── file_store.py        # 落盘 / 删除，统一 OSError 处理
│   │   ├── prompts/
│   │   │   ├── group_prompt.py
│   │   │   ├── direct_prompt.py
│   │   │   └── portrait_prompt.py
│   │   └── tools/
│   │       ├── registry.py
│   │       └── calculator.py        # 带幂运算上界的安全求值器
│   │
│   ├── api/
│   │   ├── app_factory.py           # FastAPI 实例、中间件、异常处理器
│   │   ├── deps.py                  # Depends(get_runtime) 等
│   │   ├── exception_handlers.py    # 领域异常 → HTTP，统一输出 {"detail"}
│   │   ├── streaming.py             # NDJSON 编码与流内兜底
│   │   └── routers/
│   │       ├── meta.py              # / 和 /api/health
│   │       ├── agents.py
│   │       ├── images.py
│   │       ├── chat.py
│   │       ├── models.py
│   │       ├── tools.py
│   │       ├── settings.py
│   │       └── runs.py
│   │
│   ├── config.py  models.py  repository.py  providers.py      ┐ 兼容垫片：只做 re-export，
│   ├── orchestrator.py  tools.py  imagegen.py  prompts.py     │ 带 DeprecationWarning，
│   ├── seed.py  api.py                                        ┘ Phase 4 删除
│   │
│   └── tests/
│       ├── unit/                    # domain / prompts / calculator / persona
│       ├── integration/             # repository（真实 SQLite）、API（TestClient）
│       ├── contract/                # OpenAPI 快照、NDJSON 黄金序列、错误体结构
│       └── test_backend.py          # 原测试保留，逐步拆入上面三个目录
│
├── app/                             # vinext / Next App Router 约定目录，名称不能改
│   ├── layout.tsx
│   ├── page.tsx                     # 瘦身：<StudioProvider><StudioShell/></StudioProvider>
│   ├── globals.css                  # 只保留 design tokens、reset、全局布局（目标 < 200 行）
│   └── studio/
│       ├── config/
│       │   ├── env.ts               # API_BASE / DOCS_URL（H1）
│       │   └── limits.ts            # 从 shared/limits.json 派生
│       ├── contracts/               # 运行时校验＋类型（§9.2）
│       │   ├── schemas.ts           # zod schema
│       │   └── index.ts             # z.infer 导出类型；替代 types.ts
│       ├── lib/
│       │   ├── api/
│       │   │   ├── http.ts          # request() / failureMessage()
│       │   │   ├── ndjson.ts        # 流式解析（纯函数，可单测）
│       │   │   └── studio-api.ts    # StudioApi 实现
│       │   ├── agents.ts            # selectAgent()、makeNewAgent() 等纯函数（D8）
│       │   └── errors.ts            # errorMessage()、isAbortError()
│       ├── state/
│       │   └── studio-provider.tsx  # Context，消除 52 个透传 props（#3）
│       ├── hooks/
│       │   ├── use-agents.ts
│       │   ├── use-agent-persistence.ts
│       │   ├── use-portraits.ts
│       │   ├── use-studio-settings.ts
│       │   ├── use-workspace.ts     # 组合上面四个，返回形状与现在一致（兼容层）
│       │   ├── use-ensemble.ts
│       │   ├── use-direct-chat.ts
│       │   ├── use-run-archive.ts
│       │   ├── use-model-catalogue.ts
│       │   ├── use-studio-view.ts
│       │   ├── use-async-action.ts          # D6
│       │   ├── use-submit-on-mod-enter.ts   # D5
│       │   ├── use-stick-to-bottom.ts
│       │   ├── use-dialog-behaviour.ts
│       │   └── use-theme-toggle.ts
│       ├── hooks.ts                 # barrel，re-export（兼容层）
│       ├── api.ts  types.ts  defaults.ts   # barrel，re-export（兼容层）
│       ├── components/ui/           # 无业务原语
│       │   ├── dialog.tsx  dialog.module.css         # D4
│       │   ├── submit-textarea.tsx
│       │   └── agent-portrait.tsx   # 统一 <Image>，去掉 unoptimized（P5）
│       └── features/
│           ├── shell/top-bar.tsx  (+ .module.css)
│           ├── agents/
│           │   ├── agent-rail.tsx
│           │   ├── cast-strip.tsx
│           │   ├── create-agent-dialog.tsx
│           │   ├── confirm-delete-dialog.tsx
│           │   └── inspector/
│           │       ├── agent-inspector.tsx
│           │       ├── identity-tab.tsx
│           │       ├── mind-tab.tsx
│           │       ├── tools-tab.tsx
│           │       └── json-tab.tsx
│           ├── ensemble/ensemble-panel.tsx
│           ├── chat/chat-dialog.tsx
│           └── runs/run-history.tsx
│
├── worker/index.ts                  # Cloudflare Worker 入口（保持不变）
├── tests/                           # 前端测试
│   ├── unit/                        # vitest：ndjson、studio-api、纯函数、hooks
│   ├── ssr/rendered-html.test.mjs   # 只保留 SSR 行为断言
│   └── e2e/                         # Playwright：关键流程＋视觉回归
├── scripts/                         # verify-local.ps1 / run-demo.ps1＋跨平台 verify.mjs
├── pyproject.toml                   # ruff、mypy、pytest 配置（替代散落配置）
└── .github/workflows/ci.yml
```

### 2.2 分层依赖规则（Clean Architecture）

```
api ──▶ application ──▶ domain
 │           │             ▲
 │           ▼             │
 │         ports ──────────┘
 ▼           ▲
runtime ──▶ infrastructure（实现 ports）
```

- `domain/` 只能依赖标准库和 `pydantic`。
- `application/` 只能依赖 `domain/` 和 `ports/`，**不能** import `httpx`、`sqlite3`、`fastapi`。
- `infrastructure/` 实现 `ports/` 中的 Protocol。
- `runtime.py` 是唯一知道具体实现类的地方。
- 用 `import-linter` 在 CI 中强制这些规则（T20）。

前端同理：`features/` → `hooks/` / `state/` → `lib/` → `contracts/`。`lib/` 和 `contracts/` 不能 import React。

### 2.3 兼容垫片示例

```python
# backend/repository.py（Phase 2 之后）
"""Deprecated: import from backend.infrastructure.db instead."""
import warnings

from .infrastructure.db import SqliteRepository as Repository  # noqa: F401
from .infrastructure.db.connection import utc_now  # noqa: F401

warnings.warn(
    "backend.repository is deprecated; use backend.infrastructure.db",
    DeprecationWarning,
    stacklevel=2,
)
```

> ⚠️ 注意 `unittest.mock.patch("backend.providers.httpx.AsyncClient")` 和 `patch("backend.config.PROJECT_ROOT")` 这类**打补丁到模块属性**的测试：模块移走后，补丁会打在垫片上，而垫片不会被真正使用。所以移动这类模块时，必须在**同一个 PR** 里把 `patch()` 的目标改到新路径（符合铁律 3）；更好的做法是改成依赖注入（见 T8）。

---

## 3. 任务总览与依赖图

| # | Task | 解决的债 | 风险 | 预估 | 依赖 |
| --- | --- | --- | --- | --- | --- |
| **T0.1** | 契约快照与黄金测试 | — | 低 | 0.5d | — |
| **T0.2** | 替换源码正则测试 | #6 | 低 | 0.5d | — |
| **T0.3** | 前端单测迁到 Vitest＋CI 骨架 | 3.4 | 低 | 0.5d | — |
| **T1** | 后端配置抽离 | H2 H3 H4 | 低 | 0.5d | T0.1 |
| **T2** | 前端环境变量与 API 地址 | H1 | 低 | 0.5d | T0.3 |
| **T3** | 共享常量与种子数据单一来源 | D1 D9 D10 H6 | 中 | 1d | T1 T2 |
| **T4** | 统一异常模型与处理器 | E1 E2 E3 E4 E7 | 中 | 1d | T0.1 |
| **T5** | 重构数据库层 | P1 D7 #5 | 中 | 1.5d | T0.1 |
| **T6** | 统一同步 / 异步边界 | P4 | 低 | 0.5d | T5 |
| **T7** | 人格文本构建器 | D2 | 低 | 0.5d | T0.1 |
| **T8** | Provider 层：连接复用与去重 | P2 P3 D3 | 中 | 1d | T4 |
| **T9** | API 路由拆分与服务层 | 分层 | 中 | 1d | T4–T8 |
| **T10** | 前端 API 客户端与运行时校验 | E5 | 中 | 1d | T2 T3 |
| **T11** | 拆分 god-hook `useWorkspace` | #2 P9 | 中 | 1.5d | T10 |
| **T12** | 通用 UI 与 Hook 原语 | D4 D5 D6 D8 | 低 | 1d | T11 |
| **T13** | 状态容器替代 prop drilling | #3 P7 | 中 | 1d | T11 T12 |
| **T14** | 拆分 AgentInspector | #4 | 低 | 0.5d | T13 |
| **T15** | 拆分单体 CSS | #1 | 中 | 2d | T14、Playwright 基线 |
| **T16** | 可靠的离页保存 | E6 | 低 | 0.5d | T11 |
| **T17** | 图片优化与运行记录缓存 | P5 P8 | 低 | 0.5d | T12 |
| **T18** | 安全加固 | H2 E1 | 中 | 1d | T9 |
| **T19** | 数据增长治理 | P6 | 低 | 1d | T5 T9 |
| **T20** | 构建、依赖与收尾清理 | 3.4 H5 | 低 | 1d | 全部 |

```
T0.1 ─┬─ T1 ──┐
      ├─ T4 ──┼── T8 ──┐
      ├─ T5 ── T6 ─────┼── T9 ── T18 ── T19
      └─ T7 ───────────┘
T0.3 ── T2 ──┴── T3 ── T10 ── T11 ─┬─ T12 ── T13 ── T14 ── T15
T0.2 ─────────────────────────────┘  ├─ T16          T12 ── T17
                                        全部 ──▶ T20
```

后端（T4–T9）和前端（T10–T17）两条线在 T3 之后可以**并行推进**。

---

## Phase 0 — 安全网先行

> 第一批先完成 T0.1 + T7（29 个后端测试、15 份提示词快照），后续按用户授权扩展到全部可行任务。完整状态见上方执行记录。

### T0.1 契约快照与黄金测试

**目标**：先把当前对外行为"拍照"存下来，后面每个 PR 都拿它对比。

**步骤**
1. 新增 `scripts/export_openapi.py`：`create_app(build_runtime(test_settings)).openapi()` → `shared/openapi.snapshot.json`（键排序）。
2. `backend/tests/contract/test_openapi_snapshot.py`：重新生成后与快照逐字节比较。允许的差异只有 `info.version`。
   - 拆分路由（T9）时要**保留处理函数名**，因为 FastAPI 的 `operationId` 由函数名＋路径生成。
3. `backend/tests/contract/test_run_stream_golden.py`：用 `LocalDemoProvider`＋固定时钟跑 `POST /api/runs`，把事件的 `type / sequence / agent_id / content / metadata` 存成 `golden/run_three_agents.ndjson`。
4. `test_error_shapes.py`：404 / 409 / 400 / 403 的响应体都必须是 `{"detail": str}`。
5. `test_legacy_db_boot.py`：从带 `scene_id` 列、缺少 `story_background` 列的老库启动，断言迁移成功、数据仍可读。

**验收**：`npm run backend:test` 全绿，快照文件入库。

### T0.2 替换脆弱的源码正则测试（#6）

**目标**：去掉 `tests/rendered-html.test.mjs` 中第二个用例对**源码文本**的 40+ 条正则。否则后面每次移动文件都会误报。

**步骤**
1. 第一个用例（SSR 渲染断言）原样保留，移到 `tests/ssr/`。
2. 把第二个用例逐条分类：
   - **UI 行为**（如"新人物暂用默认形象"会显示出来）→ 改写为 Vitest＋Testing Library 的组件测试，断言渲染出的 DOM。
   - **防止旧功能复活**（`seedScenes|scene-flow|需求探索`）→ 合并成一条 `scripts/check-forbidden.mjs`，只扫描 `app/**`，作为 lint 步骤。
   - **已无意义的断言** → 删除，并在 PR 中逐条说明原因。

**验收**：原第二个用例覆盖的每个 UI 事实，都能在新测试中找到对应断言（PR 附对照表）。

### T0.3 前端测试基础设施与 CI 骨架

**目标**：把 `node --experimental-strip-types` 换成 Vitest，并建立 CI。

> 为什么必须换：后续 `api.ts` 会引入 `@/` 路径别名、JSON import 和 zod，裸 Node 的 strip-types 无法解析这些。仓库里已经有 Vite，所以 Vitest 几乎零成本。

**步骤**
1. 加入 `vitest`、`@testing-library/react`、`jsdom`。
2. `tests/api.test.mjs` → `tests/unit/studio-api.test.ts`，**断言原样搬迁**。
3. `package.json`：
   - `"test:unit": "vitest run"`
   - `"test": "node --test tests/ssr/*.test.mjs"`（不再隐含 build）
   - `"verify"` 里显式先跑 `build`。
4. `.github/workflows/ci.yml` 分三个 job：
   - `backend`：pytest＋ruff
   - `frontend`：lint → **build（顺带生成 `.next/types`）** → typecheck → unit → ssr
   - `contract`：OpenAPI 快照对比
5. Playwright 基线：对 studio / runs 两个视图的亮色和暗色模式截图，存为 T15 的视觉回归基准。

**验收**：在全新 clone 上跑 `npm ci && npm run verify` 能通过（修复 3.4 中"typecheck 在全新 clone 上失败"的问题）。

---

## Phase 1 — 配置与单一事实来源

### T1 抽离后端配置（H2 H3 H4）

**步骤**
1. `backend/config.py` → `backend/core/config.py`，原位置留垫片。同 PR 内把测试里的 `patch("backend.config.PROJECT_ROOT")` 改为新路径。
2. `Settings` 新增字段。**默认值都等于现在代码里的硬编码值**，所以行为不变：

   | 新字段 | 环境变量 | 默认值（= 现状） |
   | --- | --- | --- |
   | `cors_origins: tuple[str, ...]` | `COMMAN_CORS_ORIGINS`（逗号分隔） | `http://localhost:3000,http://127.0.0.1:3000` |
   | `cors_origin_regex: str \| None` | `COMMAN_CORS_ORIGIN_REGEX` | `http://[A-Za-z0-9._\-]+:3000` |
   | `api_token: str \| None` | `COMMAN_API_TOKEN` | `None`（不启用鉴权） |
   | `default_portrait_url: str` | `COMMAN_DEFAULT_PORTRAIT_URL` | `/agent-images/linxi.webp` |
   | `image_size` / `image_quality` / `image_min_timeout` | `IMAGEGEN_SIZE` / `IMAGEGEN_QUALITY` / `IMAGEGEN_MIN_TIMEOUT` | `1024x1536` / `medium` / `180` |
   | `group_reply_tokens` / `direct_reply_tokens` | `SOCLAAS_GROUP_TOKENS` / `SOCLAAS_DIRECT_TOKENS` | `600` / `700` |
   | `run_timeout_seconds: float \| None` | `COMMAN_RUN_TIMEOUT` | `None`（不限时） |

3. **H3**：`SOCLAAS_BASE_URL` / `SOCLAAS_MODEL` 的机构默认值暂时保留。当配置了 API Key 却依赖这两个默认值时，启动时打一条 `WARNING`，下一个主版本再删除默认值、改为启动即失败（fail-fast）。
4. `Settings.from_env()` 增加启动期校验：超时必须 > 0、URL 必须以 http 开头等。错误信息里写明是哪个环境变量有问题。
5. `.env.example` 补全所有新变量（全部注释掉，注明默认值）。

> ⚠️ **H4**（新角色默认继承"林溪"头像）改为中性占位图属于**产品决策**。本 Task 只把它变成配置项，现有断言 `created.json()["portraitUrl"] == "/agent-images/linxi.webp"` 保持成立。要不要换成中性图，另开 PR 决定。

### T2 前端环境变量与 API 地址（H1）

**步骤**
1. 新建 `app/studio/config/env.ts`：

   ```ts
   const configured = process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, "");

   /** Unset → identical to today's behaviour (same host, port 8000). */
   export function apiBase(): string {
     if (configured) return configured;
     if (typeof window === "undefined") return "http://127.0.0.1:8000";
     return `http://${window.location.hostname}:8000`;
   }

   export const apiDocsUrl = (): string => `${apiBase()}/docs`;
   ```

   > 需先验证：vinext 是否像 Next 一样在构建期内联 `NEXT_PUBLIC_*`。如果不支持，改用 `import.meta.env.VITE_API_BASE`，并在 `vite.config.ts` 里配置 `envPrefix`。

2. `api.ts` 的 `apiBase` 改为从 `config/env.ts` re-export，导出名保持不变。
3. `top-bar.tsx:44` 的死链改为 `apiDocsUrl()`。`agent-inspector.tsx:175` 的 `Python :8000` 改为展示 `new URL(apiBase()).host`；未配置时显示结果和现在一样。
4. 在 README 的"部署到 Worker"一节写明：需要设置 `NEXT_PUBLIC_API_BASE=https://api.example.com`，并在后端设置对应的 `COMMAN_CORS_ORIGINS`。

**验收**：不设置变量时，SSR 快照和单测不变。设置变量后，新单测断言请求发往配置的地址。

### T3 共享常量与种子数据单一来源（D1 D9 D10 H6）

**步骤**
1. 新建 `shared/seed-agents.json`，内容为 `backend/seed.py` 中完整的 3 个角色（包含 `portraitPrompt`）。
2. 新建 `shared/limits.json`：

   ```json
   {
     "agent": { "idMax": 64, "nameMax": 80, "roleMax": 120, "initialsMax": 4,
                "quoteMax": 1000, "outfitMax": 1000, "worldviewMax": 2000,
                "traitsMax": 24, "toolsMax": 32, "customAttributesMax": 64,
                "attributeNameMax": 80, "attributeContentMax": 2000,
                "portraitUrlMax": 1000, "portraitPromptMax": 5000 },
     "run":   { "agentIdsMax": 12, "backgroundMax": 8000, "promptMax": 4000,
                "historyAcceptMax": 120, "historyClientSend": 60,
                "historyOrchestratorKeep": 60, "historyProviderContext": 30 },
     "chat":  { "messageMax": 4000, "historyAcceptMax": 30,
                "historyClientSend": 20, "historyProviderContext": 20 },
     "runsListMax": 100
   }
   ```

   > H6 里指出的"四个不一致的数"（60 / 120 / 60 / 30）在这里**保留原值**，只是让每个数有了名字，含义清楚了。是否统一成同一个值，另开 PR 决定。

3. 新建 `shared/enums.json`：`{"runStatus": ["running","completed","failed","cancelled"], "runEventType": ["status","message","tool","error","complete"]}`。
4. Python 侧：
   - `core/limits.py` 读 JSON，暴露为冻结的 dataclass。
   - `models.py` 的 `Field(max_length=...)` 改为引用这些常量。
   - `seed.py` 改为 `json.load` 读文件，再逐个 `AgentConfig.model_validate`。
5. 前端侧：
   - `defaults.ts` 改为 `import seed from "@/shared/seed-agents.json"`，再经过 zod 解析（T10）。
   - `dialogs.tsx` / `agent-inspector.tsx` 的 `maxLength`、`/64` 文案都改为引用 `limits`。
6. `fallbackTools`（D10）暂时保留，但加一条契约测试：它的 `id` 集合必须等于后端 `ToolRegistry.manifests()` 的 `id` 集合。
7. `run-history.tsx` 的 `statusLabels` / `filters` 改为基于 `RUN_STATUSES` 常量生成，并用 `satisfies Record<RunStatus, string>` 让编译器保证覆盖完整（D9）。

**验收**：OpenAPI 快照不变（`maxLength` 值相同）。两个 seed 文件删除后，前后端首屏数据一致。新增测试确认前端 seed 与 `GET /api/agents` 在全新库上返回的结果深度相等。

> 注意：前端 seed 会因此多出 `portraitPrompt` 字段。后端就绪前，JSON Tab 会多显示这一行。这是可接受的"数据对齐"，在 PR 中说明即可。

---

## Phase 2 — 后端分层

### T4 统一异常模型与处理器（E1 E2 E3 E4 E7）

**步骤**
1. 新建 `core/errors.py`，异常层级见 §9.1.3。
2. 新建 `api/exception_handlers.py`：

   | 领域异常 | HTTP | 响应体 |
   | --- | --- | --- |
   | `NotFoundError` | 404 | `{"detail": msg}` |
   | `ConflictError` | 409 | 同上 |
   | `InvalidInputError` | 400 | 同上 |
   | `ForbiddenError` | 403 | 同上 |
   | `UpstreamError`（Provider 调用失败） | 502 | 同上 |
   | `ServiceUnavailableError`（生图失败） | 503 | 同上 |
   | 其他未捕获异常 | 500 | `{"detail": "Internal server error", "request_id": …}`，完整堆栈只写日志 |

3. 保证 `detail` 文案与现在**逐字一致**（例如 `"Agent not found"`、`"Tool is not authorized for this agent"`），由 T0.1 的错误体测试兜底。
4. 逐项修复：
   - ⚠️ **E1**：`calculator` 捕获 `SyntaxError` / `RecursionError`，转为 `InvalidInputError`。结果：`"1+"` 从 500 变为 400。幂运算上界放在 T18。
   - ⚠️ **E2**：生图流程中 `b64decode`、`raise_for_status`、`write_bytes` 抛出的异常统一包装为 `ServiceUnavailableError`，结果从 500 变为 503。
   - ⚠️ **E3**：删除角色时，头像清理改为"尽力而为"：`try/except OSError`，失败只记 `WARNING`，接口仍返回 204。同时删除前端 `deleteSelectedAgent` catch 分支里的 `persistAgent(target)`，因为当后端已经删除成功时，这一步会把角色写回去（放在 T11 里做）。
   - ⚠️ **E4**：`except Exception → 502` 收窄为 `except ProviderError → 502`。编程错误改由通用 500 处理器接管，不再把 `str(exc)` 泄露给客户端。
   - **E7**：`api/streaming.py` 把流内**所有**异常都转成 `{"type":"error"}` 行，并记录日志。HTTP 状态码仍为 200，这符合 NDJSON 协议，契约不变。
5. 新增 `request_id` 中间件（从 `X-Request-ID` 读取或自动生成），写入日志和 500 响应。这是新增字段，不影响现有字段。

**验收**：T0.1 全绿；新增 E1 / E2 / E3 / E4 的回归用例；CHANGELOG 列出 4 项 `[behavior-fix]`。

### T5 重构数据库层（P1 D7 #5）

**步骤**
1. 新建 `infrastructure/db/connection.py`：

   ```python
   class SqliteDatabase:
       """One connection per thread; writes serialised by a process-wide lock."""

       def __init__(self, path: Path, *, busy_timeout_ms: int = 5000) -> None: ...

       @contextmanager
       def read(self) -> Iterator[sqlite3.Connection]: ...

       @contextmanager
       def write(self) -> Iterator[sqlite3.Connection]:  # 持锁＋BEGIN IMMEDIATE
           ...

       def close_all(self) -> None: ...  # 在 lifespan 关闭时调用
   ```

   - 连接按线程复用（`threading.local`），只在建连时执行一次 `journal_mode=WAL`、`foreign_keys=ON`、**`busy_timeout=5000`**。
   - `read()` / `write()` 由类型区分，取代现在的"写方法加锁、读方法不加锁全靠人眼维持"（D7）。
2. `schema.py`（DDL）和 `migrations.py`：
   - 用 `PRAGMA user_version` 管理版本。v0 → v1 做两件事：补 `story_background` 列，并探测 `scene_id` 列；探测结果写进 `SqliteRunRepository` 的实例属性。
   - `create_run` 不再每次执行 `PRAGMA table_info`（#5 热路径问题）。
3. `seeding.py`：迁入种子播种和回填逻辑，SQL 语义不变。
4. 按领域拆出 `SqliteAgentRepository`、`SqliteSettingsRepository`、`SqliteRunRepository`，分别实现 §9.1.2 中的 Protocol。
5. 保留 `class SqliteRepository(AgentRepo, SettingsRepo, RunRepo)` 这个组合门面，**原有方法签名全部不变**；`backend/repository.py` 垫片把它导出为 `Repository`。
6. 新增并发测试：20 个线程同时 `add_event` 和 `save_agent`，断言没有 `database is locked` 错误。

**验收**：现有 20 个后端用例＋老库启动测试＋并发测试全绿；一次 3 人群聊的建连次数从 10 降到 ≤ 2（用计数 fixture 断言）。

### T6 统一同步 / 异步边界（P4）

**步骤**
1. `application/run_service.py` 中，所有 Repository 调用都通过一个小工具 `await run_sync(repo.method, ...)`（内部是 `asyncio.to_thread`）执行。
2. `finally` 分支里的 `finish_run('cancelled')` 同样走线程池，并用 `asyncio.shield` 保护，防止它自己被取消。
3. 同步路由（`def`）保持同步，交给 FastAPI 线程池执行，这本来就是正确的做法。

**验收**：`test_closing_run_stream_marks_it_cancelled`、`test_cancelling_generation_marks_run_cancelled` 仍然通过；新增断言：`run()` 执行期间事件循环没有被同步 I/O 阻塞（可用 `asyncio` debug 模式的 slow callback 日志检测）。

### T7 人格文本构建器（D2）

**步骤**
1. **先做快照**：用 3 个种子角色和 1 个"全空字段"角色，把 `system_prompt`、`direct_chat_system_prompt`、`portrait_prompt` 现在的输出逐字存为 golden 文件。
2. `domain/persona.py`：

   ```python
   @dataclass(frozen=True)
   class PersonaFacts:
       name: str
       role: str
       outfit: str
       traits: tuple[str, ...]
       worldview: str
       quote: str
       custom_attributes: tuple[tuple[str, str], ...]
       sliders: Sliders

       @classmethod
       def from_agent(cls, agent: AgentConfig) -> "PersonaFacts": ...
   ```

3. `infrastructure/prompts/*` 共用 `PersonaFacts`，各自只负责"标签语言、分隔符、规则段落"，从而保证输出与快照**逐字节相同**（包括现在 `：\n` 与 `: ; ` 两种不一致的分隔符）。
4. 原 `backend/prompts.py` 和 `imagegen.portrait_prompt` 改为垫片。

**验收**：golden 快照不变；`test_portrait_prompt_uses_full_persona` 通过。

### T8 Provider 层：连接复用、去重、整体预算（P2 P3 D3）

**步骤**
1. `infrastructure/llm/http.py`：由 `Runtime` 持有一个长生命周期的 `httpx.AsyncClient`，在 FastAPI `lifespan` 中创建和关闭。
2. `SoCLaaSProvider.__init__(settings, tools, *, client: httpx.AsyncClient | None = None)`：
   - 传入 `client` 时直接复用；
   - 为 `None` 时退化为现在的"每次调用新建客户端"。
   这样单测里 `patch("...httpx.AsyncClient")` 的写法仍然有效。随后在同一个 PR 中，把该测试改为直接注入 fake client，并更新 patch 路径。
3. `PortraitGenerator` 做同样的处理。
4. **D3**：`LocalDemoProvider` 抽出私有方法 `_lead_trait(agent)`，两个公开方法的输出保持逐字不变（有快照保护）。
5. **P3**：`run_service` 在 `settings.run_timeout_seconds` 不为空时，用 `asyncio.timeout()` 包住整轮生成。超时抛 `UpstreamError`，然后走现有的 `failed` 分支。默认值为 `None`，行为不变。

**验收**：模型覆盖测试通过；新增测试断言一次群聊只创建 1 个客户端（注入模式下）。

### T9 API 路由拆分与服务层

**步骤**
1. 把 `api.py` 里的 13 个端点按资源拆到 `api/routers/*`，**处理函数名保持不变**（保证 `operationId` 不变），各 router 挂载顺序与现在一致。
2. 业务规则下沉到 `application/*_service.py`，例如：
   - "Path 与 payload 的 ID 必须一致"
   - "离线 Provider 不支持模型覆盖"
   - "至少保留一个角色"
   - "工具必须已授权"
   Router 只负责参数解析和调用服务。
3. `api/deps.py`：`def get_runtime(request: Request) -> Runtime`，用它替代闭包捕获 runtime，便于测试时覆盖依赖（`app.dependency_overrides`）。
4. `health` 中 `isinstance(runtime.provider, SoCLaaSProvider)` 改为读取 Provider 的 `is_live` 属性，消除 API 层对具体实现类的依赖。
5. `main.py` 精简为：

   ```python
   from .api.app_factory import create_app

   app = create_app()
   ```

   `create_app(runtime=None)` 的签名保持不变。

**验收**：OpenAPI 快照**逐字节不变**；`backend/api.py` 垫片导出 `create_router`。

---

## Phase 3 — 前端分层

### T10 前端 API 客户端与运行时校验（E5）

**步骤**
1. 拆分 `api.ts`：
   - `lib/api/http.ts`：`request()`、`failureMessage()`
   - `lib/api/ndjson.ts`：`readNdjson(stream, onLine)` 纯函数
   - `lib/api/studio-api.ts`：实现 §9.2.3 的 `StudioApi` 接口
2. 在 `contracts/schemas.ts` 定义 zod schema（§9.2.1），所有响应体都经过 `parse`：
   - 开发环境：校验失败直接抛错，尽早暴露前后端契约漂移。
   - 生产环境：用 `safeParse`，失败时 `console.error` 并照常返回原数据，不影响用户。
3. ⚠️ **E5**：
   - `bootstrap()` 改为 `Promise.allSettled`，返回 `{ health, agents, settings }`，每个字段都是 `Result<T>`。
   - `useWorkspace` 对每个成功的结果分别应用；即使角色列表为空，也不再丢弃 `health` 和 `settings`。
   - 新增 `connection: "online" | "offline" | "degraded"` 状态，TopBar 在离线时显示明显横幅（文案新增，现有文案不变）。
4. `app/studio/api.ts` 保留为 barrel：`export { studioApi, apiBase, isAbortError, portraitSource } from ...`，导出名不变。

**验收**：`studio-api.test.ts` 原有 5 个用例原样通过；新增 allSettled 部分失败、schema 漂移两类用例。

### T11 拆分 god-hook `useWorkspace`（#2 P9）

**拆分方案**

| 新 Hook | 状态 | 职责 |
| --- | --- | --- |
| `useAgents(initial)` | `agents`、`selectedId` | 列表增删改、选择；纯内存 |
| `useAgentPersistence(api)` | `saveState`、timers、pending | 防抖写库、flush、离页保存（T16） |
| `usePortraits(api, onUpdated)` | `generating[]`、`errors{}` | 生成队列与错误表 |
| `useStudioSettings(api)` | `groupName` | 防抖＋失焦提交 |
| `useAgentLifecycle(...)` | `creating/deleting/errors` | 创建、删除流程 |
| `useWorkspace()` | — | **组合以上 Hook，返回与现在完全相同的 18 个字段** |

**要点**
- **P9**：`updateSelected` 改为"先计算 `updated`，再 `setAgents`，最后在 updater 外部调用 `persist(updated)`"，保证 updater 是纯函数。
- **E3（前端部分）**：删除失败时不再 `persistAgent(target)`。如果错误是 404，视为已删除，按成功处理；其他错误保留原提示。
- 每个 Hook 都用 `renderHook` 写单测，重点覆盖：防抖合并、卸载时 flush、删除时清理 timer。
- StrictMode 回归：在 `<StrictMode>` 下连续输入 5 个字符，断言只发出 1 次 PUT。

**验收**：`page.tsx` 零改动；组件测试和 SSR 测试全绿。

### T12 通用 UI 与 Hook 原语（D4 D5 D6 D8）

| 原语 | 替换位置 |
| --- | --- |
| `<Dialog labelledBy onClose dismissOnBackdrop>` | `CreateAgentDialog`、`ConfirmDialog`、`ChatDialog`，统一收口 `ref as React.Ref<HTMLElement>` 断言 |
| `useSubmitOnModEnter()` / `<SubmitTextarea>` | `ensemble-panel.tsx:80`、`dialogs.tsx:120` |
| `useAsyncAction<T>()` → `{ run, loading, error, reset }` | `useRunArchive.load/select`、`generatePortrait`（改用键控版本 `useKeyedAsyncAction`） |
| `selectAgent(agents, id)` | `hooks.ts:137/141/212`、`useDirectChat`、`ensemble-panel.tsx:56` |

> ⚠️ `ChatDialog` 目前**不能**点击遮罩关闭，其他两个对话框可以（D4 中提到的不一致）。本 Task 通过 `dismissOnBackdrop={false}` **保持现状**；是否统一行为另开 PR 决定。

### T13 状态容器替代 prop drilling（#3 P7）

**步骤**
1. `state/studio-provider.tsx` 按变化频率拆成**多个 Context**，避免一处更新导致整页重渲染：
   - `WorkspaceContext`（agents、selected、actions）
   - `HealthContext`（health、tools、models）
   - `EnsembleContext`（conversation、running、speaking）
   - `ChatContext`、`ArchiveContext`
   - actions 单独放一个 Context，并用 `useMemo` 保证引用稳定。
2. 组件改为从 Context 读取，props 只保留"组件自身的配置"。`page.tsx` 缩减到约 30 行。
3. `React.memo` 包裹 `AgentRail`、`CastStrip`、`RunHistory` 和对话气泡列表项。
4. 用 React Profiler 验证：在人格编辑框输入时，`EnsemblePanel` 不再重渲染（P7）。

**验收**：SSR 快照不变；Playwright 关键流程不变；在 Profiler 截图中，输入时重渲染的组件数量 ≤ 3。

### T14 拆分 AgentInspector（#4）

- `inspector/agent-inspector.tsx` 只负责 Tab 切换和外壳。
- `identity-tab.tsx`、`mind-tab.tsx`、`tools-tab.tsx`、`json-tab.tsx` 各自持有自己的局部 state（`newTrait`、`newAttribute*`、`copied`）。
- 内联的 `onSubmit` 函数体（`:92-99`、`:134`）提取为具名函数或 `lib/agents.ts` 中的纯函数（如 `addTrait(agent, value)`、`addCustomAttribute(...)`），并补单测。

### T15 拆分单体 CSS（#1）

**步骤**
1. `globals.css` 只保留 `:root` design tokens（颜色、间距、圆角、字号）、`[data-theme="dark"]` 下的 token 覆盖、reset 和 `app-shell` 布局。
2. 每迁移一个组件就开一个 PR，把它的规则移到对应的 `*.module.css`；响应式断点跟着组件走。
3. 暗色模式改为**只覆盖 token**，组件样式里不再出现 `[data-theme="dark"] .xxx`。
4. 迁移期间可用 `:global(.legacy-name)` 过渡，避免一次性改所有类名。
5. 每个 PR 都跑 T0.3 的 Playwright 截图对比，阈值 0.1%。

**验收**：`globals.css` < 200 行；视觉回归零差异；T0.2 之后不再有测试依赖类名字符串。

### T16 可靠的离页保存（E6）

- 在 `useAgentPersistence` 中注册 `pagehide` 和 `visibilitychange`（切到 `hidden` 时）事件，对 pending 的角色执行：

  ```ts
  fetch(url, { method: "PUT", body, headers, keepalive: true })
  ```

  > `navigator.sendBeacon` 只能发 POST，而现有接口是 PUT。改用 `keepalive` 的 fetch 可以保持接口不变。

- 修正 `hooks.ts:118` 的误导性注释，写清楚"effect 清理函数只覆盖组件卸载，离页场景由 `pagehide` 覆盖"。

### T17 图片优化与运行记录缓存（P5 P8）

- `<AgentPortrait>` 去掉 `unoptimized`，按实际渲染宽度传 `sizes`，让 `worker/index.ts` 里已有的 `/_vinext/image` 端点生效。
  - 注意：来自后端 `/api/agent-images/*` 的**跨域**图片需要确认 vinext 的 `remotePatterns` 配置；如果不支持，这类图片继续用 `unoptimized`，只优化 `/agent-images/*` 下的静态资源。
- `useRunArchive` 增加缓存：30 秒内重复切换 Tab 不重新拉取；详情按 `runId` 做 LRU 缓存（最多 20 条）；"刷新"按钮强制重新拉取。

---

## Phase 4 — 构建、安全与收尾

### T18 安全加固（H2 E1）

1. **可选鉴权**：设置了 `COMMAN_API_TOKEN` 时，所有非 GET 请求和 `/api/runs` 的 POST 都必须带 `Authorization: Bearer <token>`，否则返回 401；未设置时行为与现在一致。前端通过 `NEXT_PUBLIC_API_TOKEN` 注入，文档中明确说明它只适用于个人部署场景。
2. **CORS**：默认值不变。启动时如果检测到 `cors_origin_regex` 包含通配主机名，并且 `api_token` 未设置，打一条 `WARNING`。
3. ⚠️ **计算器**：幂运算限制为 `abs(exponent) ≤ 64` 且 `abs(base) ≤ 1e6`；中间结果超过 `10**100` 时抛 `InvalidInputError`；AST 节点数上限 64。另外把同步求值放进带超时的线程池执行，作为兜底。
4. 生图和群聊端点增加简单的速率限制（进程内令牌桶，可配置，默认关闭）。
5. 把 `.vscode/settings.json` 移出版本控制（`git rm --cached`），加入 `.gitignore`，另提供 `.vscode/settings.example.json`（H5）。

### T19 数据增长治理（P6）

- `GET /api/runs/{id}` 新增**可选**参数 `?after_sequence=&limit=`；不带参数时返回全量，与现在一致。
- 新增 `COMMAN_RUN_RETENTION_DAYS`（默认不启用），启动时和每日清理过期的 run 及其事件（依赖外键级联删除）。
- 前端 `conversation` 保留最近 N 条（N 在 `limits.json` 中定义），更早的内容折叠为"查看运行记录"链接。
- `saveTimers` 改为 `Map`，flush 后删除对应的 key。

### T20 构建、依赖与收尾清理（3.4）

| 项 | 动作 |
| --- | --- |
| `next` 幻影依赖 | 在 `package.json` 注释（`//` 字段）和 README 中说明它由 vinext 提供；在 CI 中加一步 `node -e "require.resolve('next/image')"` 冒烟检查；vinext 保持精确版本锁定，并在升级 checklist 中列出 |
| `next-env.d.ts` 依赖 `.next/` | CI 中 build 先于 typecheck（T0.3 已处理）；README 注明本地需先跑一次 `npm run dev` 或 `build` |
| `next.config.ts` | **先验证** vinext 是否读取它（在其中临时加一个无效配置，看构建是否报错）。确认未被读取后再删除，否则保留并加注释 |
| `openai` 未使用 | 从 `requirements.txt` 删除 |
| Python 工程化 | 新增 `pyproject.toml`（ruff、mypy strict、pytest），`requirements.txt` 拆成运行时和开发两份；mypy 先对 `domain/`、`application/` 启用 strict |
| 分层守护 | `import-linter` 配置 §2.2 中的规则；前端用 `eslint-plugin-boundaries` |
| 删除兼容垫片 | 所有调用方迁移完成后，下一个小版本删除 `backend/{config,models,repository,...}.py` 垫片和前端 barrel 中已弃用的导出 |
| 文档 | README 的 Architecture 一节更新为 §2 的结构；新增 `docs/adr/0001-layering.md` |

---

## 9. 规范的 Types / Interfaces 校验定义

### 9.1 后端（Python / Pydantic v2）

#### 9.1.1 领域模型与枚举（`backend/domain/`）

```python
# backend/domain/run.py
from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from ..core.limits import LIMITS


class RunStatus(StrEnum):
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


RunEventType = Literal["status", "message", "tool", "error", "complete"]
TERMINAL_EVENT_TYPES: frozenset[str] = frozenset({"complete", "error"})

AgentId = Annotated[
    str,
    Field(min_length=1, max_length=LIMITS.agent.id_max, pattern=r"^[a-zA-Z0-9_-]+$"),
]


class EnsembleMessage(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    speaker_type: Literal["user", "agent"]
    name: str = Field(min_length=1, max_length=LIMITS.agent.name_max)
    content: str = Field(min_length=1, max_length=LIMITS.run.prompt_max)
    agent_id: str | None = Field(default=None, max_length=LIMITS.agent.id_max)


class RunRequest(BaseModel):
    background: str = Field(min_length=1, max_length=LIMITS.run.background_max)
    prompt: str = Field(
        default="请给出你最重要的判断。", min_length=1, max_length=LIMITS.run.prompt_max
    )
    agent_ids: list[str] = Field(min_length=1, max_length=LIMITS.run.agent_ids_max)
    history: list[EnsembleMessage] = Field(
        default_factory=list, max_length=LIMITS.run.history_accept_max
    )
    model: str | None = Field(default=None, max_length=200)


class RunEvent(BaseModel):
    id: int | None = None
    run_id: str
    sequence: int = Field(ge=1)
    type: RunEventType
    agent_id: str | None = None
    agent_name: str | None = None
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime

    @property
    def is_terminal(self) -> bool:
        return self.type in TERMINAL_EVENT_TYPES


class RunSummary(BaseModel):
    id: str
    background: str
    prompt: str
    provider: str
    model: str
    # 响应 JSON 不变；OpenAPI 中多出 enum 约束，属于契约收紧（T0.1 快照需同步更新并在 PR 中说明）
    status: RunStatus
    created_at: datetime
    completed_at: datetime | None = None
    events: list[RunEvent] = Field(default_factory=list)
```

> `AgentConfig` / `Sliders` / `CustomAttribute` / `StudioSettings` / `ChatMessage` 等模型字段**完全保持现状**，只把数字字面量替换为 `LIMITS.*`，别名配置（`populate_by_name=True`、camelCase alias）不变。

#### 9.1.2 端口接口（`backend/ports/`）

```python
# backend/ports/repositories.py
from typing import Protocol, runtime_checkable

from ..domain.agent import AgentConfig
from ..domain.run import RunEvent, RunStatus, RunSummary
from ..domain.studio import StudioSettings


@runtime_checkable
class AgentRepository(Protocol):
    def list_agents(self) -> list[AgentConfig]: ...
    def get_agent(self, agent_id: str) -> AgentConfig | None: ...
    def save_agent(self, agent: AgentConfig) -> AgentConfig: ...

    def delete_agent(self, agent_id: str) -> bool:
        """Raises ConflictError when it would remove the last agent."""
        ...


@runtime_checkable
class SettingsRepository(Protocol):
    def get_studio_settings(self) -> StudioSettings: ...
    def save_studio_settings(self, settings: StudioSettings) -> StudioSettings: ...


@runtime_checkable
class RunRepository(Protocol):
    def create_run(
        self, run_id: str, background: str, prompt: str, provider: str, model: str
    ) -> None: ...
    def add_event(self, event: RunEvent) -> RunEvent: ...
    def finish_run(self, run_id: str, status: RunStatus | str) -> None: ...
    def list_runs(self, limit: int = 20) -> list[RunSummary]: ...
    def get_run(self, run_id: str) -> RunSummary | None: ...
```

```python
# backend/ports/llm.py
from typing import Protocol, TypedDict

from ..domain.agent import AgentConfig
from ..domain.chat import ChatMessage


class TranscriptLine(TypedDict):
    agent_id: str   # "" 表示用户
    name: str
    content: str


class LLMProvider(Protocol):
    name: str
    model: str

    @property
    def is_live(self) -> bool: ...          # 替代 isinstance(…, SoCLaaSProvider)

    @property
    def supports_model_override(self) -> bool: ...

    async def generate(
        self,
        agent: AgentConfig,
        background: str,
        prompt: str,
        transcript: list[TranscriptLine],
        *,
        model: str | None = None,
    ) -> str: ...

    async def direct_chat(
        self,
        agent: AgentConfig,
        message: str,
        history: list[ChatMessage],
        *,
        model: str | None = None,
    ) -> str: ...

    async def list_models(self) -> list[dict[str, object]]: ...
```

```python
# backend/ports/images.py
from pathlib import Path
from typing import Protocol

from ..domain.agent import AgentConfig


class PortraitGenerator(Protocol):
    name: str

    @property
    def configured(self) -> bool: ...

    async def generate(self, agent: AgentConfig) -> AgentConfig:
        """Raises ServiceUnavailableError on any failure."""
        ...


class ImageStore(Protocol):
    def save(self, stem: str, suffix: str, data: bytes) -> str: ...   # 返回 public URL
    def resolve(self, filename: str) -> Path | None: ...             # 已做路径穿越防护
    def delete_quietly(self, public_url: str) -> None: ...           # OSError 只记日志
```

```python
# backend/ports/tools.py
from typing import Any, Protocol, TypedDict

ToolArguments = dict[str, Any]


class ToolManifest(TypedDict):
    id: str
    label: str
    description: str
    uri: str


class ToolHandler(Protocol):
    def __call__(self, arguments: ToolArguments) -> str: ...


class ToolCatalog(Protocol):
    def manifests(self) -> list[ToolManifest]: ...
    def describe(self, names: list[str]) -> str: ...

    def execute(self, name: str, arguments: ToolArguments) -> str:
        """Raises NotFoundError / InvalidInputError."""
        ...
```

#### 9.1.3 异常层级（`backend/core/errors.py`）

```python
class ComManError(Exception):
    """Base for every error the API layer knows how to translate."""

    status_code: int = 500
    public: bool = False   # False → 响应体只返回通用文案，不暴露 str(exc)


class NotFoundError(ComManError):
    status_code = 404
    public = True


class ConflictError(ComManError):
    status_code = 409
    public = True


class InvalidInputError(ComManError, ValueError):   # 继承 ValueError，旧的 except ValueError 仍能捕获
    status_code = 400
    public = True


class ForbiddenError(ComManError):
    status_code = 403
    public = True


class UnauthorizedError(ComManError):
    status_code = 401
    public = True


class UpstreamError(ComManError, RuntimeError):     # 原 ProviderError 的新基类
    status_code = 502
    public = True


class ServiceUnavailableError(ComManError, RuntimeError):  # 原 ImageGenerationError 的新基类
    status_code = 503
    public = True
```

> 兼容做法：`ProviderError = UpstreamError`、`ImageGenerationError = ServiceUnavailableError` 作为别名保留，现有 `except` 语句和测试 import 不受影响。

#### 9.1.4 NDJSON 流契约

```python
# backend/api/streaming.py
async def ndjson(events: AsyncIterator[RunEvent]) -> AsyncIterator[str]:
    """
    Invariants (enforced by golden tests):
      1. First line is type="status".
      2. Zero or more type="message", sequence strictly increasing by 1.
      3. Exactly one terminal line: type="complete" | "error".
      4. Every line is `json.dumps(event, ensure_ascii=False) + "\\n"`.
    """
```

### 9.2 前端（TypeScript＋zod）

#### 9.2.1 Schema（`app/studio/contracts/schemas.ts`）

```ts
import { z } from "zod";
import limits from "@/shared/limits.json";
import enums from "@/shared/enums.json";

const A = limits.agent;

export const RUN_STATUSES = enums.runStatus as ["running", "completed", "failed", "cancelled"];
export const RUN_EVENT_TYPES = enums.runEventType as ["status", "message", "tool", "error", "complete"];

export const SlidersSchema = z.object({
  autonomy: z.number().int().min(0).max(100),
  empathy: z.number().int().min(0).max(100),
  creativity: z.number().int().min(0).max(100),
  rigor: z.number().int().min(0).max(100),
});

export const CustomAttributeSchema = z.object({
  name: z.string().max(A.attributeNameMax),
  content: z.string().max(A.attributeContentMax),
});

export const AgentSchema = z.object({
  id: z.string().min(1).max(A.idMax).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1).max(A.nameMax),
  englishName: z.string().min(1).max(A.nameMax),
  role: z.string().min(1).max(A.roleMax),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  initials: z.string().min(1).max(A.initialsMax),
  quote: z.string().max(A.quoteMax),
  outfit: z.string().max(A.outfitMax),
  worldview: z.string().max(A.worldviewMax),
  traits: z.array(z.string()).max(A.traitsMax),
  sliders: SlidersSchema,
  tools: z.array(z.string()).max(A.toolsMax),
  customAttributes: z.array(CustomAttributeSchema).max(A.customAttributesMax),
  portraitUrl: z.string().max(A.portraitUrlMax).nullish(),
  portraitPrompt: z.string().max(A.portraitPromptMax).nullish(),
});

export const ToolManifestSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  uri: z.string(),
});

export const HealthSchema = z.object({
  status: z.literal("ok"),
  provider: z.string(),
  live_provider_configured: z.boolean(),
  model: z.string(),
  database: z.string(),
  tools: z.array(ToolManifestSchema),
  image_provider: z.string(),
  image_generation_configured: z.boolean(),
});

export const StudioSettingsSchema = z.object({
  groupName: z.string().min(1).max(A.nameMax),
});

export const ModelOptionSchema = z.object({
  id: z.string(),
  owned_by: z.string().optional(),
  description: z.string().optional(),
}).passthrough();

export const ModelListSchema = z.object({
  provider: z.string(),
  data: z.array(ModelOptionSchema),
});

const RunEventBase = z.object({
  id: z.number().int().nullish(),
  run_id: z.string().optional(),
  sequence: z.number().int().optional(),
  agent_id: z.string().nullish(),
  agent_name: z.string().nullish(),
  content: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  created_at: z.string().optional(),
});

/** 可辨识联合：message 事件一定带 agent 信息 */
export const RunEventSchema = z.discriminatedUnion("type", [
  RunEventBase.extend({ type: z.literal("status") }),
  RunEventBase.extend({ type: z.literal("message"), agent_id: z.string(), agent_name: z.string() }),
  RunEventBase.extend({ type: z.literal("tool") }),
  RunEventBase.extend({ type: z.literal("error") }),
  RunEventBase.extend({ type: z.literal("complete") }),
]);

export const RunSummarySchema = z.object({
  id: z.string(),
  background: z.string(),
  prompt: z.string(),
  provider: z.string(),
  model: z.string(),
  status: z.enum(RUN_STATUSES),
  created_at: z.string(),
  completed_at: z.string().nullish(),
  events: z.array(RunEventSchema),
});

export const DirectChatResponseSchema = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  reply: z.string(),
});

export const ApiErrorSchema = z.object({ detail: z.string() });
```

> 注意 `RunEventSchema` 中 `message` 事件要求 `agent_id` 非空。这与后端 `orchestrator.py` 的实际行为一致；如果后续出现不带 agent 的 message，dev 模式会直接暴露出来。

#### 9.2.2 类型导出（`app/studio/contracts/index.ts`）

```ts
import type { z } from "zod";
import type * as S from "./schemas";

export type Sliders         = z.infer<typeof S.SlidersSchema>;
export type CustomAttribute = z.infer<typeof S.CustomAttributeSchema>;
export type Agent           = z.infer<typeof S.AgentSchema>;
export type ToolManifest    = z.infer<typeof S.ToolManifestSchema>;
export type Health          = z.infer<typeof S.HealthSchema>;
export type StudioSettings  = z.infer<typeof S.StudioSettingsSchema>;
export type ModelOption     = z.infer<typeof S.ModelOptionSchema>;
export type RunEvent        = z.infer<typeof S.RunEventSchema>;
export type RunSummary      = z.infer<typeof S.RunSummarySchema>;
export type RunStatus       = RunSummary["status"];
export type RunEventType    = RunEvent["type"];

// —— 纯 UI 类型（无运行时校验需求）——
export type StudioView    = "studio" | "runs";
export type InspectorTab  = "identity" | "mind" | "tools" | "json";
export type SaveState     = "idle" | "saving" | "saved" | "error";
export type Theme         = "light" | "dark";
export type Connection    = "online" | "offline" | "degraded";

export type ChatMessage   = { role: "user" | "assistant"; content: string };

export type EnsembleLine  = {
  speaker_type: "user" | "agent" | "system";
  name: string;
  content: string;
  agent_id?: string;
};

export type NewAgentDraft = Pick<Agent, "name" | "role" | "englishName" | "initials" | "color">;
export type RunOptions    = { model?: string; signal?: AbortSignal };

/** 结果类型：替代散落的 try/catch + setError 样板 */
export type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };
```

`app/studio/types.ts` 改为 `export type * from "./contracts";`，现有 import 路径不受影响。

#### 9.2.3 API 客户端接口（`app/studio/lib/api/studio-api.ts`）

```ts
export interface BootstrapResult {
  health: Result<Health>;
  agents: Result<Agent[]>;
  settings: Result<StudioSettings>;
}

export interface StudioApi {
  bootstrap(): Promise<BootstrapResult>;

  updateSettings(settings: StudioSettings): Promise<StudioSettings>;

  createAgent(agent: Agent): Promise<Agent>;
  updateAgent(agent: Agent, init?: { keepalive?: boolean }): Promise<Agent>;
  deleteAgent(agentId: string): Promise<void>;
  generatePortrait(agentId: string): Promise<Agent>;

  listModels(): Promise<{ provider: string; data: ModelOption[] }>;

  listRuns(limit?: number): Promise<RunSummary[]>;
  getRun(runId: string): Promise<RunSummary>;

  chat(
    agentId: string,
    message: string,
    history: ChatMessage[],
    options?: RunOptions,
  ): Promise<{ reply: string }>;

  /** Resolves only after a terminal event; rejects on a truncated stream. */
  runEnsemble(
    background: string,
    prompt: string,
    agentIds: string[],
    history: EnsembleLine[],
    onEvent: (event: RunEvent) => void,
    options?: RunOptions,
  ): Promise<void>;
}
```

> ⚠️ `bootstrap()` 的返回形状从元组 `[health, agents, settings]` 变为对象，这是**模块内部 API** 的变化。唯一调用方 `useWorkspace` 会在同一个 PR（T10）中同步修改，不影响任何 HTTP 契约。

#### 9.2.4 校验辅助函数

```ts
// app/studio/lib/api/http.ts
import type { z } from "zod";

const STRICT = process.env.NODE_ENV !== "production";

export function parseOrWarn<S extends z.ZodTypeAny>(
  schema: S,
  data: unknown,
  where: string,
): z.infer<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  if (STRICT) {
    throw new Error(`Contract drift at ${where}: ${result.error.message}`);
  }
  console.error(`[contract] ${where}`, result.error.issues);
  return data as z.infer<S>;   // 生产环境降级：不因字段漂移让页面崩溃
}
```

### 9.3 前后端契约同步机制

1. **单一来源**：`shared/limits.json`、`shared/enums.json`、`shared/seed-agents.json`。
2. **快照**：`shared/openapi.snapshot.json`（T0.1）。
3. **类型漂移检测**（CI 中的 `contract` job）：
   - 用 `openapi-typescript` 从快照生成 `tests/contract/openapi.d.ts`；
   - 写一个仅类型层面的测试 `tests/contract/types.test-d.ts`，断言 `z.infer<typeof AgentSchema>` 与生成的 `components["schemas"]["AgentConfig"]`（按别名）**双向可赋值**。任何一侧改了字段，`tsc` 都会失败。

---

## 10. 每个 Task 的完成标准（DoD）与 PR 模板

### 10.1 DoD 清单

- [ ] 开工前补齐锁定现有行为的测试，并确认在**旧代码**上是绿的。
- [ ] `npm run verify` 与 `npm run backend:test` 全绿。
- [ ] `shared/openapi.snapshot.json` 无差异；如有差异，只能是 PR 中列出的、预期内的约束收紧。
- [ ] NDJSON 黄金测试无差异。
- [ ] 测试文件只改了 import / patch 路径（T0.2 除外）。
- [ ] 旧模块保留 re-export 垫片，并带 `DeprecationWarning`。
- [ ] 有行为修正时，标题带 `[behavior-fix]`，并写进 CHANGELOG。
- [ ] 新增配置项已同步到 `.env.example`（附默认值说明）和 README。
- [ ] 回滚方式为单个 `git revert`，并且不需要数据库回滚（迁移只做加法）。

### 10.2 PR 模板

```markdown
## Task
T? — <标题>（解决：H?/E?/P?/D?/#?）

## 改动
- …

## 不变量证明
- OpenAPI 快照：无差异 / 差异说明：…
- 黄金测试：无差异
- 测试改动：仅路径（列出文件）

## 行为修正（如有）
- [behavior-fix] 旧行为 → 新行为，影响面：…

## 回滚
git revert <sha>；无需数据迁移回滚
```

---

### 建议的里程碑

| 里程碑 | 包含 Task | 交付价值 |
| --- | --- | --- |
| **M1 可部署** | T0.x、T1、T2、T4、T18 的鉴权部分 | 前端可以部署到 Worker；不再出现 500 与信息泄露；CI 就绪 |
| **M2 可扩展后端** | T3、T5–T9 | 分层清晰；SQLite 并发安全；HTTP 连接复用 |
| **M3 可维护前端** | T10–T17 | 去掉 god-hook 与 prop drilling；有运行时契约校验；CSS 按组件作用域拆分 |
| **M4 生产收尾** | T19、T20 | 数据有保留策略；依赖干净；分层规则由工具强制 |
