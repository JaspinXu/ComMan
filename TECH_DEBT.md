# ComMan 技术债诊断报告

> 当前状态（2026-09-16）：T0.1–T20 的可落地工作已实现，完成情况、验证证据和草案修正统一见 [重构执行记录](docs/REFACTOR_EXECUTION.md)。下文保留原始分析/计划，不代表仍全部待办。

> 诊断范围：仓库 `G:\comman_agents` 全量 git 跟踪源码（提交 `a07c6b5`），约 5,254 行。
> 本次诊断**未修改任何代码**，所有结论均带 `文件:行号` 可追溯。

---

## 0. 总体结论（先说好消息）

这不是一个典型的"Vibe-coding 烂摊子"。在写报告前我实际跑了静态检查：

| 检查项 | 命令 | 结果 |
| --- | --- | --- |
| ESLint | `npm run lint` | **0 error / 0 warning** |
| TypeScript | `tsc --noEmit` | **通过** |
| 后端测试 | `backend/tests/test_backend.py` | 20 个用例，覆盖持久化、取消、模型覆盖、工具权限 |

代码风格统一、命名克制、注释解释"为什么"而不是"是什么"（如 `app/studio/hooks.ts:33-36` 解释为何用跳转而非平滑滚动），分层（`config / models / repository / providers / orchestrator / api`）是清晰的。

真正的债集中在四处：**① 前端调用地址写死导致无法部署、② 单体 CSS 与 god-hook、③ 三份人格数据/提示词的硬拷贝、④ 若干会直接打成 500 的错误处理缺口**。

---

## 1. 【业务逻辑地图】

### 1.1 核心功能模块

| 模块 | 位置 | 职责 |
| --- | --- | --- |
| **人物配置（Agent Studio）** | `app/studio/components/agent-inspector.tsx`、`agent-rail.tsx`、`agent-gallery.tsx` | 四个 Tab（身份 / 内心 / 能力 / JSON）编辑人格：角色、服装、世界观、4 维人格滑杆、特质、自定义特征、工具授权 |
| **群体编排（Ensemble）** | `backend/orchestrator.py`、`app/studio/components/ensemble-panel.tsx` | 一个共同背景 + 一个问题，N 个 Agent **串行**依次作答，后答者能读到前答者发言 |
| **一对一对话（Direct Chat）** | `backend/api.py:95`、`app/studio/components/dialogs.tsx:84` | 与单个角色的会话，**仅存在于内存**，不落库 |
| **模型提供方（Provider）** | `backend/providers.py` | `SoCLaaSProvider`（OpenAI 兼容 Chat Completions）/ `LocalDemoProvider`（离线规则引擎）双实现，按有无 API Key 自动切换 |
| **工具边界（Tool Registry）** | `backend/tools.py` | `current_time` / `calculator` / `memory` 三个本地工具，执行前在 API 层校验该 Agent 是否被授权 |
| **形象生成（Portrait）** | `backend/imagegen.py` | 把完整人格拼成英文 prompt 调用 images/generations，落盘到 `data/agent_images/` |
| **运行档案（Run Archive）** | `backend/repository.py`、`app/studio/components/run-history.tsx` | 每次群聊的背景/问题/模型/逐条发言写入 SQLite，可回看筛选 |
| **持久化** | `backend/repository.py` | SQLite，5 张表：`agents` / `agent_tombstones` / `studio_settings` / `runs` / `run_events` |

### 1.2 数据流向

**（A）启动与配置流**

```
.env / 环境变量
   └─> Settings.from_env()            backend/config.py:37
         └─> build_runtime()          backend/runtime.py:23
               ├─> Repository ── initialize() 建表+迁移+播种  repository.py:40
               ├─> ToolRegistry（3 个内置工具）
               ├─> build_provider() ── 有 Key → SoCLaaS，无 Key → LocalDemo  providers.py:141
               └─> PortraitGenerator
                     └─> create_app() ── FastAPI + CORS + Router   main.py:12

浏览器首屏：
  seedAgents（前端硬编码副本）先渲染        app/studio/defaults.ts:5
     └─> studioApi.bootstrap() 并发拉三个接口  app/studio/api.ts:27
           GET /api/health + /api/agents + /api/settings
              └─> 成功则整体替换本地 seed     hooks.ts:97-105
              └─> 失败则静默吞掉，继续显示 seed（页面看起来"正常"但其实离线）
```

**（B）编辑保存流（乐观更新 + 防抖写库）**

```
输入框 onChange
  └─> onUpdate(patch)                  agent-inspector.tsx:75
        └─> updateSelected()           hooks.ts:139
              ├─> setAgents(...)  立即更新 UI
              └─> persistAgent()  450ms 防抖  hooks.ts:130
                    └─> flushAgent() → PUT /api/agents/{id}
                          └─> Repository.save_agent() → SQLite UPSERT
                                └─> saveState: saving → saved / error（顶栏提示）
```

