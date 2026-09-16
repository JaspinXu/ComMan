# ADR 0001: explicit boundaries and preserved public contracts

Status: accepted for the incremental refactor of ComMan.

## Decision

The backend separates domain models/persona facts, ports, application services,
infrastructure adapters, and HTTP routers. `runtime.py` is the composition root
and owns database/HTTP-client lifetimes. Domain and application code cannot import
FastAPI, httpx, SQLite, or concrete adapters; import-linter enforces this. Mypy
strict mode applies to domain and application modules. Compatibility modules keep
the existing Python entry points until a separately announced version removes them.

The frontend separates shared JSON data, schemas/types, configuration, HTTP/NDJSON
transport, focused hooks, contexts, and presentation. ESLint boundaries prevent
contracts/API/hooks from depending on outer UI layers. Components retain semantic
DOM structure; CSS modules scope the existing descendant names during migration.
Theme overrides live in root tokens. This keeps the original visual baselines valid.

OpenAPI and NDJSON golden tests freeze the public API. The only schema addition in
this batch is optional `after_sequence`/`limit` pagination on run details. Default
responses remain complete. Prompt fixtures remain byte-identical to the original.
Frontend schema types are checked against generated OpenAPI types; Pydantic's
default-valued optional input collections are explicitly required on responses.

## Corrections to the draft plan

- An invalid required response shape must fail its request in production. Returning
  an object typed as an array would crash the UI; bootstrap uses independent results
  to retain the resources that succeeded. Unknown additive fields remain tolerated.
- A thread timeout cannot terminate Python arithmetic already executing in that
  thread. Calculator safety comes from validated AST size and operand/intermediate
  bounds before expensive operations, not an uncancellable timeout wrapper.
- `next.config.ts` is loaded by vinext. It remains; `next/*` is supplied by vinext's
  aliases. A real build/SSR/image test verifies those aliases instead of native Node's
  `require.resolve('next/image')`, which bypasses the bundler and is inapplicable.
- `backend.api` becomes a package exporting `create_router`; a sibling `api.py`
  shim would be shadowed by Python's package import resolution, so it is removed.
- Page-exit fetch is best effort under browser quotas. A schema-validated local
  draft journal, scoped by API base URL, preserves newer edits behind in-flight
  writes and replays only for agents still present on the server. Storage failure
  degrades to in-memory/keepalive handling; browser storage is not server backup.
- Profiler acceptance uses executable render-isolation measurements instead of a
  screenshot of the developer tool. Browser screenshots independently protect layout.

## Consequences

Authentication, rate limiting, whole-run timeout, and retention remain disabled
unless configured. The browser token is public and intended for personal deployment;
it is not multi-user authorization. One-to-one chat remains session-only.
Changing default portraits, removing old import paths, and changing the distinct
history limits require separate product/version decisions.

SQLite connections are reused per thread and closed by the application lifecycle.
Process-level write serialization does not coordinate separate processes; SQLite's
WAL/transaction/busy timeout mechanisms handle those boundaries. Rate limiting is
also process-local. Production deployments needing distributed limits or multi-user
isolation require their own infrastructure.

The local Cloudflare Images simulator caused reproducible Windows startup resets.
Development omits that binding and uses validated source-image fallback, including
Vite public-file fetch when ASSETS is absent. Production builds retain IMAGES.
Local smoke checks cover homepage/image 200 and unconfigured remote image 400;
worker unit tests protect both asset-binding and fallback paths.
