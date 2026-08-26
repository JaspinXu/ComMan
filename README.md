# 群像 · Multi-Agent Studio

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
- Node.js and npm
- Access to an OpenAI-compatible chat-completions endpoint

```bash
git clone https://github.com/JaspinXu/comman_agents.git
cd comman_agents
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

The launcher currently targets the author's `pytorch_env` Conda environment. If your environment has a different name, update the script or run the frontend and backend commands directly.

## Verify the stack

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\verify-local.ps1
```

The verification script checks the Python environment, backend agent/orchestration/storage behavior, frontend linting, production build, and server-rendered pages.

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