**（C）群聊运行流（NDJSON 流式）**

```
用户提交 <form>
  └─> useEnsemble.ask()                hooks.ts:285
        └─> POST /api/runs  {background, prompt, agent_ids, history(-60), model}
              └─> Orchestrator.run()   orchestrator.py:18
                    1. 逐个 get_agent 校验，不存在 → ValueError
                    2. create_run(status='running')
                    3. yield status 事件
                    4. for agent in agents:               ← 串行，非并发
                         provider.generate(agent, background, prompt, transcript)
                           └─> system_prompt() 拼人格   prompts.py:16
                           └─> httpx POST /chat/completions
                         transcript.append(本轮发言)     ← 后答者看得到前答者
                         yield message 事件
                    5. finish_run('completed') + yield complete
                    异常 → finish_run('failed') + yield error
                    提前断流 → finally finish_run('cancelled')
              ↑ 每个事件都先 add_event() 落库，再作为一行 JSON 推给前端
        └─> 前端逐行解析                api.ts:71-88
              message → 追加气泡；error → 追加系统行
              流结束但没收到终结事件 → 抛"连接提前结束"  api.ts:89
```

**（D）回看流**

```
切到"运行记录" Tab → useStudioView.changeView  hooks.ts:397
  └─> GET /api/runs?limit=100 → 列表
  └─> GET /api/runs/{id}      → 该次运行的全部 run_events
        └─> 按 type 过滤出 message/error/tool 渲染
```

**关键边界**：前端是唯一的"编排客户端"，后端 `/api/runs` 是唯一的写入口；一对一对话完全不落库，这是一个有意但**未在 UI 中说明**的不对称设计（`agent-inspector.tsx` 里宣称"运行与发言持久化到 SQLite"，见 `agent-gallery.tsx:38`，容易让用户误以为 1v1 也被记录）。

---

## 2. 【重灾区识别】

按"耦合度 × 体积 × 改动风险"排序：

### 🔴 #1 `app/globals.css` — 1,536 行单体样式表（占全仓 29%）

- 120 个顶层类选择器，**零 CSS Module / 零作用域**，8 个组件全部靠字符串类名与它隐式耦合。
- 类名即契约：`cast-card` / `turn` / `sheet-body` / `attribute-row` 等在 TSX 里是裸字符串，改名没有任何编译期保护。
- 深色模式靠 `[data-theme="dark"]` 前缀重复覆盖（`:62`、`:272-273`）。
- 三段响应式断点集中在文件末尾 `:1484 / :1488 / :1499`，与各自组件的样式相隔上千行。
- 好消息：脚本比对显示**没有死类名**，所以它是"大"而不是"烂"。但任何视觉改动都必须在 1500 行里全文搜索。

### 🔴 #2 `app/studio/hooks.ts` — 404 行 / 8 个 hook，其中 `useWorkspace` 是 god-hook

- `useWorkspace`（`:79-243`）单个 hook 内有 **10 个 `useState` + 3 个 `useRef`，对外返回 18 个字段**，同时负责：角色列表、健康状态、团队名、选中项、保存状态机、头像生成队列、头像错误表、删除流程、创建流程。
- 这 9 件事没有任何一件依赖另一件的内部状态，但它们被强行绑在一起 —— 任何一个 `setState` 都会让所有消费者重渲染。
- 它还混入了三种不同的持久化策略：立即写（创建/删除）、450ms 防抖写（角色编辑，`:130`）、防抖 + blur 提交（团队名，`:148/:158`）。
- 建议拆分方向：`useAgents` / `useAgentPersistence`（防抖层）/ `usePortraits` / `useStudioSettings`。

### 🟠 #3 `app/page.tsx` — 属性钻取（prop drilling）中心

154 行里组合了 6 个 hook，然后向 6 个子组件手工透传 **约 52 个 props**（`EnsemblePanel` 15 个、`CastStrip` 11 个、`AgentInspector` 11 个）。新增任何一个字段都要改 3 处（hook 返回、page 传递、组件 Props 类型）。这是典型的"没有 Context / 没有状态容器"导致的机械成本。

### 🟠 #4 `app/studio/components/agent-inspector.tsx` — 179 行、4 个 Tab 塞在一个组件

- 4 个 Tab（`identity` / `mind` / `tools` / `json`）的 JSX 全部内联在同一个 return 里（`:71`、`:125`、`:141`、`:161`）。
- 5 个局部 `useState`（tab / newTrait / newAttributeName / newAttributeContent / copied）分属不同 Tab，但都活在顶层。
- 表单提交逻辑直接内联在 JSX 属性里（`:92-99` 是一个写在 `onSubmit=` 里的 6 行函数体，`:134` 同理）。

