# ComMan · 群像 — agent guide

Multi-agent studio: the user configures character agents, sets a shared background,
and asks the group a question; agents answer in order, each reading the earlier
replies. One-to-one chat with any character. The UI is in Simplified Chinese; code,
comments and commit messages are in English.

History, completed work and decision logs live in `docs/` (start with
`docs/conversation-quality.md` and `docs/REFACTOR_EXECUTION.md`). Keep this file to
stable rules and current status.

## Run

```bash
python -m pip install -r backend/requirements-dev.txt   # in .venv
npm ci
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000   # backend
npm run dev                                                       # frontend :3000
```

- Without `SOCLAAS_API_KEY` the backend uses the offline `persona-rule-engine`
  demo provider. Live: set `SOCLAAS_API_KEY`, `SOCLAAS_BASE_URL`, `SOCLAAS_MODEL`
  (default `qwen4:35b`) in `.env` (never commit it).
- On Windows the first `npm run dev` can take minutes (Miniflare times out fetching
  `Request.cf`); wait for the ready line instead of restarting it.
- uvicorn is not started with `--reload`; restart it after backend changes.

## Verify (what CI runs)

```bash
python -m unittest discover -s backend/tests -v   # or pytest backend -q
ruff check backend && mypy && lint-imports
npm run verify            # eslint + forbidden scan, build, tsc, vitest, SSR test
npm run test:contract     # OpenAPI snapshot -> TS types -> tsc
npm run build && npm run test:e2e   # Playwright, Windows Chromium baselines
```

- Run `npm run build` before a standalone `tsc`: vinext generates route types.
- CI does not run `ruff format`; do not mass-reformat files.

## Architecture rules

Backend (`backend/`), enforced by import-linter and mypy strict on domain/application:

- `domain/` models and persona facts; `ports/` Protocols; `application/` services;
  `infrastructure/` SQLite, LLM providers, tools, prompts, images; `api/` routers;
  `core/` settings, errors, logging; `runtime.py` is the composition root.
- Domain and application never import FastAPI, httpx, SQLite or adapters.
- Legacy shim modules (`backend/models.py`, `providers.py`, `prompts.py`, ...) stay
  until a separately announced version; new code imports the layered modules.
- Typed errors in `core/errors.py`; never return upstream bodies or tracebacks.

Frontend (`app/studio/`):

- `contracts/` zod schemas and types; `lib/api/` HTTP + NDJSON client; `hooks/`
  focused state; `state/` split contexts; `components/` presentation.
- CSS modules use `:where(.scope):global(.x)` so descendant class names stay global
  inside a scoped root; theme tokens live in `app/globals.css`.
- Contexts are split so one edit re-renders one or two regions; the Profiler test in
  `tests/unit/context-projections-components.test.tsx` guards this.

Shared data (`shared/`): seeds, tools, enums and limits are JSON read by both sides.
Change them there, never in one language only.

## Conversation pipeline

- `POST /api/runs` streams NDJSON: `status`, then per agent `delta`* / `tool`* /
  `message`, then `complete` or `error`. `delta` is never persisted; `message` and
  `tool` are. The archive therefore stores whole replies.
- `POST /api/agents/{id}/chat/stream`: `delta`* / `tool`* then `reply` or `error`.
  One-to-one chats are not stored.
- `SoCLaaSProvider` streams SSE and runs OpenAI function calling, at most
  `MAX_TOOL_ROUNDS = 3` tool rounds; the last round sends `tool_choice: "none"`.
  Tool permission is checked before execution.
- `ReplyCleaner` strips `<think>` blocks and a leading "Name：" label while streaming.
- Reasoning models spend `max_tokens` on thinking: budgets default to 2048; an
  empty reply with `finish_reason=length` raises a clear `UpstreamError`.
- Tool display names come from `shared/tools.json` `label` (`ToolCatalog.label`).

## Prompt rules

Prompts live in `backend/infrastructure/prompts/`. Group and direct share
`STYLE_RULES` with a `{scene}` slot. Keep: plain text, no Markdown; length matched to
the question (≤200 字, ≤2 paragraphs); answer a named earlier point; do not recite the
persona or describe one's outfit; no name prefix; tools before numbers, no narration of
tool calls. Sliders map to behaviour phrases only at ≥70 / ≤35.

After any prompt change: run the live eval (below) before regenerating goldens.

## Contracts and fixtures (change deliberately, review the diff)

- OpenAPI: `python -m scripts.export_openapi` → `shared/openapi.snapshot.json`.
- Prompt goldens: `backend/tests/contract/golden/*.{group,direct,portrait}.txt`,
  byte-exact; regenerate from `prompt_cases()` in `test_prompt_golden.py`.
- NDJSON golden: `run_three_agents.ndjson` (persisted events only).
- Visual baselines: `tests/e2e/snapshots/`, `npx playwright test --update-snapshots`
  on Windows, then look at every changed image.

## Live eval

```bash
python -m pip install -r evals/requirements.txt
python -m evals.conversation_eval run --label <name> --model <model>   # SOCLAAS_API_KEY
python -m evals.conversation_eval judge evals/results/<name>.json       # ANTHROPIC_API_KEY
python -m evals.conversation_eval compare evals/results/<a>.json evals/results/<b>.json
```

Results go to `evals/results/` (Git-ignored); put conclusions in `docs/`. Judge model:
`claude-opus-5-5`. Latency is only comparable within one session.

## Repo hygiene

- No process files, temp files or one-off scripts in the repo; scratch work stays outside.
- Never commit `.env`, `data/`, `evals/results/`, `.playwright-mcp/`.
- Commits end with the co-author line the session specifies.

## Current status (2026-12)

- Streaming replies, real tool calls and the rewritten prompts are live; default model
  `qwen4:35b` (judge 4.60 group / 4.75 direct). See `docs/conversation-quality.md`.
- Known gaps: qwen4 group replies run ~280 字 (over the 200 target); the judge is a
  single model on 9 scenarios; remote MCP transports are not implemented; legacy
  backend shims are still present.
- CI first ran on 2026-12-07. Visual baselines are captured locally on Windows 11 and
  compared on the CI Windows Server image with a 0.5% pixel tolerance.
