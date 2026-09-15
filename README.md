# ComMan · 群像

**A multi-agent studio where shared context meets individual character.**

ComMan combines **common** and **man**: a common world, distinct personalities, and independent judgment. Create character agents, shape their identities, and bring them into the same conversation—where each participant can build on, question, or challenge the previous response.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/Storage-SQLite-003B57?logo=sqlite&logoColor=white)

<p align="center">
  <img src="public/og.png" alt="ComMan · 群像 — illustrated character-agent studio concept" width="900">
</p>

> Runs locally without an API key using a deterministic demo provider. Live model responses and portrait generation are optional. The image above is a brand illustration; the current interface is in Simplified Chinese.

[Quick start](#quick-start) · [How it works](#how-it-works) · [Configuration](#configuration) · [Verification](#verification) · [API](#api)

## Highlights

- **Editable characters:** configure identity, profession, appearance, personality, worldview, custom attributes, and four personality dimensions.
- **Shared conversations:** define a story background and ask the group a question; agents respond in order with access to earlier contributions.
- **One-to-one chat:** explore an individual character's perspective in a dedicated dialog.
- **Inspectable configuration:** view and copy the JSON behind each character, including its tool permissions.
- **Selectable model:** choose any model the provider exposes; the choice applies to both group runs and one-to-one chat, and is recorded with the run.
- **Light and dark appearance:** the theme is applied before first paint and remembered across reloads.
- **Persistent run history:** inspect group prompts, backgrounds, provider/model metadata, agent replies, errors, and completion status in SQLite-backed records.
- **Progressive responses:** receive each completed agent reply through an NDJSON event stream, with explicit failure and interruption handling.
- **Optional portraits:** start with bundled/default images, then generate portraits from the character configuration when an image provider is configured.

## How it works

The bundled workspace starts with **林溪**, a user researcher; **程野**, a systems architect; and **沈知**, a co-creation facilitator. Edit their personalities, add new members, or rename the group before starting a discussion.

1. Set the background shared by every participant.
2. Ask a question such as “How should we validate this product idea?”
3. Each agent answers once, in the supplied order. Later agents receive earlier replies as context.
4. Open **运行记录** to inspect the recorded discussion and its outcome.

```mermaid
flowchart LR
    A[Character configuration] --> C[Per-agent prompt]
    B[Shared background and question] --> C
    C --> D[Sequential agent responses]
    H[Earlier replies] --> D
    D --> H
    D --> E[NDJSON events]
    E --> F[Live conversation]
    E --> G[SQLite run history]
```

Each run finishes as `completed`, `failed`, or `cancelled` when execution ends, fails, or the stream is closed. The frontend also reports streams that end without a terminal event. Responses arrive as whole agent messages, rather than token-by-token output.

## Architecture

```mermaid
flowchart TB
    UI[React and TypeScript studio :3000] -->|REST and NDJSON| API[FastAPI :8000]
    API --> Config[Agent and workspace configuration]
    API --> Runs[Multi-agent orchestrator]
    API --> Chat[Direct chat]
    Runs --> Provider[Model provider]
    Chat --> Provider
    Provider --> Demo[Offline rule engine]
    Provider --> Live[OpenAI-compatible Chat Completions]
    Config --> DB[(SQLite)]
    Runs --> DB
    API --> Tools[Permission-checked local tool API]
    API --> Images[Optional portrait provider]
```

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, vinext, Vite |
| Backend | Python, FastAPI, Pydantic, HTTPX |
| Model integration | OpenAI-compatible Chat Completions |
| Persistence | SQLite for configuration and group-run events; local files for generated portraits |
| Frontend hosting entry | Cloudflare Worker; the Python API runs separately |

## Quick start

### Requirements

- Python 3.11 and a virtual environment of your choice
- Node.js 22.13+ and npm
- Optional: access to a compatible model endpoint for live responses

### Install

From your active Python environment:

```bash
git clone https://github.com/JaspinXu/ComMan.git
cd ComMan
python -m pip install -r backend/requirements.txt
npm ci
```

### Start the studio

Run the backend and frontend in **two separate terminals**, both from the repository root.

Backend:

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Frontend:

```bash
npm run dev
```

Open [the studio](http://localhost:3000/). The [API documentation](http://127.0.0.1:8000/docs) and [health endpoint](http://127.0.0.1:8000/api/health) are available on port 8000.

Without `SOCLAAS_API_KEY`, the interface displays **Local Engine** and uses the `persona-rule-engine` demo model. This exercises the workspace and persistence flow without making external model calls.

### Windows launcher

The helper starts both services, waits for backend readiness, and stops the backend when the frontend exits:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run-demo.ps1
```

It uses Python and Node.js from your current `PATH`. To select a Conda environment explicitly, append `-CondaEnv your_environment_name`.

## Configuration

For live responses or custom storage, copy [.env.example](.env.example) to `.env`:

```bash
cp .env.example .env
```

In PowerShell, use `Copy-Item .env.example .env`. Edit the file locally and restart the backend after changing it. `.env` is excluded from Git.

| Variable | Purpose |
| --- | --- |
| `SOCLAAS_API_KEY` | Enables live model responses when set |
| `SOCLAAS_BASE_URL` | Compatible API base URL, including its API prefix such as `/v1` |
| `SOCLAAS_MODEL` | Default chat model available from your provider |
| `SOCLAAS_TIMEOUT` | Provider request timeout in seconds; default `90` |
| `COMMAN_DB` | SQLite file path; new workspaces default to `data/ComMan.db` |
| `IMAGEGEN_BASE_URL` | Optional image endpoint base URL; falls back to the chat provider URL |
| `IMAGEGEN_API_KEY` | Optional image credential; falls back to the chat credential |
| `IMAGEGEN_MODEL` | Image-capable model; leave empty to keep portrait generation disabled |
| `AGENT_IMAGE_PATH` | Generated portrait directory; default `data/agent_images` |

The bundled endpoint targets SoC LaaS. Use your own compatible base URL, API key, and accessible model if you do not have access to that service. A configured live provider reports failures rather than silently replacing its responses with the demo engine.

Both the run API and the one-to-one chat API accept an optional `model` field. That selection is sent to the provider and, for group runs, stored with the run. Offline mode accepts only its own demo model and rejects any other value rather than ignoring it.

## Persistence and tool scope

| Data or capability | Current behavior |
| --- | --- |
| Group name and character configuration | Persisted locally in SQLite |
| Group runs | Background, question, provider/model, status, and ordered events are persisted |
| Active chat windows | Session-only; direct-chat messages are not stored in SQLite |
| Conversation context | Frontend sends the latest 20 direct-chat messages or 60 group messages; the live group provider uses the latest 30 transcript entries |
| Local tools | `current_time`, `calculator`, and a `memory` declaration, exposed through an agent-permission-checked API |
| Automatic tool use | Tool permissions are described in prompts; the model does not execute tools during generation |
| Memory and MCP | Run records provide history; dedicated memory retrieval and MCP transports are extension points, not implemented integrations |

The current setup is a local development workspace. Its API has no user authentication, and the frontend/backend URLs and CORS configuration target local ports 3000 and 8000. Hosting the frontend Worker alone does not deploy the Python backend.

## Verification

```bash
npm run backend:test
npm run verify
```

Backend regression coverage includes agent persistence, deletion, model selection, run completion/failure/cancellation, tool permissions, portrait configuration, and database-name compatibility. Frontend verification runs ESLint, TypeScript checks, API-stream tests, a production build, and server-rendered page checks. These checks use offline or mocked providers; they do not validate access to a live model service.

For a complete Windows environment check and dependency install:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\verify-local.ps1
```

The verification helper also accepts `-CondaEnv your_environment_name`.

## API

Interactive request and response schemas are available at [`/docs`](http://127.0.0.1:8000/docs) while the backend is running.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Provider, model, database, and tool status |
| `GET`, `PUT` | `/api/settings` | Read or update the group name |
| `GET`, `POST` | `/api/agents` | List or create characters |
| `PUT`, `DELETE` | `/api/agents/{id}` | Update or delete a character |
| `POST` | `/api/agents/{id}/chat` | One-to-one reply |
| `POST` | `/api/agents/{id}/portrait` | Generate a character portrait |
| `GET` | `/api/models` | List models visible to the provider |
| `POST` | `/api/tools/{name}/execute` | Execute an authorized local tool |
| `POST` | `/api/runs` | Start a group run and stream NDJSON events |
| `GET` | `/api/runs` | List recent runs |
| `GET` | `/api/runs/{id}` | Inspect a run and its ordered event trace |

## Project structure

```text
app/
  page.tsx                  Composes the studio from its hooks and components
  globals.css               Design tokens, light/dark themes, and studio layout
  studio/
    hooks.ts                Workspace, run, chat, and archive state
    api.ts                  REST and NDJSON client
    types.ts                Shared domain types
    defaults.ts             Seed characters and fallback values
    components/             Rail, gallery, inspector, composer, archive, dialogs
backend/
  api.py                    HTTP routes and streamed responses
  config.py                 Environment settings and storage-path compatibility
  runtime.py                Provider, repository, and tool assembly
  providers.py              Live and offline model adapters
  orchestrator.py           Sequential group execution and run lifecycle
  repository.py             SQLite configuration and run storage
  prompts.py                Character and conversation prompt construction
  imagegen.py               Optional portrait generation
  tools.py                  Local tool registry and execution
  tests/                    Backend regression tests
public/                     Character images, favicon, and brand illustration
scripts/                    Windows launch and verification helpers
tests/                      API-client and rendered-page tests
worker/                     Hosted frontend entry point
data/                       Local database and generated portraits (Git-ignored)
```

## Naming and existing workspaces

The repository and interface use **ComMan · 群像**; the private npm package uses lowercase `comman`. The character configuration preview identifies its schema as `ComMan/v1`.

Older `COMMAN_AGENTS_DB` and `PERSONA_LAB_DB` environment variables remain supported, with `COMMAN_DB` taking precedence. Without an explicit database path, the backend reuses the first existing file in this order: `data/ComMan.db`, `data/persona_lab.db`, `data/comman_agents.db`. A fresh workspace uses `data/ComMan.db`.