### 🟠 #5 `backend/repository.py` — 210 行承担 4 种职责

Schema DDL（`:42-69`）+ 在线迁移（`:70-72`、`:160-171`）+ 数据播种与回填（`:79-101`）+ 三个业务域（agents / settings / runs）的 CRUD，全在一个类里。

其中 `create_run`（`:158`）**每次插入运行记录前都要 `PRAGMA table_info(runs)` 探测一次老列 `scene_id`** —— 把一次性的 schema 判断放进了热路径。

### 🟡 #6 `tests/rendered-html.test.mjs` — 极度脆弱的"源码字符串断言"测试

`:36-93` 这个用例不是在测行为，而是用 **40+ 条正则直接匹配源码文本和中文 UI 文案**：

```js
assert.match(source, /新人物暂用默认形象/);
assert.match(source, /<span>性格<\/span>/);
assert.doesNotMatch(source, /<span>代表性表达<\/span>/);
assert.doesNotMatch(source, /seedScenes|scene-flow|需求探索|方案设计/);
```

后果：**改一个文案、改一个标签名、删一个已废弃的类名，测试就红**；而真正的行为回归（比如本报告 §4 列的那些 500）它一条都拦不住。这些 `doesNotMatch` 断言本质是"防止已删除的旧功能复活"的历史包袱，随着时间只会越积越多。

---

## 3. 【隐患排查】

### 3.1 隐式硬编码

#### 🔴 H1 — 前端 API 地址写死 `http://<hostname>:8000`，部署即失效

```ts
// app/studio/api.ts:3-6
export function apiBase(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:8000";
  return `http://${window.location.hostname}:8000`;
}
```

而 README「Architecture」明确写着 **"Frontend hosting entry: Cloudflare Worker; the Python API runs separately"**，仓库里也确实有 `worker/index.ts` + `wrangler` 依赖。一旦把前端部署到 Worker（HTTPS）：

1. 所有请求变成从 `https://...` 页面发往 `http://...:8000` → **浏览器按混合内容直接拦截**；
2. 就算放行，`window.location.hostname` 指向的是 Worker 域名，那里根本没有 8000 端口的 Python 服务。

**这不是"以后再优化"，而是当前架构下前端无法脱离 localhost 运行。** 没有任何 `NEXT_PUBLIC_API_BASE` 之类的环境变量出口。

同一个硬编码还散落在另外两处：
- `app/studio/components/top-bar.tsx:44` — `href="http://127.0.0.1:8000/docs"`，部署后是一个死链接；
- `app/studio/components/agent-inspector.tsx:175` — 文案 `Python :8000` 写死。

#### 🟠 H2 — 后端无任何鉴权 + CORS 放行任意主机的 :3000

```py
# backend/main.py:22-27
allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
allow_origin_regex=r"http://[A-Za-z0-9._\-]+:3000",
```

这条正则会放行**任意主机名**的 3000 端口（如 `http://evil.example.com:3000`）。同时全部 API 都是无认证的。组合起来：用户浏览器里任何一个跑在 :3000 的页面，都可以读写他的全部人格配置、删除角色、并**驱动他的 SoC LaaS API Key 产生真实模型调用与生图开销**。`allow_credentials=False` 限制了 Cookie 滥用，但本项目本来也不用 Cookie，所以没有实际缓解作用。

#### 🟠 H3 — 机构专属 URL / 模型名写死在默认值里

```py
# backend/config.py:39-41, 64
os.getenv("SOCLAAS_BASE_URL", "https://soclaas-api.comp.nus.edu.sg/v1")
os.getenv("SOCLAAS_MODEL", "qwen3.6:35b")
```

新加坡国立大学内网的 SoC LaaS 地址与一个具体的 Qwen 版本号成了**代码内默认值**。任何人 clone 下来不改环境变量，默认就是往一个访问不到的机构端点发请求。这类"组织特定配置"应该只存在于 `.env.example`（那里其实已经有了，`.env.example:3-4`，属于重复定义）。

#### 🟠 H4 — 新建角色继承了另一个角色的头像

```py
# backend/api.py:15
DEFAULT_AGENT_PORTRAIT_URL = "/agent-images/linxi.webp"
```

创建任何新人物，都会默认套上"林溪"的照片。UI 文案（`agent-inspector.tsx:107`）称之为"新人物暂用默认形象"，但实际用的是一张**具体角色的肖像**，不是中性占位图。

#### 🟡 H5 — `.vscode/settings.json` 提交了带用户名的本机绝对路径

```json
"python.defaultInterpreterPath": "C:\\Users\\19826\\anaconda3\\envs\\pytorch_env\\python.exe"
```

