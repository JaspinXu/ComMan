# ComMan · 群像

ComMan combines **common** and **man**: shared context, individual minds.

A full-stack workspace for designing character agents and running transparent, persistent multi-agent conversations.

Users can create a group, define each agent's identity, personality, appearance, world view, custom traits, and tool permissions, then ask the group to respond in sequence—agreeing, extending, or challenging earlier answers. Agent settings, conversations, and run traces are stored locally in SQLite.

## Highlights

- Visual agent creation and editing.
- One-to-one chat and orchestrated multi-agent runs.
- NDJSON streaming for incremental agent responses.
- Shared scenario context with distinct per-agent prompts.
- Per-agent tool allowlists and a clear MCP extension boundary.
- Local persistence for settings, agents, conversations, and run history.
- Recent-run inspection with model, prompt context, and complete event traces.
- Full-stack verification covering backend tests, linting, build, and rendering.

## Architecture

```text
Browser :3000
    │ REST + NDJSON event stream
    ▼
FastAPI :8000
    ├── Agent, 1:1 chat, and multi-agent APIs
    ├── OpenAI-compatible model provider
    ├── Multi-agent orchestrator
    ├── Tool registry / MCP extension boundary
    └── SQLite persistence
```

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, vinext |
| Backend | Python, FastAPI, Pydantic, HTTPX |
| Model API | OpenAI-compatible Chat Completions |
| Storage | SQLite |

## Quick start

### Prerequisites

- Python 3.11 or a compatible environment
- Node.js 22.13+ and npm
- Optional: access to an OpenAI-compatible chat-completions endpoint for live AI

```bash
git clone https://github.com/JaspinXu/ComMan.git
cd ComMan
python -m pip install -r backend/requirements.txt
npm ci
```

Copy the configuration template:

```bash
cp .env.example .env
```

PowerShell:

```powershell
Copy-Item .env.example .env
```

Set the provider values documented in `.env.example`. Keep real API keys only in `.env`, which is excluded from Git.

The original Windows development environment includes a convenience launcher:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run-demo.ps1
```

It starts the FastAPI service, waits for the health endpoint, and launches the frontend. Open:

- Studio: `http://localhost:3000/`
- API documentation: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/api/health`

The launcher uses Python and Node.js from your current PATH. To select a Conda environment, pass `-CondaEnv pytorch_env` (or your environment name). The verification script accepts the same option.

On any platform, you can also start the two services in separate terminals from the repository root:

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
npm run dev
```

Without an API key, the backend uses the clearly labeled, deterministic `local-demo` provider. No external model is called in this mode.

## Verify the stack

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\verify-local.ps1
```

The verification script checks backend behavior, frontend linting, TypeScript types, API streaming behavior, the production build, and server-rendered pages. Cross-platform equivalents:

```bash
npm run backend:test
npm run verify
```

Multi-agent requests can select a model using the optional `model` field; that model is sent to the provider and recorded in run history. The offline provider only accepts its own model. Interrupted runs are marked `cancelled`; frontend streams report an error if they end without a terminal event.

Conversation context sent by the frontend is bounded to the most recent 20 direct-chat messages or 60 group messages. Run events are persisted; the active chat window is currently session-only.

## Main API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Provider, model, database, and tool status |
| `GET / PUT` | `/api/settings` | Workspace settings |
| `GET / POST` | `/api/agents` | List and create agents |
| `PUT / DELETE` | `/api/agents/{id}` | Update or delete an agent |
| `POST` | `/api/agents/{id}/chat` | One-to-one conversation |
| `POST` | `/api/agents/{id}/portrait` | Optional portrait generation |
| `GET` | `/api/models` | Models visible to the configured provider |
| `POST` | `/api/tools/{name}/execute` | Permission-checked tool execution |
| `POST` | `/api/runs` | Start a multi-agent run and stream events |
| `GET` | `/api/runs` | Recent run history |
| `GET` | `/api/runs/{id}` | One run and its complete event trace |

## Project structure

```text
app/
  page.tsx                  Frontend state orchestration
  studio/                   API client, domain types, and UI components
backend/
  main.py                   FastAPI application factory
  api.py                    HTTP routes
  runtime.py                Dependency assembly
  providers.py              Model-provider adapter
  orchestrator.py           Multi-agent execution
  repository.py             SQLite repository
  prompts.py                Agent prompt construction
  imagegen.py               Optional image-provider boundary
  tools.py                  Tool registry and authorization boundary
  tests/                    Backend tests
scripts/                    Start and verification helpers
data/                       Local database and generated assets (Git-ignored)
tests/                      Frontend build and rendering tests
worker/                     Hosted frontend entry point
```

## Tool extension boundary

`backend/tools.py` registers the built-in `current_time`, `calculator`, and `memory` tools. Each agent sees only the tools granted in its configuration. Future MCP transports should preserve schema validation, authorization, and explicit approval for side effects at this boundary.

## Provider note

The checked-in example is configured around an institutional OpenAI-compatible provider. External users need their own compatible endpoint and model access. Image generation is optional and must be configured separately; the application does not silently substitute a different provider.


## Configuration compatibility

New installations use `COMMAN_DB` and `data/ComMan.db`. Existing `COMMAN_AGENTS_DB` and `PERSONA_LAB_DB` settings remain supported. Without an explicit path, the backend reuses an existing `data/ComMan.db`, `data/persona_lab.db`, or `data/comman_agents.db` (in that order), so renaming the project does not discard local history.

The repository and UI use **ComMan**; the private npm package uses lowercase `comman` to follow npm naming conventions. The displayed configuration schema is `ComMan/v1`.