泄露了开发者本机用户名，且对任何其他协作者都是错误配置。这个文件不应被跟踪。

#### 🟡 H6 — 散落的魔法数字（同一语义在 3~4 处各写一遍）

| 语义 | 出现位置 |
| --- | --- |
| 群聊历史截断 | 前端 `api.ts:64` `slice(-60)`、模型 `models.py:58` `max_length=120`、编排 `orchestrator.py:47` `[-60:]`、Provider `providers.py:90` `[-30:]` — **四个不一致的数** |
| 1v1 历史截断 | 前端 `api.ts:50` `slice(-20)`、`models.py:104` `max_length=30`、`providers.py:97` `[-20:]` |
| 自定义特征上限 64 | `models.py:36` 与 `agent-inspector.tsx:96/102` 各写一遍，UI 里 `{attributes.length}/64` 还硬编码在文案中（`:85`） |
| 字段长度 80/120/4 | `models.py:25-29` 与 `dialogs.tsx:26-30` 的 `maxLength` 各写一遍 |
| 输出 token 上限 600/700 | `providers.py:36-37` |
| 图片尺寸 / 质量 | `imagegen.py:112-113` `"1024x1536"`、`"medium"` |
| 生图超时下限 180s | `imagegen.py:119` |
| 图片渲染尺寸 1024×1280 | `agent-inspector.tsx:73`、`agent-gallery.tsx:52` |

**无硬编码 API Key** —— 这点做得是对的：`.env.example` 全空，`.gitignore:38-39` 正确排除 `.env*`，全量 git 历史扫描未发现密钥泄露。

---

### 3.2 缺失的错误处理

#### 🔴 E1 — 计算器工具：`SyntaxError` 直接打成 500，且存在幂运算 CPU 炸弹

```py
# backend/tools.py:68
return str(evaluate(ast.parse(expression, mode="eval")))
```

```py
# backend/api.py:126-129  ← 只捕获这三类
except KeyError ...        # 404
except (ValueError, ArithmeticError) ...   # 400
```

已实测确认：`SyntaxError` **既不是 `ValueError` 也不是 `ArithmeticError`**。所以 `POST /api/tools/calculator/execute` 传 `{"expression": "1+"}` 会得到一个**未捕获异常 → 500 Internal Server Error + 堆栈**，而不是本应的 400。

更严重的是 `ast.Pow` 被无条件放进白名单（`tools.py:53`）：表达式 `9**9**9` 会先算出 `9**9 = 387420489`，再去算一个 3.8 亿位的整数幂 —— 这个同步端点跑在 FastAPI 的线程池里，会**永久占死一个 worker 线程**并吃光内存。200 字符的长度上限（`:48`）完全拦不住它。

#### 🟠 E2 — 生图流程有两条异常逃逸路径

```py
# backend/imagegen.py:130-137
if item.get("b64_json"):
    image_bytes = base64.b64decode(item["b64_json"])     # ← binascii.Error 逃逸
elif item.get("url"):
    image_response = await client.get(item["url"])
    image_response.raise_for_status()                     # ← httpx.HTTPStatusError 逃逸
```

而调用方只捕获 `ImageGenerationError`：

```py
# backend/api.py:83-84
except ImageGenerationError as exc:
    raise HTTPException(status_code=503, ...)
```

供应商返回损坏的 base64、或返回一个 404 的图片 URL，都会变成 **500 而不是 503**，前端的 `portraitErrors` 也就拿不到有意义的提示。同理 `:143` 的 `image_path.write_bytes()` 遇到磁盘满 / 权限问题也会逃逸。

#### 🟠 E3 — 删除角色时清理文件失败会导致"半完成"的 500

```py
# backend/api.py:70-74
if agent.portrait_url and agent.portrait_url.startswith("/api/agent-images/"):
    image_path = runtime.settings.agent_image_path / Path(agent.portrait_url).name
    if image_path.is_file():
        image_path.unlink()          # ← Windows 上文件被占用即 PermissionError
```

此时数据库里的角色**已经删掉了**，但接口返回 500。前端 `deleteSelectedAgent`（`hooks.ts:227-230`）走 catch 分支，显示"删除失败"并**把这个已经不存在的角色重新 `persistAgent` 写回去** —— 状态直接与后端不一致。`unlink()` 应该包一层 `try/except OSError` 且放在 `Response` 之后做尽力清理。

#### 🟠 E4 — 广义 `except Exception` 把内部错误原样吐给客户端

```py
# backend/api.py:104-105  (direct_chat)
except Exception as exc:
    raise HTTPException(status_code=502, detail=str(exc)) from exc
# backend/api.py:113-114  (list_models) 同样模式
```

任何内部异常（含 `sqlite3` 错误、编程错误）都被统一贴上 502，`str(exc)` 直接进响应体。既掩盖了真实故障类型（无法区分"上游挂了"和"我们代码有 bug"），又可能把内部路径/结构信息带给调用方。

#### 🟡 E5 — 前端"离线"与"后端错误"被静默合并

```ts
// app/studio/hooks.ts:103
.catch(() => { /* Seed data remains visible while the backend is offline. */ });
```

`bootstrap()` 是 `Promise.all` 三个请求（`api.ts:27`），**任意一个失败就整体失败**，然后被静默吞掉。用户看到的是三个 seed 角色照常显示，只有顶栏那个不起眼的 `provider-pill` 变成 `offline`。用户可能编辑半天，以为在保存，其实所有 PUT 都在失败（`saveState` 会变 `error`，但那是个小灰字）。

同一行还有第二个问题：`if (!active || agentData.length === 0) return;` —— 如果后端返回**空的角色列表**，`health` 和 `settings` 也会一并被丢弃，UI 永远停留在"等待后端"。

#### 🟡 E6 — 卸载时的"保存兜底"实际上不会在关标签页时触发

```ts
// app/studio/hooks.ts:118-128
// Unsaved edits would be lost if the tab closed mid-debounce, so send them now.
return () => { ... pending.forEach((agent) => { void studioApi.updateAgent(agent).catch(() => {}); }); };
```

注释声称覆盖"标签页关闭"，但 **React 的 effect cleanup 在浏览器关闭标签页/刷新时并不保证执行**。真正要兜住这个场景需要 `beforeunload` + `navigator.sendBeacon`。目前这段代码只在组件卸载（本应用是单页，几乎不发生）时有效 —— 注释与行为不符，是一个会误导后来者的"假安全网"。

#### 🟡 E7 — 流式响应里的异常会变成"200 + 截断"

```py
# backend/api.py:134-139
async def stream():
    try:
        async for event in runtime.orchestrator.run(request):
            ...
    except ValueError as exc:     # ← 只捕获 ValueError
        yield json.dumps({"type": "error", ...})
```

`StreamingResponse` 的响应头在生成器产出第一块之前就已发出，因此生成器内部的任何非 `ValueError` 异常（如 `create_run` 的 `sqlite3.OperationalError`）都无法再改状态码 —— 客户端收到的是**一个 200 的半截流**。前端靠 `terminalEventReceived` 兜底报"连接提前结束"（`api.ts:89`），算是补上了，但服务端日志里这会是一条未处理异常。

---

### 3.3 内存泄漏与性能瓶颈

#### 🔴 P1 — SQLite：每次调用新建连接，且没有 `busy_timeout`

```py
# backend/repository.py:26-38
@contextmanager
def connect(self):
    connection = sqlite3.connect(self.path, check_same_thread=False)
    connection.execute("PRAGMA journal_mode=WAL")
    connection.execute("PRAGMA foreign_keys=ON")
```

每一次 `get_agent` / `add_event` / `list_runs` 都要：开连接 → 执行 2 条 PRAGMA → 用完关闭。一次 3 人群聊的最小开销就是 **1(create_run) + 3(get_agent) + 5(add_event) + 1(finish_run) = 10 次建连**。

更关键的是**没有设置 `PRAGMA busy_timeout`**：写方法用 `self._lock`（RLock）串行化，但**所有读方法（`list_agents` `get_agent` `list_runs` `get_run`）都没有加锁**。同时 `add_event` 通过 `asyncio.to_thread`（`orchestrator.py:40`）跑在独立线程，而同步端点跑在 FastAPI 线程池 —— 多线程并发写时会立即抛 `database is locked` 而不是等待重试。WAL 缓解了读写冲突，但缓解不了写写冲突。

#### 🟠 P2 — HTTP 客户端零连接复用

```py
# backend/providers.py:67  每次补全都新建
async with httpx.AsyncClient(timeout=...) as client:
# backend/providers.py:51  list_models 同样
# backend/imagegen.py:120   同样
```

每次模型调用都要重新做 TCP 握手 + TLS 协商。群聊 N 个 Agent 就是 N 次完整握手。应该在 `Runtime` 里持有一个长生命周期的 `AsyncClient`。

#### 🟠 P3 — 群聊是纯串行，且没有整体超时

```py
# backend/orchestrator.py:51-52
for order, agent in enumerate(agents, start=1):
    content = await self.provider.generate(...)
```

单次超时 90s（`config.py:65`），`RunRequest.agent_ids` 上限 12 个（`models.py:57`）→ **最坏情况一次群聊可以挂 18 分钟**，期间前端只显示"XX 正在组织回应…"。设计上后答者需要前答者的内容，所以完全并行不可行，但至少应有一个整体预算（如 `asyncio.timeout`）。

#### 🟠 P4 — 编排器把同步阻塞调用混进了 async 生成器

```py
# orchestrator.py:21   self.repository.get_agent(agent_id)     ← 同步，阻塞事件循环
# orchestrator.py:30   self.repository.create_run(...)         ← 同步，阻塞
# orchestrator.py:59   self.repository.finish_run(...)         ← 同步，阻塞
# orchestrator.py:40   await asyncio.to_thread(add_event)      ← 只有这一个做对了
```

同一个文件里对同一个 Repository，一个方法走了线程池、另外三个直接在事件循环里做磁盘 I/O。要么全部 `to_thread`，要么全部同步 —— 现在是最坏的"看起来做了异步处理"。

#### 🟠 P5 — 缩略图加载全分辨率原图

```tsx
// app/studio/components/agent-gallery.tsx:52
<Image src={portrait} alt={...} width={1024} height={1280} unoptimized />
```

角色卡片在版面里只有一两百像素宽，却以 `unoptimized` 加载 1024×1280 的原图。`agent-inspector.tsx:73` 同样。项目**明明已经在 `worker/index.ts:31-39` 实现了 `/_vinext/image` 图片优化端点**，却被 `unoptimized` 绕过了 —— 已建好的优化基础设施完全没用上。

#### 🟡 P6 — 无界增长的数据

| 对象 | 位置 | 说明 |
| --- | --- | --- |
| `run_events` 表 | `repository.py:59` | 每条发言一行，永不清理，无归档/保留策略 |
| `get_run` 的返回 | `repository.py:195` | 一次性加载某次运行的**全部**事件，无分页 |
| `conversation` 状态 | `hooks.ts:269` | 会话期内只增不减；`clear()` 只在非运行态可用 |
| `saveTimers.current` | `hooks.ts:91` | 按 agent id 累积 key，仅在删除角色时清理单个 key |

单机 demo 规模下都还不致命，但都属于"没有上界"的设计。

#### 🟡 P7 — 无任何渲染记忆化，编辑时整页重渲

全仓 **0 个 `React.memo`**，`useMemo`/`useCallback` 只用在 hook 内部。人格编辑框每敲一个字符 → `updateSelected` → `setAgents` → `page.tsx` 整棵树（含 3 张肖像卡、完整对话记录、检查器四个 Tab）重新 render。

#### 🟡 P8 — 切换 Tab 必然重新拉取 100 条运行记录

```ts
// app/studio/hooks.ts:397-400
const changeView = useCallback((view) => {
  setActiveView(view);
  if (view === "runs") loadRuns();     // ← 每次进入都重拉，无缓存/无节流
}, [loadRuns]);
```

`loadRuns` 会 `GET /api/runs?limit=100`（`api.ts:44`）**再加一次** `GET /api/runs/{第一条}` 的全量事件。来回切两次 Tab 就是 4 次往返。

#### 🟡 P9 — React 状态更新函数里有副作用

```ts
// app/studio/hooks.ts:140-145
setAgents((current) => {
  const updated = { ...target, ...patch };
  persistAgent(updated);          // ← 在 updater 内部触发定时器与 setState
  return current.map(...);
});
```

React 不保证 updater 只被调用一次（StrictMode 双调用、并发渲染重放）。这里会导致重复排定防抖任务、重复 `setSaveState`。目前因为是防抖所以后果只是"多发一次 PUT"，但这是一个会在 React 19 并发特性下放大的纯度违规。

---

### 3.4 构建与依赖的隐患

| 问题 | 证据 |
| --- | --- |
| **`next` 是幻影依赖** | `layout.tsx:1`、`agent-inspector.tsx:2`、`dialogs.tsx:2`、`agent-gallery.tsx:2` 都 `import ... from "next"` / `"next/image"`，但 `package.json` **没有 `next` 依赖**，`node_modules/next` 也不存在。全靠 `vinext@1.0.0-beta.2` 的别名解析。一个 **beta 版**构建插件成了整个前端的单点。 |
| **`npm run typecheck` 在全新 clone 上会失败** | `next-env.d.ts:2` 引用 `./.next/types/routes.d.ts`，而 `.next/` 被 `.gitignore:22` 排除。必须先跑一次 dev/build 生成它，`tsc` 才能通过。CI 上直接 `npm ci && npm run typecheck` 会红。 |
| **`next.config.ts` 是死配置** | 7 行空壳，项目实际由 `vite.config.ts` + `vinext()` 驱动，这个文件从未被读取。 |
| **`openai` 是未使用依赖** | `backend/requirements.txt:6` 声明 `openai>=1.50,<3`，全量 grep 后端 **0 处引用**（实际用的是 `httpx` 手写 OpenAI 兼容调用）。凭空增加安装体积与供应链面。 |
| **`npm test` 隐含全量构建** | `package.json` 中 `"test": "npm run build && node --test ..."`，跑单测要先等一次完整 Vite 构建。 |

---

## 4. 【重复代码】—— 可提炼为通用 Utils / 组件的硬拷贝

### 🔴 D1 — 三个角色的完整人格数据存在两份硬拷贝

`backend/seed.py:6-46`（Python）与 `app/studio/defaults.ts:5-9`（TypeScript）**逐字段重复**了林溪/程野/沈知的 id、name、englishName、role、色值 `#3155d9`/`#24231f`/`#ef5b38`、initials、quote、outfit、worldview、traits、四个滑杆数值、tools、customAttributes、portraitUrl —— 每个角色 16 个字段 × 3 个角色 = **48 个值各写了两遍**。

改一个角色的世界观，要同时改两个语言的两个文件，否则"后端启动前的首屏"和"后端启动后的真实数据"会不一致。

**提炼方向**：把种子数据抽成一份 `data/seed-agents.json`，Python 侧 `json.load` → `AgentConfig.model_validate`，前端侧直接 `import`（`tsconfig.json:12` 已开 `resolveJsonModule`）。

### 🔴 D2 — 人格 → 文本的拼装逻辑写了三遍

同一套"把 AgentConfig 摊平成描述文本"的逻辑，三个地方各实现一次：

| 位置 | 重复内容 |
| --- | --- |
| `backend/prompts.py:16-35` `system_prompt` | 姓名/职业/外观/特质/世界观/性格/自定义特征/四维人格 |
| `backend/prompts.py:38-52` `direct_chat_system_prompt` | **同样 8 个字段块，逐行复制**，只有首尾的"规则"段不同 |
| `backend/imagegen.py:17-37` `portrait_prompt` | 同样的字段，英文措辞 + 第三份 `traits` join 和 `custom_attributes` join |

其中 `"、".join(agent.traits) or "未设置"` 出现 3 次（`prompts.py:17`、`prompts.py:39`、`imagegen.py:18`），自定义特征的 join 出现 2 次（`prompts.py:7-13`、`imagegen.py:19-23`，且分隔符还不一致：一个用 `：`+换行，一个用 `: `+`; `）。

**提炼方向**：一个 `persona_block(agent, *, lang) -> str`，让三个调用点只负责各自的"规则/用途"段落。

### 🟠 D3 — `LocalDemoProvider` 的两个方法是彼此的复制

```py
# providers.py:121-129 generate  /  :131-138 direct_chat
trait = agent.traits[0] if agent.traits else "审慎"     # ← 逐字相同，出现两次
```

两个方法都是"取首个特质 → 拼一段包含 role 和 worldview 的中文模板"，结构完全平行。

### 🟠 D4 — 三个 Dialog 各自重复实现遮罩与外壳

`dialogs.tsx` 的 `CreateAgentDialog`（`:17-47`）、`ConfirmDialog`（`:61-71`）、`ChatDialog`（`:88-129`）各自重复：`<div className="overlay">` + `useDialogBehaviour` + `role="dialog" aria-modal="true"` + `ref as React.Ref<HTMLElement>` 的类型断言 + 关闭按钮。

而且**已经出现了不一致**：前两个有 `<button className="overlay-dismiss">` 背景点击关闭（`:18`、`:62`），`ChatDialog` **没有** —— 用户点聊天窗外面关不掉。这正是硬拷贝走样的典型症状。

**提炼方向**：一个 `<Dialog role= labelledBy= onClose=>` 基础组件，把 `ref as React.Ref<HTMLElement>` 这个重复三次的类型断言也一并收口。

### 🟠 D5 — "Cmd/Ctrl+Enter 提交"逻辑逐字复制

```tsx
// ensemble-panel.tsx:80-82  与  dialogs.tsx:120-122  完全相同
onKeyDown={(event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
}}
```

应为 `useSubmitOnModEnter()` 或一个 `<SubmitTextarea>`。

### 🟠 D6 — 前端三处相同的"异步 + loading + error"样板

| 位置 | 形状 |
| --- | --- |
| `hooks.ts:365-377` `useRunArchive.load` | `setLoading(true)` → `setError("")` → `try/catch(setError)` → `finally setLoading(false)` |
| `hooks.ts:379-389` `useRunArchive.select` | **同一个骨架，逐行对应** |
| `hooks.ts:167-178` `generatePortrait` | 同骨架（loading 换成数组、error 换成 map） |

`hooks.ts:338-353` `useDirectChat.send` 与 `:285-317` `useEnsemble.ask` 也共享同一个"乐观追加用户消息 → 清空输入 → 置 busy → 调用 → catch 时追加一条系统/助手错误气泡 → finally 复位"的模式。

**提炼方向**：一个 `useAsyncAction()`（返回 `{run, loading, error}`）能一次性消掉这四处。

### 🟠 D7 — `Repository` 每个方法都重复 `with self._lock, self.connect() as db`

10 个方法（`:104` `:109` `:116` `:129` `:134` `:143` `:158` `:173` `:181` `:185` `:190`）重复同样的开头。且**写方法有锁、读方法无锁**的差异完全靠人眼维持，没有任何机制保证 —— 这既是重复也是 §3.3 P1 的风险来源。应拆成 `_read()` / `_write()` 两个装饰器或上下文管理器。

### 🟡 D8 — `agents.find(a => a.id === selectedId) ?? agents[0]` 出现三次

`hooks.ts:137`、`:141`、`:212` —— 应为一个 `selectAgent(agents, id)` 工具函数。同样的模式在 `useDirectChat`（`:328`）和 `ensemble-panel.tsx:56` 也以变体出现。

### 🟡 D9 — 运行状态字符串在前后端各写一遍，无共享枚举

后端产出 `'running'|'completed'|'failed'|'cancelled'`（`orchestrator.py:30/59/63/69`），前端在 `run-history.tsx:19-24` 的 `statusLabels` 和 `:26-31` 的 `filters` **各写一遍**（`cancelled` 因此出现在两个字面量数组里），CSS 里 `.run-status.completed/.failed/.running`（`globals.css:1196-1198`）**第三遍**。注意 `filters` 里没有 `running`，而 `statusLabels` 里有 —— 已经开始不同步了。

### 🟡 D10 — 工具清单在前端硬编码了一份"影子副本"

`app/studio/defaults.ts:11-15` 的 `fallbackTools` 复制了 `backend/tools.py:18-20` 的三个工具及其中文描述（描述文案还略有出入："返回当前 UTC 时间。" vs "返回当前 UTC 时间"）。后端新注册一个工具，前端的离线兜底就过期了。

---

## 5. 优先级建议

> 仅为建议顺序，本次诊断未做任何改动。

### P0 — 阻断性 / 安全

1. **H1**：给 `apiBase()` 加环境变量出口（`NEXT_PUBLIC_API_BASE`），否则 Worker 部署路径是死的。同时修掉 `top-bar.tsx:44` 的死链。
2. **E1**：`tools.py` 的 `evaluate` 捕获 `SyntaxError` 并转成 `ValueError`；给 `ast.Pow` 加指数/底数上界（或直接移除幂运算）。
3. **H2**：收紧 CORS 正则（去掉通配主机名），并为写接口加一个最简 token。

### P1 — 正确性

4. **E3** 删除角色的文件清理包 `try/except OSError`，并移除失败分支里那个把已删角色写回去的 `persistAgent`。
5. **E2** 生图的 `b64decode` / `raise_for_status` / `write_bytes` 统一包成 `ImageGenerationError`。
6. **E5** `bootstrap()` 改为逐个 `allSettled`，并修掉 `agentData.length === 0` 时丢弃 health/settings 的分支。
7. **P9** 把 `persistAgent` 移出 `setAgents` 的 updater。

### P2 — 性能

8. **P1** 加 `PRAGMA busy_timeout`，复用连接或引入连接池，并统一读写加锁策略（同时完成 **D7**）。
9. **P2** `Runtime` 持有长生命周期 `httpx.AsyncClient`。
10. **P4** 统一 Repository 调用的同步/异步策略。
11. **P5** 去掉 `unoptimized`，让已经写好的 `/_vinext/image` 端点真正生效。

### P3 — 可维护性（做这些才能让上面的修复不再复发）

12. **D1** 种子数据单一来源（`data/seed-agents.json`）。
13. **D2** 抽 `persona_block()`，消除三份人格拼装。
14. **#2** 拆 `useWorkspace` god-hook。
15. **D4/D5/D6** 抽 `<Dialog>`、`useSubmitOnModEnter`、`useAsyncAction`。
16. **#6** 把 `tests/rendered-html.test.mjs` 的源码正则断言换成真实的 DOM/行为断言 —— 现在这套测试的维护成本高于它提供的保护。
17. **#1** 按组件拆分 `globals.css`（CSS Modules 或至少按 section 分文件）。
18. 清理：删除 `next.config.ts`、从 `requirements.txt` 移除 `openai`、把 `.vscode/settings.json` 移出版本控制、把 `.next/types/routes.d.ts` 的生成步骤写进 CI 前置。

---

*报告基于 `a07c6b5` 生成。所有"已实测确认"的结论（Python 异常层级、ESLint/tsc 结果、幻影依赖、死 CSS 类比对）均在本次诊断中实际执行验证；其余结论均已标注具体文件与行号，可直接复核。*
